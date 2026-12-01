import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../server/db.ts";
import { JID_DA_FOTO, respostaVazia, servirFotoDoPerfil } from "../../../../server/foto-perfil.ts";
import { personIdFromRequest } from "../../../../server/session.ts";

/**
 * Foto de um contato nas listas de escolha (nova conversa, novo grupo, encaminhar, enviar contato),
 * como no WhatsApp Web: só pelo número da própria pessoa (dona do número); nada fica guardado.
 */
export const Route = createFileRoute("/api/whatsapp/foto-contato/$numberId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return respostaVazia(401);
        const id = z.uuid().safeParse(params.numberId);
        const jid = z.string().regex(JID_DA_FOTO).safeParse(new URL(request.url).searchParams.get("p"));
        if (!id.success || !jid.success) return respostaVazia(400);
        const [n] = await withPerson(getPool(), personId, (db) =>
          db
            .select({ instancia: schema.whatsappNumbers.instanceName })
            .from(schema.whatsappNumbers)
            .where(and(eq(schema.whatsappNumbers.id, id.data), eq(schema.whatsappNumbers.ownerPersonId, personId))),
        );
        if (!n) return respostaVazia(404);
        return servirFotoDoPerfil(n.instancia, jid.data);
      },
    },
  },
});
