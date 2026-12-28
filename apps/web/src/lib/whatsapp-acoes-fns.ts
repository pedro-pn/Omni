import { schema, withPerson, type Db } from "@omni/db";
import { lerMensagemEvolution, WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { ultimaMensagem } from "../server/whatsapp-celular.ts";
import { enviarPeloWhatsApp, MAX_ARQUIVO } from "../server/whatsapp-envio.ts";
import { ErroParaTela } from "./erros.ts";
import { montarAgenda, nomeDoAutor } from "./nomes-whatsapp.ts";

/**
 * Ações nas mensagens do WhatsApp, como no WhatsApp Web (0087): reagir, apagar (para mim e para
 * todos), editar, encaminhar, favoritar e fixar (mensagem e conversa). O que vai ao WhatsApp
 * segue WHATSAPP_ENVIO: ensaio aplica só no Omni (para testar a tela), real faz no WhatsApp e já
 * mostra no Omni (o webhook confirma depois, sem repetir). Favoritar, apagar para mim e fixar
 * conversa são só da pessoa.
 */

const mensagemSchema = z.object({
  chatId: z.uuid(),
  waId: z.string().min(1).max(128),
  deMim: z.boolean(),
  /** Grupo: quem escreveu (JID), para o WhatsApp achar a mensagem. */
  autorId: z.string().max(200).nullable().optional(),
});
type Mensagem = z.infer<typeof mensagemSchema>;

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

/** A conversa vista pela pessoa (RLS) e se ela responde por este número. */
async function conversa(db: Db, personId: string, chatId: string) {
  const [c] = await db
    .select({
      jid: schema.whatsappChats.jid,
      lid: schema.whatsappChats.lid,
      grupo: schema.whatsappChats.isGroup,
      instancia: schema.whatsappNumbers.instanceName,
      dono: schema.whatsappNumbers.ownerPersonId,
      linha: schema.whatsappNumbers.phone,
      conectado: sql<boolean>`${schema.whatsappNumbers.status} = 'conectado'`,
    })
    .from(schema.whatsappChats)
    .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
    .where(eq(schema.whatsappChats.id, chatId));
  if (!c) throw new ErroParaTela("Conversa não encontrada.");
  return { ...c, responde: c.dono === personId };
}

/** Recusas em que tentar de novo não adianta: dizem o que fazer. */
const RECUSAS: Record<string, string> = {
  mensagem_inexistente: "O Omni não encontrou esta mensagem no WhatsApp conectado. Edite pelo celular.",
  mensagem_nao_editavel: "Esta mensagem só dá para editar pelo celular.",
};

/** Faz no WhatsApp (modo real) — em ensaio não sai nada; desligado recusa. */
async function noWhatsApp(c: { conectado: boolean }, fazer: (w: NonNullable<ReturnType<typeof getWhatsApp>>["whatsapp"]) => Promise<void>): Promise<"ensaio" | "real"> {
  const modo = getEnv().WHATSAPP_ENVIO;
  if (modo === "desligado") throw new ErroParaTela("O envio pelo WhatsApp está desligado neste ambiente.");
  if (modo === "ensaio") return "ensaio";
  const w = getWhatsApp();
  if (!w || !c.conectado) throw new ErroParaTela("O WhatsApp deste número não está conectado.");
  try {
    await fazer(w.whatsapp);
  } catch (error) {
    if (!(error instanceof WhatsAppError)) throw error;
    // O motivo só no log do servidor (rota e status, sem conversa nem texto): a tela mostra a frase curta.
    console.error("[whatsapp] ação recusada:", error.status, error.code ?? "", error.message);
    throw new ErroParaTela(RECUSAS[error.code ?? ""] ?? "O WhatsApp não aceitou agora. Tente de novo.");
  }
  return "real";
}

/**
 * Leva ao celular o que hoje fica no Omni (fixar, favoritar), pela ponte de ações: só com o envio
 * real, a ponte ligada e o dono do número. Se o celular não aceitar, fica no Omni (sem erro).
 */
async function noCelular(
  personId: string,
  chatId: string,
  fazer: (ponte: NonNullable<ReturnType<typeof getPonteDeAcoes>>, linha: string, c: Awaited<ReturnType<typeof conversa>>) => Promise<void>,
): Promise<boolean> {
  const ponte = getPonteDeAcoes();
  if (getEnv().WHATSAPP_ENVIO !== "real" || !ponte) return false;
  const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, chatId));
  if (!c.responde || !c.conectado || !c.linha) return false;
  try {
    await fazer(ponte, c.linha, c);
    return true;
  } catch (error) {
    console.error("[whatsapp] ação não chegou ao celular:", (error as { code?: string }).code ?? (error as Error).name);
    return false;
  }
}

