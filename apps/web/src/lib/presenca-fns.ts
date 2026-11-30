import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { presencasDaConversa, type PresencaNaConversa } from "../server/eventos.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { sinalizarPresenca } from "../server/whatsapp-presenca.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Presença na conversa, como no WhatsApp Web (30/11/2026): a tela avisa "online" (a cada 20 s, com
 * a janela em foco), "ausente" (saiu da janela), "digitando"/"gravando"/"pausado" (na caixa de
 * escrever) e recebe a última presença de quem está na conversa (o resto chega pelo SSE).
 */

export const presencaNaConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid().optional(), estado: z.enum(["online", "ausente", "digitando", "gravando", "pausado"]) }))
  .handler(async ({ data }): Promise<{ real: boolean; presencas: PresencaNaConversa[] }> => {
    const personId = await personIdFromRequest(getRequest());
    if (!personId) throw new ErroParaTela("Sessão expirada. Entre de novo.");
    await exigirModulo(personId, "whatsapp");
    let presencas: PresencaNaConversa[] = [];
    if (data.chatId) {
      const chatId = data.chatId;
      // Só de quem vê a conversa (RLS).
      const [c] = await withPerson(getPool(), personId, (db) => db.select({ id: schema.whatsappChats.id }).from(schema.whatsappChats).where(eq(schema.whatsappChats.id, chatId)));
      if (!c) throw new ErroParaTela("Conversa não encontrada.");
      presencas = presencasDaConversa(chatId);
    }
    const real = await sinalizarPresenca(personId, data.estado, data.chatId);
    return { real, presencas };
  });
