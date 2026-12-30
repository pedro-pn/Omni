import type { MotivoVinculo } from "@omni/core";
import { schema, withPerson } from "@omni/db";
import { GraphError, type EnderecoDaEmpresa } from "@omni/integrations/graph";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { enderecosDaEmpresa } from "../server/enderecos-da-empresa.ts";
import { getEnv } from "../server/env.ts";
import { imagensEmbutidas, nomeEEndereco } from "../server/email-graph.ts";
import { limparHtmlEmail, politicaDoQuadro } from "../server/email-html.ts";
import { getGraph } from "../server/graph.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";
import { enderecoDoProxy } from "../server/email-imagem.ts";
import { anexosSchema, EMAIL_GRANDE_DEMAIS, emailGrandeDemais } from "../server/email-anexos.ts";
import {
  assinaturaParaPrevia,
  CID_ASSINATURA,
  extensaoDoTipo,
  lerAssinatura,
  limparAssinatura,
  MAX_ASSINATURA_HTML,
  MAX_IMAGEM_ASSINATURA,
  MAX_IMAGENS_ASSINATURA,
  MAX_IMAGENS_ASSINATURA_BYTES,
  textoDaAssinatura,
  tipoDaImagem,
} from "../server/assinatura-email.ts";
import { mensagemSchema, prepararEmail } from "../server/corpo-email.ts";

/**
 * Aba E-mails da missão (Fase 4): e-mails das caixas autorizadas que se ligam
 * à missão, com o motivo do vínculo. Só diretoria e gerentes (app.ve_emails,
 * migration 0022). O corpo vem do Graph na hora de abrir — em texto puro — e
 * cada abertura fica registrada no banco (app.abrir_email).
 */

export type DestinatarioEmail = { nome: string | null; endereco: string };

export type EmailResumo = {
  id: string;
  de: string;
  deEndereco: string | null;
  para: DestinatarioEmail[];
  cc: DestinatarioEmail[];
  em: string | null;
  previa: string | null;
  anexos: boolean;
  motivos: { motivo: MotivoVinculo; detalhe: string }[];
  abertoPorMim: boolean;
};
export type ConversaEmail = { id: string; assunto: string; ultimoEm: string | null; mensagens: EmailResumo[] };
export type EmailsDaMissao = { podeVer: boolean; conversas: ConversaEmail[] };

export type EmailAberto = {
  assunto: string;
  de: string;
  para: string[];
  cc: string[];
  em: string | null;
  texto: string;
  /** Corpo em HTML já limpo no servidor (null: o e-mail é só texto). Mostrado num iframe isolado. */
  html: string | null;
  /** CSP do iframe (imagens externas só se liberadas). */
  politica: string;
  externasBloqueadas: number;
  anexos: { id: string; nome: string; tamanho: number | null; arquivo: boolean }[];
  leituras: { nome: string; em: string }[];
};

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

export const listarEmailsDaMissao = createServerFn({ method: "GET" })
  .validator(z.object({ missionId: z.uuid() }))
  .handler(async ({ data }): Promise<EmailsDaMissao> => {
    const personId = await pessoa();
    return withPerson(getPool(), personId, async (db) => {
      const [acesso] = (await db.execute<{ ok: boolean }>(sql`SELECT app.ve_emails() AS ok`)).rows;
      if (!acesso?.ok) return { podeVer: false, conversas: [] };
      const linhas = (
        await db.execute<{
          id: string;
          conversation_id: string | null;
          subject: string | null;
          from_name: string | null;
          from_address: string | null;
          to_recipients: DestinatarioEmail[];
          cc_recipients: DestinatarioEmail[];
          received_at: string | Date | null;
          body_preview: string | null;
          has_attachments: boolean;
          motivos: { motivo: MotivoVinculo; detalhe: string }[] | null;
          aberto_por_mim: boolean;
        }>(sql`SELECT * FROM app.emails_da_missao(${data.missionId}::uuid)`)
      ).rows;
      // Agrupa por conversa (a lista já vem do mais novo para o mais antigo).
      const conversas = new Map<string, ConversaEmail>();
      for (const l of linhas) {
        const chave = l.conversation_id ?? l.id;
        const em = l.received_at ? new Date(l.received_at).toISOString() : null;
        const c = conversas.get(chave) ?? { id: chave, assunto: l.subject?.trim() || "(sem assunto)", ultimoEm: em, mensagens: [] };
        c.mensagens.push({
          id: l.id,
          de: l.from_name || l.from_address || "(sem remetente)",
          deEndereco: l.from_address,
          para: l.to_recipients,
          cc: l.cc_recipients,
          em,
          previa: l.body_preview,
          anexos: l.has_attachments,
          motivos: l.motivos ?? [],
          abertoPorMim: l.aberto_por_mim,
        });
        conversas.set(chave, c);
      }
      // Dentro da conversa, do mais antigo para o mais novo (como uma conversa).
      for (const c of conversas.values()) c.mensagens.reverse();
      return { podeVer: true, conversas: [...conversas.values()] };
    });
  });