const chave = (c: { jid: string; grupo: boolean }, m: Mensagem) => ({ remoteJid: c.jid, fromMe: m.deMim, id: m.waId, participant: c.grupo && !m.deMim ? (m.autorId ?? null) : null });

// ---------------------------------------------------------------- no WhatsApp

export const reagirMensagem = createServerFn({ method: "POST" })
  .validator(mensagemSchema.extend({ emoji: z.string().max(16) }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!c.responde) throw new ErroParaTela("Só quem responde por este número reage.");
    const modo = await noWhatsApp(c, (w) => w.reagir(c.instancia, chave(c, data), data.emoji));
    await getPool().query("SELECT app.whatsapp_registrar_reacao($1, $2, $3, $4, true, NULL, NULL, $5, now())", [c.instancia, c.jid, c.lid, data.waId, data.emoji]);
    return { modo };
  });

export const apagarMensagem = createServerFn({ method: "POST" })
  .validator(mensagemSchema.extend({ paraTodos: z.boolean(), em: z.iso.datetime().optional() }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" | "so-para-mim" }> => {
    const personId = await pessoa();
    if (!data.paraTodos) {
      await withPerson(getPool(), personId, (db) =>
        db
          .insert(schema.whatsappMessageFlags)
          .values({ personId, chatId: data.chatId, waId: data.waId, hidden: true })
          .onConflictDoUpdate({ target: [schema.whatsappMessageFlags.personId, schema.whatsappMessageFlags.chatId, schema.whatsappMessageFlags.waId], set: { hidden: true, updatedAt: new Date() } }),
      );
      return { modo: "so-para-mim" };
    }
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!c.responde || !data.deMim) throw new ErroParaTela("Só dá para apagar para todos uma mensagem sua.");
    // O WhatsApp só deixa apagar para todos por cerca de 2 dias.
    if (data.em && Date.now() - Date.parse(data.em) > 2 * 24 * 3600_000) throw new ErroParaTela("Passou o prazo do WhatsApp para apagar para todos. Apague só para você.");
    const modo = await noWhatsApp(c, (w) => w.apagarParaTodos(c.instancia, chave(c, data)));
    await getPool().query("SELECT app.whatsapp_registrar_apagada($1, $2, $3, $4)", [c.instancia, c.jid, c.lid, data.waId]);
    return { modo };
  });

export const editarMensagem = createServerFn({ method: "POST" })
  .validator(mensagemSchema.extend({ texto: z.string().trim().min(1, "Escreva a mensagem.").max(4096), em: z.iso.datetime().optional() }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!c.responde || !data.deMim) throw new ErroParaTela("Só dá para editar uma mensagem sua.");
    // Como no WhatsApp: só nos primeiros 15 minutos.
    if (data.em && Date.now() - Date.parse(data.em) > 15 * 60_000) throw new ErroParaTela("O WhatsApp só deixa editar nos primeiros 15 minutos.");
    const modo = await noWhatsApp(c, (w) => w.editar(c.instancia, chave(c, data), data.texto));
    await getPool().query("SELECT app.whatsapp_registrar_edicao($1, $2, $3, $4, $5, now())", [c.instancia, c.jid, c.lid, data.waId, data.texto]);
    return { modo };
  });

