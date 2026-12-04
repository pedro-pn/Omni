import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createFileRoute } from "@tanstack/react-router";
import { and, desc, eq, ne, sql } from "drizzle-orm";

import { tipoDaImagem } from "../../../../../lib/figurinhas-fns.ts";
import { getPool } from "../../../../../server/db.ts";
import { foraDoArAgora, respostaPassageira } from "../../../../../server/falhas-passageiras.ts";
import { personIdFromRequest } from "../../../../../server/session.ts";
import { getPonteDeAcoes } from "../../../../../server/whatsapp.ts";

/**
 * Uma figurinha favorita do celular da pessoa (app state, pela ponte de ações): só do número dela.
 * Nada fica guardado no Omni; o navegador guarda por um dia.
 */
const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=60" } });

export const Route = createFileRoute("/api/whatsapp/figurinha/celular/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return vazio(401);
        if (!/^[A-Za-z0-9+/=_-]{4,120}$/.test(params.id)) return vazio(400);
        const ponte = getPonteDeAcoes();
        if (!ponte) return vazio(404);
        const [n] = await withPerson(getPool(), personId, (db) =>
          db
            .select({ telefone: schema.whatsappNumbers.phone, status: schema.whatsappNumbers.status })
            .from(schema.whatsappNumbers)
            .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), ne(schema.whatsappNumbers.status, "removido")))
            .orderBy(desc(sql`${schema.whatsappNumbers.status} = 'conectado'`))
            .limit(1),
        );
        if (!n?.telefone || n.status !== "conectado") return vazio(404);
        try {
          const f = await ponte.figurinha(n.telefone, params.id);
          const tipo = tipoDaImagem(f.conteudo);
          if (!tipo) return vazio(415); // animada (Lottie): ainda não
          return new Response(new Uint8Array(f.conteudo), {
            headers: {
              "Content-Type": tipo,
              "Content-Length": String(f.conteudo.length),
              "Cache-Control": "private, max-age=86400",
              "X-Content-Type-Options": "nosniff",
              "Content-Security-Policy": "sandbox; default-src 'none'",
            },
          });
        } catch (error) {
          // 404: não está mais nas favoritas ou o WhatsApp já apagou o arquivo; 413: maior que uma
          // figurinha. Nenhum dos dois é falha do Omni (não vira erro do sistema).
          // A ponte (dentro da Evolution) reiniciando no deploy: só vira erro do sistema se durar.
          if (foraDoArAgora(error)) return respostaPassageira("", "vazio");
          if (error instanceof WhatsAppError) return vazio(error.status === 404 || error.status === 413 ? 404 : 502);
          throw error;
        }
      },
    },
  },
});
