import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { getEnviosGrandes } from "../../../server/arquivos-grandes.ts";
import { json, respostaDeErro } from "../../../server/arquivos-grandes-http.ts";
import { isSameOrigin } from "../../../server/http.ts";
import { personIdFromRequest } from "../../../server/session.ts";
import { TIPOS_ARQUIVO } from "../../../server/whatsapp-envio.ts";

/**
 * Começar o envio de um arquivo grande (acima de 16 MB, até 500 MB; 02/12/2026): confere a conversa
 * e o tipo antes de subir e devolve o id do envio e o tamanho de cada parte. As partes vão por
 * PUT /api/whatsapp/arquivo-grande/<id>?inicio=N e o envio sai com POST no mesmo endereço.
 */
const nomeSeguro = (nome: string) => nome.replace(/[\x00-\x1f\x7f/\\]/g, "_").trim().slice(0, 200) || "arquivo";
const Pedido = z.object({
  chatId: z.uuid(),
  nome: z.string().max(500),
  mimetype: z.string().max(200),
  tamanho: z.number().int().positive(),
  legenda: z.string().max(1024).default(""),
});

export const Route = createFileRoute("/api/whatsapp/arquivo-grande")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return json({ erro: "Sessão expirada. Entre de novo." }, 401);
        if (!isSameOrigin(request)) return json({ erro: "Origem inválida." }, 403);
        if (Number(request.headers.get("content-length") ?? 0) > 8192) return json({ erro: "Envio inválido." }, 400);
        const p = Pedido.safeParse(await request.json().catch(() => null));
        if (!p.success) return json({ erro: "Envio inválido." }, 400);
        // Sem os parâmetros do tipo, como no envio de sempre.
        const mimetype = (p.data.mimetype || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
        if (!TIPOS_ARQUIVO.test(mimetype)) return json({ erro: "Arquivo não aceito: use foto, PDF, documento do Office, áudio ou vídeo de até 500 MB." }, 400);
        try {
          const envios = await getEnviosGrandes();
          return json(await envios.iniciar(personId, { chatId: p.data.chatId, nome: nomeSeguro(p.data.nome), mimetype, tamanho: p.data.tamanho, legenda: p.data.legenda.trim() }), 200);
        } catch (error) {
          return respostaDeErro(error);
        }
      },
    },
  },
});