/** Encaminhar até 10 mensagens para até 5 conversas (texto; foto, vídeo, áudio e arquivo vão como arquivo; a voz, como mensagem de voz). */
export const encaminharMensagens = createServerFn({ method: "POST" })
  .validator(
    z.object({
      deChatId: z.uuid(),
      mensagens: z.array(z.object({ waId: z.string().min(1).max(128), tipo: z.string().max(20), texto: z.string().max(4096).nullable(), arquivo: z.string().max(255).nullable() })).min(1).max(10),
      paraChatIds: z.array(z.uuid()).min(1).max(5),
    }),
  )
  .handler(async ({ data }): Promise<{ enviadas: number; modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const origem = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.deChatId));
    let enviadas = 0;
    let modo: "ensaio" | "real" = "ensaio";
    for (const para of data.paraChatIds) {
      for (const m of data.mensagens) {
        let arquivo: Parameters<typeof enviarPeloWhatsApp>[3];
        if (m.tipo !== "texto") {
          const w = getWhatsApp();
          const midia = w && getEnv().WHATSAPP_ENVIO === "real" ? await w.whatsapp.midia(origem.instancia, m.waId).catch(() => null) : null;
          // Qualquer tipo, como no WhatsApp (o tipo é normalizado no envio); até 16 MB.
          if (midia && midia.conteudo.length && midia.conteudo.length <= MAX_ARQUIVO) {
            arquivo = { conteudo: midia.conteudo, mimetype: midia.mimetype, nome: m.arquivo ?? midia.nome ?? "arquivo" };
          } else if (getEnv().WHATSAPP_ENVIO === "real") {
            throw new ErroParaTela(midia ? "Um dos arquivos passa de 16 MB e não dá para encaminhar pelo Omni." : "Não foi possível encaminhar um dos arquivos (não está mais disponível).");
          }
        }
        const texto = m.texto ?? (arquivo ? "" : `[${m.arquivo ?? m.tipo}]`);
        const r = await enviarPeloWhatsApp(personId, para, texto, arquivo);
        modo = r.modo;
        enviadas += 1;
      }
    }
    return { enviadas, modo };
  });

// ---------------------------------------------------------------- no Omni

export const favoritarMensagem = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), waId: z.string().min(1).max(128), favorita: z.boolean(), deMim: z.boolean().optional() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, (db) =>
      db
        .insert(schema.whatsappMessageFlags)
        .values({ personId, chatId: data.chatId, waId: data.waId, starred: data.favorita })
        .onConflictDoUpdate({ target: [schema.whatsappMessageFlags.personId, schema.whatsappMessageFlags.chatId, schema.whatsappMessageFlags.waId], set: { starred: data.favorita, updatedAt: new Date() } }),
    );
    await noCelular(personId, data.chatId, (p, linha, c) => p.favoritar(linha, c.jid, data.waId, data.deMim ?? false, data.favorita));
    return { ok: true };
  });

/** Fixar uma mensagem no topo da conversa (até 3, como no WhatsApp: a mais antiga sai). Só o dono do número. */
export const fixarMensagem = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), waId: z.string().min(1).max(128), fixar: z.boolean(), deMim: z.boolean().optional(), autorId: z.string().max(200).nullable().optional() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const c = await conversa(db, personId, data.chatId);
      if (!c.responde) throw new ErroParaTela("Só quem responde por este número fixa mensagens.");
      const p = schema.whatsappPinnedMessages;
      if (!data.fixar) {
        await db.delete(p).where(and(eq(p.chatId, data.chatId), eq(p.waId, data.waId)));
        return;
      }
      await db.insert(p).values({ chatId: data.chatId, waId: data.waId, pinnedBy: personId }).onConflictDoNothing();
      const fixadas = await db.select({ waId: p.waId }).from(p).where(eq(p.chatId, data.chatId)).orderBy(sql`${p.pinnedAt} DESC`);
      for (const f of fixadas.slice(3)) await db.delete(p).where(and(eq(p.chatId, data.chatId), eq(p.waId, f.waId)));
    });
    // No WhatsApp, a mensagem fixada aparece para todos na conversa (como no celular).
    await noCelular(personId, data.chatId, (p, linha, c) =>
      p.fixarMensagem(linha, c.jid, { id: data.waId, fromMe: data.deMim ?? false, participante: c.grupo && !data.deMim ? (data.autorId ?? null) : null }, data.fixar),
    );
    return { ok: true };
  });

/** Fixar a conversa no topo da lista desta pessoa (até 3, como no WhatsApp). */
export const fixarConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), fixar: z.boolean() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const p = schema.whatsappChatPins;
      if (!data.fixar) {
        await db.delete(p).where(and(eq(p.personId, personId), eq(p.chatId, data.chatId)));
        return;
      }
      const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(p).where(eq(p.personId, personId));
      if ((n?.n ?? 0) >= 3) throw new ErroParaTela("Dá para fixar até 3 conversas. Desafixe uma antes.");
      await db.insert(p).values({ personId, chatId: data.chatId }).onConflictDoNothing();
    });
    await noCelular(personId, data.chatId, (p, linha, c) => p.fixarConversa(linha, c.jid, data.fixar));
    return { ok: true };
  });

