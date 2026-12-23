import { schema, type Db } from "@omni/db";
import { cortarTexto, lerMensagemEvolution, WhatsAppError, type EventoWhatsApp, type WhatsApp } from "@omni/integrations/whatsapp";
import { and, eq, ne, sql } from "drizzle-orm";

/**
 * Mensagens do WhatsApp no banco do Omni: as que chegam ao vivo (webhook).
 * O histórico de antes do pareamento fica na Evolution do Omni e é baixado só
 * para o aparelho do dono do número (12/11/2026; apps/web/src/lib/whatsapp-aparelho.ts).
 *
 * `recuperarRecentes` cobre o Omni fora do ar: relê na Evolution as últimas
 * horas e grava o que faltou (sem duplicar).
 */

type Mensagem = Extract<EventoWhatsApp, { tipo: "mensagem" }>;
export type FonteHistorico = Pick<WhatsApp, "mensagens" | "infoGrupo">;

const PREVIA: Record<Mensagem["conteudo"], string> = {
  texto: "",
  imagem: "[imagem]",
  video: "[vídeo]",
  audio: "[áudio]",
  documento: "[arquivo]",
  figurinha: "[figurinha]",
  localizacao: "[localização]",
  contato: "[contato]",
  enquete: "[enquete]",
  outro: "[mensagem]",
};
// Enquete: "📊 pergunta", como no webhook (0099).
const previa = (m: Mensagem) =>
  (m.conteudo === "enquete" && m.texto ? `📊 ${m.texto}` : (m.texto ?? (m.conteudo === "documento" && m.arquivo ? `[arquivo] ${m.arquivo}` : PREVIA[m.conteudo]))).slice(0, 160);

/** Grava mensagens de um número (sem duplicar); devolve quantas eram novas e em quais conversas. */
export async function guardarMensagens(db: Db, numberId: string, mensagens: Mensagem[]): Promise<{ novas: number; conversas: Set<string> }> {
  const r = { novas: 0, conversas: new Set<string>() };
  const c = schema.whatsappChats;
  const porConversa = new Map<string, Mensagem[]>();
  // Temporária já vencida não volta pelo histórico (o WhatsApp já apagou).
  const agora = Date.now();
  for (const m of mensagens) {
    if (m.expiracao && m.em.getTime() + m.expiracao * 1000 < agora) continue;
    porConversa.set(m.chatJid, [...(porConversa.get(m.chatJid) ?? []), m]);
  }
  for (const [jid, lista] of porConversa) {
    const primeira = lista[0]!;
    const nome = primeira.grupo ? null : (lista.find((m) => !m.deMim && m.autorNome)?.autorNome ?? null);
    // Mesma regra do webhook: conversa pelo número, @lid guardado nela (0048).
    const lid = lista.find((m) => m.lid)?.lid ?? null;
    const [conversa] = (
      await db.execute<{ id: string }>(sql`SELECT app.whatsapp_conversa(${numberId}::uuid, ${jid}, ${lid}, ${primeira.grupo}, ${primeira.telefone}, ${nome}) AS id`)
    ).rows;
    const chatId = conversa!.id;
    for (let i = 0; i < lista.length; i += 500) {
      const lote = lista.slice(i, i + 500);
      const inseridas = await db
        .insert(schema.whatsappMessages)
        .values(
          lote.map((m) => ({
            chatId,
            waId: m.id,
            fromMe: m.deMim,
            authorJid: m.autorJid,
            authorName: m.autorNome,
            kind: m.conteudo,
            body: m.texto ? cortarTexto(m.texto, 4096) : null,
            fileName: m.arquivo ? cortarTexto(m.arquivo, 255) : null,
            sentAt: m.em,
            status: m.deMim ? ("enviada" as const) : null,
            detail: m.detalhe ?? null,
            expiresAt: m.expiracao ? new Date(m.em.getTime() + m.expiracao * 1000) : null,
            // Citação, encaminhada e marcações (como o webhook grava).
            quotedWaId: m.citada?.id ?? null,
            quotedBody: m.citada?.texto ? cortarTexto(m.citada.texto, 300) : null,
            quotedAuthor: m.citada?.autorJid ?? null,
            forwarded: m.encaminhada ?? false,
            mentions: m.mencoes ?? [],
          })),
        )
        .onConflictDoNothing({ target: [schema.whatsappMessages.chatId, schema.whatsappMessages.waId] })
        .returning({ id: schema.whatsappMessages.id });
      r.novas += inseridas.length;
    }
    // As que já estavam gravadas sem a citação/marcações (o webhook e esta gravação liam o contextInfo
    // só de dentro da mensagem): completa.
    await completarContexto(db, numberId, lista);
    await completarConteudo(db, numberId, lista);
    const ultima = lista.reduce((a, b) => (b.em > a.em ? b : a));
    await db
      .update(c)
      .set({ lastMessageAt: ultima.em, lastPreview: previa(ultima) })
      .where(and(eq(c.id, chatId), sql`(${c.lastMessageAt} IS NULL OR ${c.lastMessageAt} <= ${ultima.em}) AND (${c.clearedAt} IS NULL OR ${c.clearedAt} < ${ultima.em})`));
    r.conversas.add(chatId);
  }
  return r;
}

