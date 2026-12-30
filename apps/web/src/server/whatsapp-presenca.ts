import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";

import { getPool } from "./db.ts";
import { getEnv } from "./env.ts";
import { getPonteDeAcoes, getWhatsApp } from "./whatsapp.ts";

/**
 * Presença e confirmação de leitura, como o WhatsApp Web (30/11/2026). Só com WHATSAPP_ENVIO=real e
 * só pelo número da própria pessoa (quem vê um grupo de missão sem ser o dono do número não marca
 * nada em nome dele). Falha do WhatsApp aqui nunca atrapalha a tela: é melhor perder um "digitando"
 * do que travar a conversa.
 */

export type NumeroDaConversa = { instancia: string; telefone: string; jid: string; grupo: boolean };

/** A conversa, se a pessoa é a dona do número e ele está conectado (o RLS já limita o que ela vê). */
export async function conversaDoDono(personId: string, chatId: string): Promise<NumeroDaConversa | null> {
  const [c] = await withPerson(getPool(), personId, (db) =>
    db
      .select({
        jid: schema.whatsappChats.jid,
        grupo: schema.whatsappChats.isGroup,
        instancia: schema.whatsappNumbers.instanceName,
        telefone: schema.whatsappNumbers.phone,
        dono: schema.whatsappNumbers.ownerPersonId,
        status: schema.whatsappNumbers.status,
      })
      .from(schema.whatsappChats)
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      .where(eq(schema.whatsappChats.id, chatId)),
  );
  return c && c.dono === personId && c.status === "conectado" && c.telefone ? { instancia: c.instancia, telefone: c.telefone, jid: c.jid, grupo: c.grupo } : null;
}

/** O número conectado da pessoa (para "online" sem conversa aberta). */
export async function meuNumeroConectado(personId: string): Promise<{ instancia: string; telefone: string } | null> {
  const [n] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ instancia: schema.whatsappNumbers.instanceName, telefone: schema.whatsappNumbers.phone, status: schema.whatsappNumbers.status })
      .from(schema.whatsappNumbers)
      .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), ne(schema.whatsappNumbers.status, "removido")))
      .orderBy(desc(sql`${schema.whatsappNumbers.status} = 'conectado'`))
      .limit(1),
  );
  return n?.status === "conectado" && n.telefone ? { instancia: n.instancia, telefone: n.telefone } : null;
}

// Números configurados antes do evento de presença recebem o evento na primeira vez (uma por
// processo; se falhar, tenta de novo 10 min depois).
const webhookConferido = new Map<string, number>();
async function garantirEventos(instancia: string) {
  const ultima = webhookConferido.get(instancia);
  if (ultima && (ultima > 0 || Date.now() + ultima < 10 * 60_000)) return;
  const w = getWhatsApp();
  if (!w) return;
  try {
    await w.whatsapp.garantirEventosDoWebhook(instancia, w.webhook);
    webhookConferido.set(instancia, 1);
  } catch {
    webhookConferido.set(instancia, -Date.now());
  }
}

export type EstadoDaPresenca = "online" | "ausente" | "digitando" | "gravando" | "pausado";

/** Manda a presença ao WhatsApp. Devolve false quando não vale neste ambiente ou para esta pessoa. */
export async function sinalizarPresenca(personId: string, estado: EstadoDaPresenca, chatId?: string): Promise<boolean> {
  if (getEnv().WHATSAPP_ENVIO !== "real") return false;
  const ponte = getPonteDeAcoes();
  if (!ponte) return false;
  const conversa = chatId ? await conversaDoDono(personId, chatId) : null;
  const alvo = chatId ? conversa : await meuNumeroConectado(personId);
  if (!alvo) return false;
  await garantirEventos(alvo.instancia);
  try {
    await ponte.presenca(alvo.telefone, estado, conversa?.jid);
    return true;
  } catch (error) {
    if (error instanceof WhatsAppError) return false;
    throw error;
  }
}

/**
 * Confirmação de leitura (✓✓ azul para quem mandou) das mensagens recebidas depois da última
 * leitura da pessoa (até 7 dias, as 100 mais recentes). O WhatsApp respeita a privacidade da conta:
 * com a confirmação de leitura desligada no celular, só os meus aparelhos ficam sabendo.
 */
export async function confirmarLeitura(personId: string, chatId: string, desde: Date | null): Promise<number> {
  if (getEnv().WHATSAPP_ENVIO !== "real") return 0;
  const ponte = getPonteDeAcoes();
  if (!ponte) return 0;
  const alvo = await conversaDoDono(personId, chatId);
  if (!alvo) return 0;
  const semana = new Date(Date.now() - 7 * 24 * 3600_000);
  const corte = desde && desde > semana ? desde : semana;
  const m = schema.whatsappMessages;
  const recebidas = await withPerson(getPool(), personId, (db) =>
    db
      .select({ id: m.waId, autor: m.authorJid })
      .from(m)
      .where(and(eq(m.chatId, chatId), eq(m.fromMe, false), ne(m.kind, "aviso"), isNull(m.deletedAt), gt(m.sentAt, corte)))
      .orderBy(desc(m.sentAt))
      .limit(100),
  );
  if (!recebidas.length) return 0;
  try {
    await ponte.ler(alvo.telefone, alvo.jid, recebidas.map((r) => ({ id: r.id, participante: alvo.grupo ? r.autor : null })));
    return recebidas.length;
  } catch (error) {
    if (error instanceof WhatsAppError) return 0;
    throw error;
  }
}