// ---------------------------------------------------------------- controle da conversa (0098)

const SILENCIO = { "8h": 8 * 3600_000, "1s": 7 * 86400_000 } as const;

async function ajustar(personId: string, chatId: string, campo: "silenciar" | "temporarias" | "bloqueio", v: { ate?: string | null; segundos?: number; bloqueada?: boolean }) {
  const [r] = (
    await withPerson(getPool(), personId, (db) =>
      db.execute<{ ok: boolean }>(
        sql`SELECT app.whatsapp_ajustar_conversa(${chatId}::uuid, ${campo}, ${v.ate ?? null}::timestamptz, ${v.segundos ?? null}::int, ${v.bloqueada ?? null}::boolean) AS ok`,
      ),
    )
  ).rows;
  if (!r?.ok) throw new ErroParaTela("Só quem responde por este número muda esta conversa.");
}

/**
 * Silenciar a conversa (8 horas, 1 semana ou sempre; null volta a avisar), como no WhatsApp Web:
 * cala a notificação do Omni e, com o envio real, silencia também no celular.
 */
export const silenciarConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), por: z.enum(["8h", "1s", "sempre"]).nullable() }))
  .handler(async ({ data }): Promise<{ noCelular: boolean }> => {
    const personId = await pessoa();
    const ate = data.por === null ? null : data.por === "sempre" ? -1 : Date.now() + SILENCIO[data.por];
    await ajustar(personId, data.chatId, "silenciar", { ate: ate === null ? null : ate === -1 ? "infinity" : new Date(ate).toISOString() });
    const noCel = await noCelular(personId, data.chatId, (p, linha, c) => p.silenciar(linha, c.jid, ate));
    return { noCelular: noCel };
  });

/** Ao WhatsApp de verdade (bloquear, temporárias): só com o envio real e a ponte; o erro vira mensagem. */
async function soNoWhatsApp(personId: string, chatId: string, fazer: (p: NonNullable<ReturnType<typeof getPonteDeAcoes>>, linha: string, c: Awaited<ReturnType<typeof conversa>>) => Promise<void>) {
  if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).");
  const ponte = getPonteDeAcoes();
  if (!ponte) throw new ErroParaTela("Esta ação ainda não pode ser feita por este Omni.");
  const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, chatId));
  if (!c.responde) throw new ErroParaTela("Só quem responde por este número muda esta conversa.");
  if (!c.conectado || !c.linha) throw new ErroParaTela("O WhatsApp deste número não está conectado.");
  try {
    await fazer(ponte, c.linha, c);
  } catch (error) {
    if (error instanceof WhatsAppError) {
      // O motivo só no log do servidor (rota e status, sem a conversa).
      console.error("[whatsapp] ação recusada:", error.status, error.code ?? "", error.message);
      if (error.status === 403 || error.code === "forbidden") throw new ErroParaTela("Só os administradores do grupo podem mudar isso.");
      throw new ErroParaTela("O WhatsApp não aceitou agora. Tente de novo.");
    }
    throw error;
  }
  return c;
}

export const bloquearContato = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), bloquear: z.boolean() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    const c = await soNoWhatsApp(personId, data.chatId, (p, linha, c) => {
      if (c.grupo) throw new ErroParaTela("Grupos não se bloqueiam: saia do grupo.");
      return p.bloquear(linha, c.jid, data.bloquear);
    });
    await ajustar(personId, data.chatId, "bloqueio", { bloqueada: data.bloquear });
    await withPerson(getPool(), personId, (db) =>
      db.insert(schema.auditLog).values({ actorPersonId: personId, action: data.bloquear ? "whatsapp.contato_bloqueado" : "whatsapp.contato_desbloqueado", entityType: "whatsapp_chat", entityId: data.chatId, metadata: { grupo: c.grupo } }),
    );
    return { ok: true };
  });

/** A última mensagem da conversa: a do Omni; sem ela (só histórico do pareamento), a da Evolution. */
async function ultimaParaApagar(personId: string, chatId: string) {
  const u = await ultimaMensagem(personId, chatId);
  const w = getWhatsApp();
  if (u || !w) return u;
  const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, chatId));
  for (const jid of [c.jid, c.lid]) {
    if (!jid) continue;
    const r = await w.whatsapp.mensagens(c.instancia, { jid }, 1, 1);
    const m = r.registros.length ? lerMensagemEvolution(c.instancia, r.registros[0]) : null;
    if (m) return { id: m.id, fromMe: m.deMim, em: m.em.getTime() };
  }
  return null;
}

