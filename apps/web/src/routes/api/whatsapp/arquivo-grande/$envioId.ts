import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { getEnviosGrandes } from "../../../../server/arquivos-grandes.ts";
import { json, respostaDeErro } from "../../../../server/arquivos-grandes-http.ts";
import { isSameOrigin } from "../../../../server/http.ts";
import { personIdFromRequest } from "../../../../server/session.ts";

/**
 * Um envio de arquivo grande em andamento (só quem começou): PUT ?inicio=N com uma parte (o corpo é
 * o pedaço do arquivo), POST para mandar quando tudo chegou (`{ enviando: true }` = ainda saindo: chame
 * de novo, não manda outra vez), DELETE para desistir.
 */
async function preparar(request: Request, envioId: string) {
  const personId = await personIdFromRequest(request);
  if (!personId) return { erro: json({ erro: "Sessão expirada. Entre de novo." }, 401) };
  if (!isSameOrigin(request)) return { erro: json({ erro: "Origem inválida." }, 403) };
  const id = z.uuid().safeParse(envioId);
  if (!id.success) return { erro: json({ erro: "Envio não encontrado." }, 404) };
  return { personId, id: id.data };
}

export const Route = createFileRoute("/api/whatsapp/arquivo-grande/$envioId")({
  server: {
    handlers: {
      PUT: async ({ request, params }) => {
        const p = await preparar(request, params.envioId);
        if ("erro" in p) return p.erro;
        const inicio = Number(new URL(request.url).searchParams.get("inicio"));
        const tamanho = Number(request.headers.get("content-length"));
        if (!Number.isInteger(inicio) || inicio < 0) return json({ erro: "Parte inválida." }, 400);
        try {
          return json(await (await getEnviosGrandes()).receberParte(p.personId, p.id, inicio, tamanho, request.body), 200);
        } catch (error) {
          return respostaDeErro(error);
        }
      },
      POST: async ({ request, params }) => {
        const p = await preparar(request, params.envioId);
        if ("erro" in p) return p.erro;
        try {
          return json(await (await getEnviosGrandes()).concluir(p.personId, p.id), 200);
        } catch (error) {
          return respostaDeErro(error);
        }
      },
      DELETE: async ({ request, params }) => {
        const p = await preparar(request, params.envioId);
        if ("erro" in p) return p.erro;
        await (await getEnviosGrandes()).cancelar(p.personId, p.id);
        return json({ ok: true }, 200);
      },
    },
  },
});
