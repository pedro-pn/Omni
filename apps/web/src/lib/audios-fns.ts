import { withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getWhatsApp } from "../server/whatsapp.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Tempo total dos áudios antigos antes do play (02/12/2026). Os áudios novos já trazem a duração que o
 * WhatsApp manda na mensagem (`detalhe.segundos`, pelo webhook e pelo histórico do aparelho); os de
 * antes vêm daqui: a Evolution guarda cada mensagem com o `audioMessage.seconds`, e uma consulta por
 * conversa traz todos, sem baixar arquivo nenhum. Nada é guardado no Omni.
 *
 * Quem vê a conversa (RLS de whatsapp_chats): o dono do número lê a instância direto; quem vê o grupo
 * pela missão passa pela mesma regra que já lhe permite baixar o áudio (app.midia_whatsapp).
 */
export const duracoesDosAudios = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid() }))
  .handler(async ({ data }): Promise<Record<string, number>> => {
    const personId = await personIdFromRequest(getRequest());
    if (!personId) throw new ErroParaTela("Sessão expirada. Entre de novo.");
    const w = getWhatsApp();
    if (!w) return {};
    const [c] = await withPerson(getPool(), personId, async (db) =>
      (
        await db.execute<{ instancia: string | null; jid: string; lid: string | null }>(sql`
          SELECT coalesce(
                   (SELECT n.instance_name FROM whatsapp_numbers n WHERE n.id = c.number_id AND n.status <> 'removido'),
                   (SELECT x.instancia FROM whatsapp_messages m CROSS JOIN LATERAL app.midia_whatsapp(m.id) x
                     WHERE m.chat_id = c.id AND m.kind = 'audio' LIMIT 1)
                 ) AS instancia,
                 c.jid, c.lid
            FROM whatsapp_chats c
           WHERE c.id = ${data.chatId}::uuid`)
      ).rows,
    );
    if (!c?.instancia) return {};
    try {
      return Object.fromEntries(await w.whatsapp.duracoesDosAudios(c.instancia, [c.jid, ...(c.lid ? [c.lid] : [])]));
    } catch {
      // Sem a Evolution agora: o player tenta pelo próprio arquivo.
      return {};
    }
  });