/**
 * Apagar a conversa com uma pessoa (0126), como no WhatsApp Web: com o envio real, primeiro em todos os
 * aparelhos (se o WhatsApp não aceitar, nada muda no Omni); depois as mensagens saem do Omni. Devolve
 * até quando foi apagada, para a tela tirar também o histórico guardado no aparelho.
 */
export const apagarConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid() }))
  .handler(async ({ data }): Promise<{ ate: string | null }> => {
    const personId = await pessoa();
    const k = schema.whatsappChats;
    // O momento da última mensagem antes de ir ao WhatsApp: a que chegar no meio do caminho fica. Em
    // texto, com os microssegundos do banco (a data do JavaScript os perde).
    const [antes] = await withPerson(getPool(), personId, async (db) => {
      const c = await conversa(db, personId, data.chatId);
      if (!c.responde) throw new ErroParaTela("Só quem responde por este número apaga esta conversa.");
      if (c.grupo) throw new ErroParaTela("Conversa de grupo não se apaga pelo Omni: saia do grupo.");
      return db
        .select({
          ate: sql<string | null>`greatest(${k.lastMessageAt}, ${k.clearedAt}, (SELECT max(m.sent_at) FROM whatsapp_messages m WHERE m.chat_id = ${data.chatId}::uuid))::text`,
        })
        .from(k)
        .where(eq(k.id, data.chatId));
    });
    if (getEnv().WHATSAPP_ENVIO === "real") {
      await soNoWhatsApp(personId, data.chatId, async (p, linha, c) => {
        const ultima = await ultimaParaApagar(personId, data.chatId);
        // Conversa aberta e nunca usada: não existe no celular.
        if (ultima) await p.apagarConversa(linha, c.jid, ultima);
      });
    }
    const [r] = await withPerson(getPool(), personId, async (db) => {
      const x = (await db.execute<{ ok: boolean }>(sql`SELECT app.whatsapp_apagar_conversa(${data.chatId}::uuid, ${antes?.ate ?? null}::timestamptz) AS ok`)).rows;
      if (!x[0]?.ok) throw new ErroParaTela("Não foi possível apagar esta conversa.");
      await db.insert(schema.auditLog).values({ actorPersonId: personId, action: "whatsapp.conversa_apagada", entityType: "whatsapp_chat", entityId: data.chatId, metadata: {} });
      return db.select({ ate: k.clearedAt }).from(k).where(eq(k.id, data.chatId));
    });
    return { ate: r?.ate?.toISOString() ?? null };
  });

/** Mensagens temporárias: 24 horas, 7 dias ou 90 dias; 0 desliga. No grupo, como o WhatsApp deixar. */
export const mudarTemporarias = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), segundos: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(7776000)]) }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    await soNoWhatsApp(personId, data.chatId, (p, linha, c) => p.temporarias(linha, c.jid, data.segundos));
    await ajustar(personId, data.chatId, "temporarias", { segundos: data.segundos });
    await withPerson(getPool(), personId, (db) =>
      db.insert(schema.auditLog).values({ actorPersonId: personId, action: "whatsapp.temporarias", entityType: "whatsapp_chat", entityId: data.chatId, metadata: { segundos: data.segundos } }),
    );
    return { ok: true };
  });

// ---------------------------------------------------------------- enquete e dados da mensagem

/** A mensagem (RLS) com a conversa e o número. */
async function mensagemDaConversa(personId: string, chatId: string, mensagemId: string) {
  const m = schema.whatsappMessages;
  const [x] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ waId: m.waId, tipo: m.kind, deMim: m.fromMe, autor: m.authorJid, texto: m.body, detalhe: m.detail, status: m.status, em: m.sentAt })
      .from(m)
      .where(and(eq(m.id, mensagemId), eq(m.chatId, chatId))),
  );
  if (!x) throw new ErroParaTela("Mensagem não encontrada.");
  return x;
}

