import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../server/db.ts";
import { JID_DA_FOTO, respostaVazia, servirFotoDoPerfil } from "../../../../server/foto-perfil.ts";
import { personIdFromRequest } from "../../../../server/session.ts";

/**
 * Foto de quem enviou uma mensagem num grupo (como no WhatsApp Web), pelo servidor: o banco
 * confere que a pessoa vê o grupo (RLS); a foto vem pelo número do grupo (server/foto-perfil.ts).
 */
export const Route = createFileRoute("/api/whatsapp/foto-participante/$chatId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return respostaVazia(401);
        const id = z.uuid().safeParse(params.chatId);
        const jid = z.string().regex(JID_DA_FOTO).safeParse(new URL(request.url).searchParams.get("p"));
        if (!id.success || !jid.success) return respostaVazia(400);
        const [c] = await withPerson(getPool(), personId, (db) =>
          db
            .select({ instancia: schema.whatsappNumbers.instanceName, grupo: schema.whatsappChats.isGroup })
            .from(schema.whatsappChats)
            .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
            .where(eq(schema.whatsappChats.id, id.data)),
        );
        if (!c?.grupo) return respostaVazia(404);
        return servirFotoDoPerfil(c.instancia, jid.data);
      },
    },
  },
});
