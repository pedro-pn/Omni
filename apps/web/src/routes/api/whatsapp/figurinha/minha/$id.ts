import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../../server/db.ts";
import { personIdFromRequest } from "../../../../../server/session.ts";

/**
 * Uma das minhas figurinhas (0095): só a própria pessoa (RLS). O navegador guarda por um dia.
 * `?som=1`: o som da figurinha com som (0125; 404 na figurinha sem som).
 */
const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=60" } });

export const Route = createFileRoute("/api/whatsapp/figurinha/minha/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return vazio(401);
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return vazio(400);
        const som = new URL(request.url).searchParams.get("som") === "1";
        const t = schema.whatsappFigurinhas;
        const [f] = await withPerson(getPool(), personId, (db) =>
          db
            .select(som ? { bytes: t.som, tipo: t.somMimetype } : { bytes: t.imagem, tipo: t.mimetype })
            .from(t)
            .where(eq(t.id, id.data)),
        );
        if (!f?.bytes || !f.tipo) return vazio(404);
        return new Response(new Uint8Array(f.bytes), {
          headers: {
            "Content-Type": f.tipo,
            "Content-Length": String(f.bytes.length),
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      },
    },
  },
});