/** Votar numa enquete pelo Omni (a escolha inteira; vazia tira o voto). Só o dono do número, envio real. */
export const votarEnquete = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), mensagemId: z.uuid(), opcoes: z.array(z.string().max(100)).max(12) }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    const msg = await mensagemDaConversa(personId, data.chatId, data.mensagemId);
    const e = msg.detalhe?.enquete;
    if (msg.tipo !== "enquete" || !e) throw new ErroParaTela("Enquete não encontrada.");
    if (!e.segredo) throw new ErroParaTela("Nesta enquete, vote pelo celular (ela chegou antes de o Omni saber votar).");
    const opcoes = [...new Set(data.opcoes)];
    if (opcoes.some((o) => !e.opcoes.includes(o))) throw new ErroParaTela("Escolha uma das opções da enquete.");
    if (!e.multipla && opcoes.length > 1) throw new ErroParaTela("Esta enquete aceita uma resposta só.");
    if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente o voto não vai ao WhatsApp (modo de ensaio).");
    const ponte = getPonteDeAcoes();
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!ponte || !c.responde || !c.conectado || !c.linha) throw new ErroParaTela("Só quem responde por este número vota pelo Omni.");
    try {
      await ponte.votar(c.linha, { jid: c.jid, enqueteId: msg.waId, deMim: msg.deMim, autor: msg.deMim ? null : msg.autor, segredo: e.segredo, opcoes });
    } catch (error) {
      if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não aceitou o voto agora. Tente de novo.");
      throw error;
    }
    // O meu voto já na tela (o eco do WhatsApp confirma depois).
    await getPool().query("SELECT app.whatsapp_registrar_voto($1, $2, $3, $4, true, NULL, $5, now())", [c.instancia, c.jid, c.lid, msg.waId, opcoes]);
    return { ok: true };
  });

/**
 * Tocar numa opção de uma mensagem de empresa (robô de atendimento; 14/12/2026): um botão de resposta ou
 * uma linha da lista, pela posição no que o Omni guardou (o id e o texto vêm do banco, não da tela). Sai
 * como a resposta do WhatsApp, citando a mensagem, pelo envio de sempre (registro, limite, ensaio).
 */
export const responderOpcaoDeEmpresa = createServerFn({ method: "POST" })
  .validator(
    z.object({
      chatId: z.uuid(),
      mensagemId: z.uuid(),
      opcao: z.union([z.object({ botao: z.number().int().min(0).max(20) }), z.object({ secao: z.number().int().min(0).max(20), linha: z.number().int().min(0).max(60) })]),
    }),
  )
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const msg = await mensagemDaConversa(personId, data.chatId, data.mensagemId);
    const e = msg.detalhe?.empresa;
    if (!e || msg.deMim || !msg.waId) throw new ErroParaTela("Mensagem não encontrada.");
    let escolha: { opcaoId: string; texto: string; descricao?: string; indice?: number; lista: boolean };
    if ("botao" in data.opcao) {
      const b = e.botoes?.[data.opcao.botao];
      if (!b || b.acao !== "responder") throw new ErroParaTela("Opção não encontrada.");
      escolha = { opcaoId: b.valor ?? "", texto: b.texto, ...(b.indice !== undefined ? { indice: b.indice } : {}), lista: false };
    } else {
      const l = e.lista?.secoes[data.opcao.secao]?.linhas[data.opcao.linha];
      if (!l) throw new ErroParaTela("Opção não encontrada.");
      escolha = { opcaoId: l.id ?? "", texto: l.texto, ...(l.descricao ? { descricao: l.descricao } : {}), lista: true };
    }
    if (getEnv().WHATSAPP_ENVIO === "real" && !getPonteDeAcoes()) throw new ErroParaTela("Neste ambiente, responda pelo celular.");
    return enviarPeloWhatsApp(personId, data.chatId, escolha.texto, undefined, {
      especial: { tipo: "opcao", formato: e.formato, mensagemId: msg.waId, autor: msg.autor, citadaTexto: msg.texto, ...escolha },
    });
  });

export type DadosDaMensagem = {
  grupo: boolean;
  /** Conversa com pessoa: o status que o WhatsApp mandou. */
  status: string | null;
  lidaPor: Array<{ nome: string; em: string }>;
  entregueA: Array<{ nome: string; em: string | null }>;
  /** A ponte não tem os recibos (mensagem de antes de a Evolution reiniciar). */
  semRecibos: boolean;
};

