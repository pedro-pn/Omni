import { schema, withPerson } from "@omni/db";
import { and, desc, eq, isNull, notInArray } from "drizzle-orm";

import { getPool } from "./db.ts";
import { getEnv } from "./env.ts";
import { getPonteDeAcoes } from "./whatsapp.ts";
import { conversaDoDono, type NumeroDaConversa } from "./whatsapp-presenca.ts";

/**
 * Leva ao celular o que a pessoa faz no Omni com a conversa (30/11/2026), como o WhatsApp Web:
 * arquivar/desarquivar e marcar como lida/não lida. Só com o envio real, a ponte ligada e pelo
 * número da própria pessoa; se o celular não aceitar, fica no Omni (sem erro na tela).
 */

type Ponte = NonNullable<ReturnType<typeof getPonteDeAcoes>>;

export async function noCelularDoDono(personId: string, chatId: string, fazer: (ponte: Ponte, alvo: NumeroDaConversa) => Promise<void>): Promise<boolean> {
  const ponte = getPonteDeAcoes();
  if (getEnv().WHATSAPP_ENVIO !== "real" || !ponte) return false;
  const alvo = await conversaDoDono(personId, chatId);
  if (!alvo) return false;
  try {
    await fazer(ponte, alvo);
    return true;
  } catch (error) {
    console.error("[whatsapp] ação não chegou ao celular:", (error as { code?: string }).code ?? (error as Error).name);
    return false;
  }
}

/** A última mensagem que se vê na conversa, sem os avisos do Omni, que não existem no WhatsApp (o WhatsApp pede para arquivar e marcar como lida). */
export async function ultimaMensagem(personId: string, chatId: string): Promise<{ id: string; fromMe: boolean; em: number } | null> {
  const m = schema.whatsappMessages;
  const [u] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ id: m.waId, fromMe: m.fromMe, em: m.sentAt })
      .from(m)
      .where(and(eq(m.chatId, chatId), notInArray(m.kind, ["outro", "aviso"]), isNull(m.deletedAt)))
      .orderBy(desc(m.sentAt))
      .limit(1),
  );
  return u ? { id: u.id, fromMe: u.fromMe, em: u.em.getTime() } : null;
}

export async function arquivarNoCelular(personId: string, chatId: string, arquivar: boolean): Promise<boolean> {
  const u = await ultimaMensagem(personId, chatId);
  if (!u) return false;
  return noCelularDoDono(personId, chatId, (p, a) => p.arquivar(a.telefone, a.jid, arquivar, u));
}

export async function marcarLidaNoCelular(personId: string, chatId: string, lida: boolean): Promise<boolean> {
  const u = await ultimaMensagem(personId, chatId);
  if (!u) return false;
  return noCelularDoDono(personId, chatId, (p, a) => p.marcarLida(a.telefone, a.jid, lida, u));
}