/** Tira o e-mail da missão (vínculo errado); a sincronização não religa. */
export const desvincularEmail = createServerFn({ method: "POST" })
  .validator(z.object({ messageId: z.uuid(), missionId: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const ok = await withPerson(getPool(), personId, async (db) => {
      const [r] = (await db.execute<{ ok: boolean }>(sql`SELECT app.desvincular_email(${data.messageId}::uuid, ${data.missionId}::uuid) AS ok`)).rows;
      return Boolean(r?.ok);
    });
    if (!ok) throw new ErroParaTela("Não foi possível tirar este e-mail da missão.");
    return { ok };
  });


export const abrirEmail = createServerFn({ method: "POST" })
  .validator(z.object({ messageId: z.uuid(), permitirExternas: z.boolean().optional() }))
  .handler(async ({ data }): Promise<EmailAberto> => {
    const personId = await pessoa();
    const graph = getGraph();
    if (!graph) throw new ErroParaTela("A leitura do Microsoft 365 ainda não foi configurada no Omni.");
    // Confere a permissão e registra a abertura antes de buscar o conteúdo.
    const { onde, leituras } = await withPerson(getPool(), personId, async (db) => {
      const [o] = (await db.execute<{ mailbox: string; graph_id: string }>(sql`SELECT * FROM app.abrir_email(${data.messageId}::uuid)`)).rows;
      const l = (await db.execute<{ nome: string; viewed_at: string | Date }>(sql`SELECT * FROM app.leituras_email(${data.messageId}::uuid)`)).rows;
      return { onde: o, leituras: l };
    });
    if (!onde) throw new ErroParaTela("Você não tem acesso a este e-mail, ou ele não está mais em nenhuma caixa autorizada.");
    try {
      const m = await graph.mensagem(onde.mailbox, onde.graph_id);
      const permitirExternas = Boolean(data.permitirExternas);
      let html: string | null = null;
      let externasBloqueadas = 0;
      try {
        const bruto = await graph.corpoHtml(onde.mailbox, onde.graph_id);
        if (bruto && bruto.length <= 2_000_000) {
          const r = limparHtmlEmail(bruto, { imagensCid: await imagensEmbutidas(graph, onde.mailbox, onde.graph_id, m.anexos), permitirExternas, proxy: (u) => enderecoDoProxy(getEnv().AUTH_SECRET, u) });
          html = r.html;
          externasBloqueadas = r.externasBloqueadas;
        }
      } catch {
        // Sem HTML: mostra o texto.
      }
      return {
        html,
        politica: politicaDoQuadro(permitirExternas, true),
        externasBloqueadas,
        assunto: m.subject?.trim() || "(sem assunto)",
        de: m.from ? nomeEEndereco(m.from) : "",
        para: (m.toRecipients ?? []).map(nomeEEndereco),
        cc: (m.ccRecipients ?? []).map(nomeEEndereco),
        em: m.receivedDateTime ?? m.sentDateTime ?? null,
        texto: m.body?.content ?? m.bodyPreview ?? "",
        anexos: m.anexos.filter((a) => !a.inline).map((a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, arquivo: a.arquivo })),
        leituras: leituras.map((l) => ({ nome: l.nome, em: new Date(l.viewed_at).toISOString() })),
      };
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) throw new ErroParaTela("O e-mail não está mais na caixa (foi apagado ou movido).");
      if (error instanceof GraphError && error.status === 403) throw new ErroParaTela("O Omni perdeu o acesso a esta caixa no Microsoft 365. Avise a administração.");
      throw error;
    }
  });

// ---------------------------------------------------------------- envio (Fase 4)