/** "Dados da mensagem", como no WhatsApp: quem recebeu e quem leu uma mensagem minha (no grupo, cada um). */
export const dadosDaMensagem = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid(), mensagemId: z.uuid() }))
  .handler(async ({ data }): Promise<DadosDaMensagem> => {
    const personId = await pessoa();
    const msg = await mensagemDaConversa(personId, data.chatId, data.mensagemId);
    if (!msg.deMim) throw new ErroParaTela("Os dados de leitura são das suas mensagens.");
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!c.responde) throw new ErroParaTela("Só quem responde por este número vê quem leu.");
    if (!c.grupo) return { grupo: false, status: msg.status, lidaPor: [], entregueA: [], semRecibos: false };
    const ponte = getPonteDeAcoes();
    let recibos: Array<{ quem: string; entregue: number | null; lida: number | null }> | null = null;
    if (ponte && c.conectado && c.linha) {
      try {
        recibos = (await ponte.recibos(c.linha, [msg.waId]))[msg.waId] ?? null;
      } catch (error) {
        if (!(error instanceof WhatsAppError)) throw error;
      }
    }
    if (!recibos) return { grupo: true, status: msg.status, lidaPor: [], entregueA: [], semRecibos: true };
    // Nomes pela agenda do número, senão o nome de perfil que veio nas mensagens, senão o número.
    const { agenda, perfis } = await withPerson(getPool(), personId, async (db) => {
      const [n] = await db.select({ id: schema.whatsappNumbers.id, lida: schema.whatsappNumbers.contactsSyncedAt }).from(schema.whatsappNumbers).innerJoin(schema.whatsappChats, eq(schema.whatsappChats.numberId, schema.whatsappNumbers.id)).where(eq(schema.whatsappChats.id, data.chatId));
      const agenda = n?.lida ? montarAgenda(await db.select().from(schema.whatsappContacts).where(eq(schema.whatsappContacts.numberId, n.id))) : null;
      const autores = await db
        .select({ jid: schema.whatsappMessages.authorJid, nome: sql<string | null>`max(${schema.whatsappMessages.authorName})` })
        .from(schema.whatsappMessages)
        .where(and(eq(schema.whatsappMessages.chatId, data.chatId), inArray(schema.whatsappMessages.authorJid, recibos!.map((r) => r.quem))))
        .groupBy(schema.whatsappMessages.authorJid);
      return { agenda, perfis: new Map(autores.flatMap((a) => (a.jid ? [[a.jid, a.nome] as const] : []))) };
    });
    const nome = (jid: string) => {
      const n = nomeDoAutor(jid, perfis.get(jid) ?? null, agenda);
      return n.perfil ?? n.autor ?? jid.split("@")[0]!;
    };
    const iso = (s: number | null) => (s ? new Date(s * 1000).toISOString() : null);
    return {
      grupo: true,
      status: msg.status,
      lidaPor: recibos.filter((r) => r.lida).sort((a, b) => b.lida! - a.lida!).map((r) => ({ nome: nome(r.quem), em: iso(r.lida)! })),
      entregueA: recibos.filter((r) => !r.lida).sort((a, b) => (b.entregue ?? 0) - (a.entregue ?? 0)).map((r) => ({ nome: nome(r.quem), em: iso(r.entregue) })),
      semRecibos: false,
    };
  });

/** Conversa favorita desta pessoa (filtro "Favoritas" da lista, como no WhatsApp Web; 0097). Fica no Omni. */
export const favoritarConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), favorita: z.boolean() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    const f = schema.whatsappChatFavorites;
    await withPerson(getPool(), personId, (db) =>
      data.favorita
        ? db.insert(f).values({ personId, chatId: data.chatId }).onConflictDoNothing()
        : db.delete(f).where(and(eq(f.personId, personId), eq(f.chatId, data.chatId))),
    ).catch((error: unknown) => {
      if (error instanceof ErroParaTela) throw error;
      throw new ErroParaTela("Não foi possível mudar as favoritas.");
    });
    return { ok: true };
  });

export type MensagemFavorita = {
  chatId: string;
  waId: string;
  /** Id no Omni (null: está só no histórico do aparelho). */
  id: string | null;
  tipo: string | null;
  texto: string | null;
  arquivo: string | null;
  em: string;
  deMim: boolean;
  autor: string | null;
};

