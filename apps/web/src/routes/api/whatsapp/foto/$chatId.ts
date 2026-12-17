import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../server/db.ts";
import { respostaVazia, servirFotoDaConversa } from "../../../../server/foto-perfil.ts";
import { personIdFromRequest } from "../../../../server/session.ts";

/**
 * Foto de uma conversa do WhatsApp (contato ou grupo), pelo servidor: o banco
 * confere quem vê o número (RLS) e a imagem vem do endereço que o WhatsApp
 * informou (server/foto-perfil.ts). Nada fica guardado no Omni; o navegador
 * guarda por algumas horas.
 */
export const Route = createFileRoute("/api/whatsapp/foto/$chatId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return respostaVazia(401, 600);
        const id = z.uuid().safeParse(params.chatId);
        if (!id.success) return respostaVazia(400, 600);
        const [c] = await withPerson(getPool(), personId, (db) =>
          db
            .select({ guardado: schema.whatsappChats.photoUrl, jid: schema.whatsappChats.jid, instancia: schema.whatsappNumbers.instanceName, status: schema.whatsappNumbers.status })
            .from(schema.whatsappChats)
            .leftJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
            .where(eq(schema.whatsappChats.id, id.data)),
        );
        if (!c) return respostaVazia(404, 600);
        return servirFotoDaConversa({ guardado: c.guardado, jid: c.jid, instancia: c.instancia, conectado: c.status === "conectado" });
      },
    },
  },
});