/**
 * Completa citação, encaminhada e marcações das mensagens já gravadas deste número que estão sem elas
 * (só o que falta; quem já tem não muda). Devolve quantas mudaram.
 */
export async function completarContexto(db: Db, numberId: string, mensagens: Mensagem[]): Promise<number> {
  const comContexto = mensagens
    .filter((m) => m.citada || m.encaminhada || m.mencoes?.length)
    .map((m) => ({
      wa_id: m.id,
      cit_id: m.citada?.id ?? null,
      cit_texto: m.citada?.texto ? cortarTexto(m.citada.texto, 300) : null,
      cit_autor: m.citada?.autorJid ?? null,
      encaminhada: Boolean(m.encaminhada),
      mencoes: m.mencoes ?? [],
    }));
  let mudaram = 0;
  for (let i = 0; i < comContexto.length; i += 500) {
    const lote = JSON.stringify(comContexto.slice(i, i + 500));
    const r = await db.execute(sql`
      UPDATE whatsapp_messages m
         SET quoted_wa_id = coalesce(m.quoted_wa_id, x.cit_id),
             quoted_body = coalesce(m.quoted_body, x.cit_texto),
             quoted_author = coalesce(m.quoted_author, x.cit_autor),
             forwarded = m.forwarded OR x.encaminhada,
             mentions = CASE WHEN cardinality(m.mentions) = 0 THEN x.mencoes ELSE m.mentions END
        FROM jsonb_to_recordset(${lote}::jsonb) AS x(wa_id text, cit_id text, cit_texto text, cit_autor text, encaminhada boolean, mencoes text[]),
             whatsapp_chats c
       WHERE m.chat_id = c.id AND c.number_id = ${numberId}::uuid AND m.wa_id = x.wa_id
         AND ((m.quoted_wa_id IS NULL AND x.cit_id IS NOT NULL)
              OR (cardinality(m.mentions) = 0 AND cardinality(x.mencoes) > 0)
              OR (NOT m.forwarded AND x.encaminhada))`);
    mudaram += r.rowCount ?? 0;
  }
  return mudaram;
}

/**
 * Mensagens gravadas como "outro" (que o Omni ainda não mostrava) que o leitor agora lê como texto —
 * mensagem de empresa com botões ou lista e a opção tocada (14/12/2026), resposta da Meta AI
 * (15/12/2026): passam a texto, com o detalhe (as opções, as fontes). Só "outro" → "texto"; o resto não muda. Devolve quantas mudaram.
 */
export async function completarConteudo(db: Db, numberId: string, mensagens: Mensagem[]): Promise<number> {
  const lidas = mensagens
    .filter((m) => m.conteudo === "texto" && m.texto)
    .map((m) => ({ wa_id: m.id, texto: cortarTexto(m.texto!, 4096), detalhe: m.detalhe ?? null }));
  let mudaram = 0;
  for (let i = 0; i < lidas.length; i += 500) {
    const lote = JSON.stringify(lidas.slice(i, i + 500));
    const r = await db.execute(sql`
      UPDATE whatsapp_messages m
         SET kind = 'texto', body = x.texto, detail = CASE WHEN x.detalhe IS NULL THEN m.detail ELSE coalesce(m.detail, '{}'::jsonb) || x.detalhe END
        FROM jsonb_to_recordset(${lote}::jsonb) AS x(wa_id text, texto text, detalhe jsonb),
             whatsapp_chats c
       WHERE m.chat_id = c.id AND c.number_id = ${numberId}::uuid AND m.wa_id = x.wa_id AND m.kind = 'outro'`);
    mudaram += r.rowCount ?? 0;
  }
  return mudaram;
}