/** Mensagens favoritas desta pessoa (todas ou de uma conversa), as mais novas primeiro. */
export const mensagensFavoritas = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid().optional() }))
  .handler(async ({ data }): Promise<MensagemFavorita[]> => {
    const personId = await pessoa();
    const f = schema.whatsappMessageFlags;
    const m = schema.whatsappMessages;
    const linhas = await withPerson(getPool(), personId, (db) =>
      db
        .select({ chatId: f.chatId, waId: f.waId, marcadaEm: f.updatedAt, id: m.id, tipo: m.kind, texto: m.body, arquivo: m.fileName, em: m.sentAt, deMim: m.fromMe, autor: m.authorName, apagada: m.deletedAt })
        .from(f)
        .leftJoin(m, and(eq(m.chatId, f.chatId), eq(m.waId, f.waId)))
        .where(and(eq(f.personId, personId), eq(f.starred, true), ...(data.chatId ? [eq(f.chatId, data.chatId)] : [])))
        .orderBy(sql`coalesce(${m.sentAt}, ${f.updatedAt}) DESC`)
        .limit(300),
    );
    return linhas
      .filter((x) => !x.apagada)
      .map((x) => ({
        chatId: x.chatId,
        waId: x.waId,
        id: x.id,
        tipo: x.tipo,
        texto: x.texto,
        arquivo: x.arquivo,
        em: (x.em ?? x.marcadaEm).toISOString(),
        deMim: x.deMim ?? false,
        autor: x.deMim ? null : x.autor,
      }));
  });

/**
 * Adicionar (ou editar) contato, como no WhatsApp Web (0088): com o envio real e a ponte de ações
 * ligada, salva na agenda do celular do número — e por ela em todos os aparelhos; sem isso
 * (ensaio), fica só no Omni (nome dado no Omni). Só o dono do número.
 */
export const salvarContatoWhatsApp = createServerFn({ method: "POST" })
  .validator(
    z.object({
      numberId: z.uuid(),
      telefone: z.string().regex(/^\d{8,15}$/, "Número inválido."),
      nome: z.string().trim().min(1, "Escreva o nome.").max(120),
      /** Conversa com a pessoa (quando há): no ensaio, o nome fica nela. */
      chatId: z.uuid().optional(),
    }),
  )
  .handler(async ({ data }): Promise<{ noCelular: boolean; aviso: string | null }> => {
    const personId = await pessoa();
    const [numero] = await withPerson(getPool(), personId, (db) =>
      db
        .select({ dono: schema.whatsappNumbers.ownerPersonId, telefone: schema.whatsappNumbers.phone, status: schema.whatsappNumbers.status })
        .from(schema.whatsappNumbers)
        .where(eq(schema.whatsappNumbers.id, data.numberId)),
    );
    if (!numero || numero.dono !== personId) throw new ErroParaTela("Só o dono do número adiciona contatos.");
    const jid = `${data.telefone}@s.whatsapp.net`;
    const ponte = getPonteDeAcoes();
    let noCelular = false;
    let aviso: string | null = null;
    if (getEnv().WHATSAPP_ENVIO === "real" && ponte && numero.status === "conectado" && numero.telefone) {
      try {
        await ponte.salvarContato(numero.telefone, jid, data.nome);
        noCelular = true;
      } catch (error) {
        // A agenda do WhatsApp deste número não está sincronizada: mandar assim poderia estragar os
        // dados no servidor do WhatsApp (a ponte recusa). Fica no Omni.
        if ((error as { code?: string }).code !== "colecao_fora_de_sincronia") {
          throw new ErroParaTela("O WhatsApp não salvou o contato agora. Confira se o número está conectado e tente de novo.");
        }
        aviso = "Contato salvo no Omni. A agenda do WhatsApp deste número não está sincronizada; salve também no celular.";
      }
    }
    await withPerson(getPool(), personId, async (db) => {
      await db
        .insert(schema.whatsappContacts)
        .values({ numberId: data.numberId, jid, phone: data.telefone, savedName: data.nome })
        .onConflictDoUpdate({ target: [schema.whatsappContacts.numberId, schema.whatsappContacts.jid], set: { savedName: data.nome, updatedAt: new Date() } });
      // Fora do celular (ensaio, ponte desligada), o nome também fica na conversa (nome dado no Omni).
      if (!noCelular && data.chatId) await db.execute(sql`SELECT app.whatsapp_renomear_contato(${data.chatId}::uuid, ${data.nome})`);
    });
    return { noCelular, aviso };
  });

