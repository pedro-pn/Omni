import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../server/db.ts";
import { causaDoWhatsApp, foraDoArAgora, MARCA_CAUSA, respostaPassageira } from "../../../../server/falhas-passageiras.ts";
import { personIdFromRequest } from "../../../../server/session.ts";
import { getWhatsApp } from "../../../../server/whatsapp.ts";

/** A foto/vídeo/voz de um status (0101): só o dono do número (RLS); lida da Evolution na hora, nada guardado. */
const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=60" } });

export const Route = createFileRoute("/api/whatsapp/status/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return vazio(401);
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return vazio(400);
        const [s] = await withPerson(getPool(), personId, (db) =>
          db
            .select({ waId: schema.whatsappStatuses.waId, tipo: schema.whatsappStatuses.kind, instancia: schema.whatsappNumbers.instanceName })
            .from(schema.whatsappStatuses)
            .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappStatuses.numberId))
            .where(eq(schema.whatsappStatuses.id, id.data)),
        );
        if (!s || s.tipo === "texto") return vazio(404);
        const w = getWhatsApp();
        if (!w) return vazio(404);
        try {
          const m = await w.whatsapp.midia(s.instancia, s.waId);
          if (!/^(image|video|audio)\//.test(m.mimetype)) return vazio(415);
          return new Response(new Uint8Array(m.conteudo), {
            headers: {
              "Content-Type": m.mimetype,
              "Content-Length": String(m.conteudo.length),
              "Cache-Control": "private, max-age=3600",
              "X-Content-Type-Options": "nosniff",
              "Content-Security-Policy": "sandbox; default-src 'none'",
            },
          });
        } catch (error) {
          // A Evolution reiniciando (deploy): só vira erro do sistema se durar.
          if (foraDoArAgora(error)) return respostaPassageira("", "vazio");
          if (error instanceof WhatsAppError && error.status === 404) return vazio(404);
          // A causa vai para o erro do sistema e não sai para o navegador (server.ts). Sem cache: a falha passa.
          if (error instanceof WhatsAppError) return new Response(null, { status: 502, headers: { "Cache-Control": "no-store", [MARCA_CAUSA]: causaDoWhatsApp(error) } });
          throw error;
        }
      },
    },
  },
});