export type ContextoEnvio = {
  /** A própria caixa, se estiver liberada no Omni; sem ela não se envia. */
  caixa: string | null;
  modo: "desligado" | "ensaio" | "real";
  /** O texto da assinatura (com a do Outlook, o texto dela). */
  assinatura: string;
  /** Assinatura do Outlook em HTML (0117): a prévia vem de `previaDaAssinatura`. */
  assinaturaHtml: boolean;
  /** Bytes das imagens da assinatura: contam no limite de 25 MB dos anexos. */
  assinaturaBytes: number;
  /** Endereços para sugerir (pessoas da empresa). */
  pessoas: { nome: string; email: string }[];
};

export const contextoEnvio = createServerFn({ method: "GET" }).handler(async (): Promise<ContextoEnvio> => {
  const personId = await pessoa();
  return withPerson(getPool(), personId, async (db) => {
    const [c] = (await db.execute<{ caixa: string | null }>(sql`SELECT app.minha_caixa_email() AS caixa`)).rows;
    const [a] = await db
      .select({ s: schema.emailSignatures.signature, html: sql<boolean>`${schema.emailSignatures.signatureHtml} IS NOT NULL` })
      .from(schema.emailSignatures)
      .where(eq(schema.emailSignatures.personId, personId));
    const [b] = await db
      .select({ n: sql<number>`coalesce(sum(octet_length(${schema.emailSignatureImages.data})), 0)::int` })
      .from(schema.emailSignatureImages)
      .where(eq(schema.emailSignatureImages.personId, personId));
    const pessoas = await db
      .select({ nome: schema.people.displayName, email: schema.people.email })
      .from(schema.people)
      .where(and(eq(schema.people.active, true), sql`${schema.people.email} NOT LIKE '%.invalid'`))
      .orderBy(asc(schema.people.displayName));
    const html = Boolean(a?.html);
    return { caixa: c?.caixa ?? null, modo: getEnv().EMAIL_ENVIO, assinatura: a?.s ?? "", assinaturaHtml: html, assinaturaBytes: html ? (b?.n ?? 0) : 0, pessoas };
  });
});

/**
 * Sugestões para Para, Cc e Cco (como o Outlook): a lista de endereços da empresa (pessoas e grupos
 * com e-mail, lida do Microsoft 365; sem ela, as pessoas do Omni) e quem a pessoa já pôs em Para ou
 * Cc nos e-mails que enviou (cabeçalhos dos Enviados guardados no Omni, 0067; só os dela, RLS), do
 * mais frequente para o menos. Sem o módulo E-mail, nada.
 */
export type DestinatariosSugeridos = {
  enviados: { email: string; nome: string | null; vezes: number }[];
  empresa: EnderecoDaEmpresa[];
};
export const destinatariosSugeridos = createServerFn({ method: "GET" }).handler(async (): Promise<DestinatariosSugeridos> => {
  const personId = await pessoa();
  const doBanco = await withPerson(getPool(), personId, async (db) => {
    const [m] = (await db.execute<{ ok: boolean }>(sql`SELECT app.modulo_liberado('emails') AS ok`)).rows;
    if (!m?.ok) return null;
    const enviados = (
      await db.execute<{ email: string; nome: string | null; vezes: number }>(sql`
        SELECT lower(btrim(r->>'endereco')) AS email,
               (array_agg(nullif(btrim(r->>'nome'), '') ORDER BY coalesce(i.sent_at, i.received_at) DESC NULLS LAST)
                  FILTER (WHERE nullif(btrim(r->>'nome'), '') IS NOT NULL))[1] AS nome,
               count(*)::int AS vezes
          FROM mail_items i
          CROSS JOIN LATERAL jsonb_array_elements(i.to_recipients || i.cc_recipients) AS r
         WHERE i.owner_person_id = ${personId}
           AND i.folder = 'sentitems'
           AND r->>'endereco' LIKE '%_@_%'
           AND r->>'endereco' NOT LIKE '%.invalid'
         GROUP BY 1
         ORDER BY count(*) DESC, max(coalesce(i.sent_at, i.received_at)) DESC NULLS LAST
         LIMIT 2000`)
    ).rows;
    const pessoas = await db
      .select({ nome: schema.people.displayName, email: schema.people.email })
      .from(schema.people)
      .where(and(eq(schema.people.active, true), sql`${schema.people.email} NOT LIKE '%.invalid'`));
    return { enviados, pessoas };
  });
  if (!doBanco) return { enviados: [], empresa: [] };
  const empresa =
    (await enderecosDaEmpresa()) ??
    doBanco.pessoas.map((p) => ({ email: String(p.email).toLowerCase(), nome: p.nome || null, grupo: false, cargo: null, ativa: true }));
  return { enviados: doBanco.enviados, empresa };
});