export type ResultadoContexto = { numeros: number; completadas: number; erros: number };

/**
 * Uma vez por número (0105): relê na Evolution os últimos `dias` e completa a citação e as marcações
 * das mensagens já gravadas (antes da correção do leitor, elas ficavam sem) e o conteúdo das que eram
 * "outro" e o leitor agora mostra (0121 e 0122: a marca foi zerada para mais uma passada). Marca o número no
 * fim; falhou, tenta na próxima rodada.
 */
export async function completarContextoAntigo(db: Db, fonte: FonteHistorico, opcoes: { dias?: number; now?: () => Date } = {}): Promise<ResultadoContexto> {
  const agora = (opcoes.now ?? (() => new Date()))();
  const desde = new Date(agora.getTime() - (opcoes.dias ?? 30) * 86_400_000);
  const r: ResultadoContexto = { numeros: 0, completadas: 0, erros: 0 };
  const n = schema.whatsappNumbers;
  const pendentes = await db.select().from(n).where(and(eq(n.status, "conectado"), sql`${n.contextoCompletadoEm} IS NULL`));
  for (const numero of pendentes) {
    r.numeros += 1;
    try {
      const mensagens = await lerTudo(fonte, numero.instanceName, { desde }, 200);
      r.completadas += await completarContexto(db, numero.id, mensagens);
      r.completadas += await completarConteudo(db, numero.id, mensagens);
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      r.erros += 1;
      continue;
    }
    await db.update(n).set({ contextoCompletadoEm: agora }).where(eq(n.id, numero.id));
  }
  return r;
}

/** Lê todas as páginas de mensagens de um filtro na Evolution (com teto, para não travar o worker). */
async function lerTudo(fonte: FonteHistorico, instancia: string, filtro: { jid?: string; desde?: Date }, maxPaginas: number): Promise<Mensagem[]> {
  const todas: Mensagem[] = [];
  for (let pagina = 1; pagina <= maxPaginas; pagina += 1) {
    const r = await fonte.mensagens(instancia, filtro, pagina, 200);
    for (const bruto of r.registros) {
      const m = lerMensagemEvolution(instancia, bruto);
      if (m && (!filtro.jid || m.chatJid === filtro.jid)) todas.push(m);
    }
    if (pagina >= r.paginas) break;
  }
  return todas;
}

export type ResultadoRecuperacao = { numeros: number; novas: number; erros: number };

/** Relê as últimas horas na Evolution e grava o que o webhook perdeu. */
export async function recuperarRecentes(db: Db, fonte: FonteHistorico, opcoes: { horas?: number; now?: () => Date } = {}): Promise<ResultadoRecuperacao> {
  const agora = (opcoes.now ?? (() => new Date()))();
  const desde = new Date(agora.getTime() - (opcoes.horas ?? 2) * 3_600_000);
  const r: ResultadoRecuperacao = { numeros: 0, novas: 0, erros: 0 };
  const numeros = await db.select().from(schema.whatsappNumbers).where(eq(schema.whatsappNumbers.status, "conectado"));
  for (const n of numeros) {
    r.numeros += 1;
    let mensagens: Mensagem[];
    try {
      mensagens = await lerTudo(fonte, n.instanceName, { desde }, 20);
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      r.erros += 1;
      continue;
    }
    // Só o que é de depois do corte (a Evolution pode devolver um pouco antes).
    const g = await guardarMensagens(db, n.id, mensagens.filter((m) => m.em >= desde));
    r.novas += g.novas;
    if (g.novas) {
      for (const chatId of g.conversas) await db.execute(sql`SELECT pg_notify('omni_whatsapp', ${JSON.stringify({ numberId: n.id, chatId })})`);
    }
  }
  return r;
}
