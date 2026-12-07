import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, eq, gt, inArray, or } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes } from "../server/whatsapp.ts";
import { meuNumeroConectado } from "../server/whatsapp-presenca.ts";
import { ErroParaTela } from "./erros.ts";
import { montarAgenda } from "./nomes-whatsapp.ts";
import { agruparStatus, type StatusDeAlguem } from "./status.ts";

/**
 * Status do WhatsApp no Omni (30/11/2026), como no WhatsApp Web: os dos contatos (das últimas 24 h,
 * agrupados por pessoa, os não vistos primeiro) e os meus. Só o dono do número (0101). Ver marca
 * como visto no Omni e, com o envio real, avisa quem postou (a privacidade da conta vale).
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

export type { StatusDeAlguem, StatusNaTela } from "./status.ts";

export const statusDoWhatsApp = createServerFn({ method: "GET" }).handler(async (): Promise<{ meus: StatusDeAlguem | null; contatos: StatusDeAlguem[]; real: boolean }> => {
  const personId = await pessoa();
  const st = schema.whatsappStatuses;
  const ch = schema.whatsappChats;
  const { linhas, agenda, conversas } = await withPerson(getPool(), personId, async (db) => {
    const linhas = await db.select().from(st).where(gt(st.expiresAt, new Date())).orderBy(asc(st.postedAt)).limit(2000);
    const numeros = [...new Set(linhas.map((l) => l.numberId))];
    const autores = [...new Set(linhas.flatMap((l) => (l.authorJid ? [l.authorJid] : [])))];
    const contatos = numeros.length ? await db.select().from(schema.whatsappContacts).where(inArray(schema.whatsappContacts.numberId, numeros)) : [];
    // A conversa com cada autor, pelo número ou pelo @lid (para o anel verde na foto).
    const conversas = autores.length
      ? await db
          .select({ id: ch.id, numberId: ch.numberId, jid: ch.jid, lid: ch.lid })
          .from(ch)
          .where(and(inArray(ch.numberId, numeros), eq(ch.isGroup, false), or(inArray(ch.jid, autores), inArray(ch.lid, autores))))
      : [];
    return { linhas, agenda: contatos.length ? montarAgenda(contatos) : null, conversas };
  });
  return { ...agruparStatus(linhas, conversas, agenda), real: getEnv().WHATSAPP_ENVIO === "real" };
});

/** Viu: marca no Omni e, com o envio real, avisa quem postou (como o WhatsApp). */
export const marcarStatusVisto = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.uuid()).min(1).max(50) }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const st = schema.whatsappStatuses;
    const vistos = await withPerson(getPool(), personId, (db) =>
      db
        .update(st)
        .set({ seenAt: new Date() })
        .where(and(inArray(st.id, data.ids), eq(st.fromMe, false)))
        .returning({ waId: st.waId, autor: st.authorJid }),
    );
    const ponte = getPonteDeAcoes();
    if (vistos.length && ponte && getEnv().WHATSAPP_ENVIO === "real") {
      const n = await meuNumeroConectado(personId);
      if (n) {
        await ponte.ler(n.telefone, "status@broadcast", vistos.map((v) => ({ id: v.waId, participante: v.autor }))).catch((error: unknown) => {
          if (!(error instanceof WhatsAppError)) throw error;
        });
      }
    }
    return { ok: true };
  });