/** Assinatura em texto. Troca também a do Outlook, se havia (o HTML e as imagens saem). */
export const salvarAssinatura = createServerFn({ method: "POST" })
  .validator(z.object({ assinatura: z.string().max(2000, "Assinatura com no máximo 2.000 caracteres.") }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      await db.delete(schema.emailSignatureImages).where(eq(schema.emailSignatureImages.personId, personId));
      await db
        .insert(schema.emailSignatures)
        .values({ personId, signature: data.assinatura.trim(), signatureHtml: null })
        .onConflictDoUpdate({ target: schema.emailSignatures.personId, set: { signature: data.assinatura.trim(), signatureHtml: null, updatedAt: new Date() } });
    });
    return { ok: true };
  });

/** Prévia da assinatura do Outlook (as imagens como data:, para o quadro isolado). */
export const previaDaAssinatura = createServerFn({ method: "GET" }).handler(async (): Promise<{ html: string | null }> => {
  const personId = await pessoa();
  const a = await withPerson(getPool(), personId, (db) => lerAssinatura(db, personId));
  return { html: a ? assinaturaParaPrevia(a) : null };
});

const maxBase64 = (bytes: number) => Math.ceil((bytes * 4) / 3) + 8;

/**
 * Assinatura do Outlook (0117): o HTML do arquivo .htm, com cada imagem já reduzida pela tela e
 * citada como "cid:assinatura-N.ext". Aqui o HTML é limpo de novo e o tipo de cada imagem é
 * conferido pelo conteúdo; imagens que o HTML não usa ficam de fora.
 */
export const importarAssinatura = createServerFn({ method: "POST" })
  .validator(
    z.object({
      html: z.string().min(1, "O arquivo da assinatura está vazio.").max(600_000, "O arquivo da assinatura é grande demais."),
      imagens: z
        .array(z.object({ cid: z.string().regex(CID_ASSINATURA), base64: z.string().max(maxBase64(MAX_IMAGEM_ASSINATURA), "Uma das imagens da assinatura é grande demais.") }))
        .max(MAX_IMAGENS_ASSINATURA, "A assinatura tem imagens demais (até 20)."),
    }),
  )
  .handler(async ({ data }): Promise<{ imagens: number }> => {
    const personId = await pessoa();
    const imagens = data.imagens.map((i) => {
      const dados = Buffer.from(i.base64, "base64");
      const tipo = tipoDaImagem(dados);
      if (!tipo || !i.cid.endsWith(`.${extensaoDoTipo(tipo)}`)) throw new ErroParaTela("Uma das imagens da assinatura não é PNG, JPEG ou GIF.");
      if (dados.length > MAX_IMAGEM_ASSINATURA) throw new ErroParaTela("Uma das imagens da assinatura é grande demais.");
      return { cid: i.cid, tipo, dados };
    });
    const { html, usadas } = limparAssinatura(data.html, new Set(imagens.map((i) => i.cid)));
    const usar = imagens.filter((i) => usadas.includes(i.cid));
    if (usar.reduce((t, i) => t + i.dados.length, 0) > MAX_IMAGENS_ASSINATURA_BYTES) throw new ErroParaTela("As imagens da assinatura passam de 600 KB, mesmo reduzidas.");
    if (html.length > MAX_ASSINATURA_HTML) throw new ErroParaTela("A assinatura é grande demais para o Omni.");
    const texto = textoDaAssinatura(html);
    if (!texto && !usar.length) throw new ErroParaTela("A assinatura está vazia.");
    await withPerson(getPool(), personId, async (db) => {
      await db
        .insert(schema.emailSignatures)
        .values({ personId, signature: texto, signatureHtml: html })
        .onConflictDoUpdate({ target: schema.emailSignatures.personId, set: { signature: texto, signatureHtml: html, updatedAt: new Date() } });
      await db.delete(schema.emailSignatureImages).where(eq(schema.emailSignatureImages.personId, personId));
      if (usar.length) await db.insert(schema.emailSignatureImages).values(usar.map((i) => ({ personId, contentId: i.cid, contentType: i.tipo, data: i.dados })));
    });
    return { imagens: usar.length };
  });

