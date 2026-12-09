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
import { contatosDoMeuStatus } from "../server/status-contatos.ts";
import { getPonteDeAcoes } from "../server/whatsapp.ts";
import { meuNumeroConectado } from "../server/whatsapp-presenca.ts";
import { ErroParaTela } from "./erros.ts";
import { montarAgenda } from "./nomes-whatsapp.ts";
import { agruparStatus, type StatusDeAlguem } from "./status.ts";

/**
 * Status do WhatsApp no Omni (30/11/2026), como no WhatsApp Web: os dos contatos (das últimas 24 h,
 * agrupados por pessoa, os não vistos primeiro) e os meus. Só o dono do número (0101). Ver marca
 * como visto no Omni e, com o envio real, avisa quem postou (a privacidade da conta vale). O meu
 * status pode ser apagado (07/12/2026, 0118): some para os contatos e nos meus outros aparelhos.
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

/**
 * Apagar o meu status, como no WhatsApp Web: a revogação vai pela ponte aos mesmos contatos (a agenda)
 * e aos meus outros aparelhos; só depois sai do Omni. Só com o envio real e pelo número que postou.
 */
export const apagarMeuStatus = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente o status não vai ao WhatsApp (modo de ensaio).");
    const st = schema.whatsappStatuses;
    const [s] = await withPerson(getPool(), personId, (db) =>
      db
        .select({ waId: st.waId, instancia: schema.whatsappNumbers.instanceName })
        .from(st)
        .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, st.numberId))
        .where(and(eq(st.id, data.id), eq(st.fromMe, true)))
        .limit(1),
    );
    if (!s) throw new ErroParaTela("Este status não está mais aqui.");
    const ponte = getPonteDeAcoes();
    const n = ponte ? await meuNumeroConectado(personId) : null;
    if (!ponte || !n || n.instancia !== s.instancia) throw new ErroParaTela("Conecte o seu WhatsApp para apagar o status.");
    try {
      await ponte.apagarStatus(n.telefone, { id: s.waId, contatos: await contatosDoMeuStatus(personId) });
    } catch (error) {
      if (error instanceof WhatsAppError && error.status === 504) throw new ErroParaTela("O WhatsApp está demorando para confirmar. Confira no celular se o status saiu antes de tentar de novo.");
      if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não aceitou agora. Tente de novo.");
      throw error;
    }
    await withPerson(getPool(), personId, async (db) => {
      await db.delete(st).where(and(eq(st.id, data.id), eq(st.fromMe, true)));
      await db.insert(schema.auditLog).values({ actorPersonId: personId, action: "whatsapp.status_apagado", entityType: "whatsapp_number" });
    });
    return { ok: true };
  });
