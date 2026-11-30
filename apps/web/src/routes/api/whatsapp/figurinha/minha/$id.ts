import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../../server/db.ts";
import { personIdFromRequest } from "../../../../../server/session.ts";

/** Uma das minhas figurinhas (0095): só a própria pessoa (RLS). O navegador guarda por um dia. */
const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=60" } });

export const Route = createFileRoute("/api/whatsapp/figurinha/minha/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return vazio(401);
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return vazio(400);
        const [f] = await withPerson(getPool(), personId, (db) =>
          db.select({ imagem: schema.whatsappFigurinhas.imagem, tipo: schema.whatsappFigurinhas.mimetype }).from(schema.whatsappFigurinhas).where(eq(schema.whatsappFigurinhas.id, id.data)),
        );
        if (!f) return vazio(404);
        return new Response(new Uint8Array(f.imagem), {
          headers: {
            "Content-Type": f.tipo,
            "Content-Length": String(f.imagem.length),
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      },
    },
  },
});
