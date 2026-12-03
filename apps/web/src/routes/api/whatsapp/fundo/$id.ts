import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../../server/db.ts";
import { personIdFromRequest } from "../../../../server/session.ts";

/** Uma imagem de fundo minha (0113): só a própria pessoa (RLS). Cada envio tem id novo: o navegador guarda. */
const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=60" } });

export const Route = createFileRoute("/api/whatsapp/fundo/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return vazio(401);
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return vazio(400);
        const [f] = await withPerson(getPool(), personId, (db) =>
          db.select({ imagem: schema.whatsappFundoImagens.imagem, tipo: schema.whatsappFundoImagens.mimetype }).from(schema.whatsappFundoImagens).where(eq(schema.whatsappFundoImagens.id, id.data)),
        );
        if (!f) return vazio(404);
        return new Response(new Uint8Array(f.imagem), {
          headers: {
            "Content-Type": f.tipo,
            "Content-Length": String(f.imagem.length),
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      },
    },
  },
});
