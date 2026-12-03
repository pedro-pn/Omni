import { schema, withPerson } from "@omni/db";
import { createFileRoute } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { tipoDaImagem } from "../../../lib/figurinhas-fns.ts";
import { getPool } from "../../../server/db.ts";
import { isSameOrigin } from "../../../server/http.ts";
import { exigirModulo } from "../../../server/modulos.ts";
import { personIdFromRequest } from "../../../server/session.ts";

/**
 * Imagem própria como fundo de uma conversa (0113). A tela já reduz a foto (até 2048 px, JPEG);
 * aqui confere a sessão, que a pessoa vê a conversa e que é mesmo uma imagem (pela assinatura),
 * guarda no banco (só ela vê) e põe como fundo desta conversa. "Aplicar em todos os chats" leva
 * para as outras. O fundo anterior que usava outra imagem a apaga (gatilho da 0113).
 */

const MAX = 3 * 1024 * 1024;
const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/whatsapp/fundo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return json({ erro: "Sessão expirada. Entre de novo." }, 401);
        if (!isSameOrigin(request)) return json({ erro: "Origem inválida." }, 403);
        try {
          await exigirModulo(personId, "whatsapp");
        } catch {
          return json({ erro: "O WhatsApp não está liberado para você." }, 403);
        }
        const chat = z.uuid().safeParse(new URL(request.url).searchParams.get("conversa"));
        if (!chat.success) return json({ erro: "Conversa inválida." }, 400);
        if (Number(request.headers.get("content-length") ?? 0) > MAX) return json({ erro: "Imagem grande demais (até 3 MB)." }, 413);
        const bytes = Buffer.from(await request.arrayBuffer());
        if (!bytes.length || bytes.length > MAX) return json({ erro: "Imagem grande demais (até 3 MB)." }, 413);
        const tipo = tipoDaImagem(bytes);
        if (!tipo) return json({ erro: "Envie uma imagem JPEG, PNG ou WebP." }, 415);
        const f = schema.whatsappFundos;
        const fundo = await withPerson(getPool(), personId, async (db) => {
          // Só numa conversa que a pessoa vê (RLS).
          const [c] = await db.select({ id: schema.whatsappChats.id }).from(schema.whatsappChats).where(eq(schema.whatsappChats.id, chat.data));
          if (!c) return null;
          const [img] = await db.insert(schema.whatsappFundoImagens).values({ personId, imagem: bytes, mimetype: tipo }).returning({ id: schema.whatsappFundoImagens.id });
          const valor = `imagem|${img!.id}`;
          await db.delete(f).where(and(eq(f.personId, personId), eq(f.chatId, chat.data)));
          await db.insert(f).values({ personId, chatId: chat.data, fundo: valor, imagemId: img!.id });
          return valor;
        });
        if (!fundo) return json({ erro: "Conversa não encontrada." }, 404);
        return json({ fundo }, 200);
      },
    },
  },
});