/** Tira a assinatura (texto, HTML e imagens). */
export const removerAssinatura = createServerFn({ method: "POST" }).handler(async () => {
  const personId = await pessoa();
  await withPerson(getPool(), personId, async (db) => {
    await db.delete(schema.emailSignatureImages).where(eq(schema.emailSignatureImages.personId, personId));
    await db.delete(schema.emailSignatures).where(eq(schema.emailSignatures.personId, personId));
  });
  return { ok: true };
});

const enderecos = z.array(z.email("E-mail inválido.").transform((e) => e.trim().toLowerCase())).max(50);

export const enviarEmailDaMissao = createServerFn({ method: "POST" })
  .validator(
    z.object({
      missionId: z.uuid(),
      para: enderecos.min(1, "Informe ao menos um destinatário."),
      cc: enderecos.default([]),
      cco: enderecos.default([]),
      assunto: z.string().trim().min(1, "Informe o assunto.").max(300),
      ...mensagemSchema,
      responderA: z.uuid().optional(),
      anexos: anexosSchema,
      /** Sem a assinatura só neste e-mail. */
      semAssinatura: z.boolean().default(false),
    }),
  )
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const modo = getEnv().EMAIL_ENVIO;
    if (modo === "desligado") throw new ErroParaTela("O envio de e-mail pelo Omni está desligado.");
    const graph = getGraph();
    if (modo === "real" && !graph) throw new ErroParaTela("A conexão com o Microsoft 365 não está configurada no Omni.");

    // Registra antes de enviar (é a auditoria); o banco só aceita a própria caixa liberada.
    const preparo = await withPerson(getPool(), personId, async (db) => {
      const [c] = (await db.execute<{ caixa: string | null }>(sql`SELECT app.minha_caixa_email() AS caixa`)).rows;
      if (!c?.caixa) return null;
      // A mensagem formatada e a assinatura (HTML com as imagens embutidas, como o Outlook), 0117.
      const assinatura = data.semAssinatura ? null : await lerAssinatura(db, personId);
      const { corpo, anexos, registro } = prepararEmail(data, assinatura);
      const [copia] = data.responderA
        ? (await db.execute<{ graph_id: string | null }>(sql`SELECT app.copia_na_minha_caixa(${data.responderA}::uuid) AS graph_id`)).rows
        : [];
      const [linha] = await db
        .insert(schema.mailOutbox)
        .values({
          personId,
          missionId: data.missionId,
          fromAddress: c.caixa,
          toRecipients: data.para,
          ccRecipients: data.cc,
          bccRecipients: data.cco,
          subject: data.assunto,
          body: corpo.texto,
          replyToMessage: data.responderA ?? null,
          attachments: registro,
          mode: modo,
        })
        .returning({ id: schema.mailOutbox.id });
      return { id: linha!.id, de: c.caixa, corpo, anexos, copia: copia?.graph_id ?? null };
    });
    if (!preparo) throw new ErroParaTela("Sua caixa de e-mail ainda não está liberada no Omni. Peça à administração para cadastrá-la.");

    const concluir = (status: "ensaio" | "enviado" | "falhou", erro: string | null = null) =>
      withPerson(getPool(), personId, (db) =>
        db
          .update(schema.mailOutbox)
          .set({ status, error: erro, sentAt: status === "enviado" ? new Date() : null })
          .where(eq(schema.mailOutbox.id, preparo.id)),
      );

    if (modo === "ensaio") {
      await concluir("ensaio");
      return { modo };
    }
    try {
      const e = { para: data.para, cc: data.cc, cco: data.cco, texto: preparo.corpo.texto, anexos: preparo.anexos };
      // Resposta no mesmo fio quando o e-mail está na própria caixa; senão, e-mail novo com o assunto.
      if (preparo.copia) await graph!.responderEmail(preparo.de, preparo.copia, { ...e, html: preparo.corpo.html });
      else await graph!.enviarEmail(preparo.de, { ...e, html: preparo.corpo.documento, assunto: data.assunto });
      await concluir("enviado");
      return { modo };
    } catch (error) {
      await concluir("falhou", error instanceof GraphError ? `Microsoft 365 respondeu ${error.status}` : "falha no envio");
      if (emailGrandeDemais(error)) throw new ErroParaTela(EMAIL_GRANDE_DEMAIS);
      throw new ErroParaTela("O e-mail não foi enviado. Tente de novo em alguns minutos.");
    }
  });
