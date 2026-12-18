import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createFileRoute } from "@tanstack/react-router";

import { conferirSom, MAX_ORIGEM_DA_FIGURINHA } from "../../../../lib/figurinha-com-som.ts";
import { foraDoArAgora, respostaPassageira } from "../../../../server/falhas-passageiras.ts";
import { isSameOrigin } from "../../../../server/http.ts";
import { exigirModulo } from "../../../../server/modulos.ts";
import { personIdFromRequest } from "../../../../server/session.ts";
import { getPonteDeAcoes } from "../../../../server/whatsapp.ts";

/**
 * Prepara uma figurinha com som (18/12/2026) com o ffmpeg da imagem da Evolution, pela ponte: de um
 * vídeo (`?de=video`), a figurinha animada (WebP 512×512, até 8 s a partir de `inicio`) e o som dele;
 * de um áudio (`?de=audio`, um arquivo ou a gravação do navegador), o som em Ogg Opus, até 30 s. Nada
 * fica guardado: a tela mostra a prévia e guarda pelo `guardarFigurinha`. Corpo: o arquivo, até 16 MB.
 */

const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const MOTIVOS: Record<string, [number, string]> = {
  sem_som: [422, "Não encontramos som neste arquivo."],
  som_invalido: [422, "Não foi possível converter o som. Tente outro arquivo."],
  video_invalido: [422, "Não foi possível ler este vídeo. Tente outro."],
  conversao_falhou: [422, "Não foi possível converter este arquivo. Tente outro."],
  grande_demais: [413, "A figurinha ficou grande demais. Escolha um vídeo mais simples ou outro trecho."],
  ocupado: [429, "Outra figurinha está sendo preparada. Tente de novo em instantes."],
  indisponivel: [501, "Criar figurinha com som ainda não está disponível neste Omni."],
};

export const Route = createFileRoute("/api/whatsapp/figurinha/preparar")({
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
        const url = new URL(request.url);
        const de = url.searchParams.get("de");
        if (de !== "video" && de !== "audio") return json({ erro: "Escolha um vídeo ou um áudio." }, 400);
        const inicio = Math.max(0, Math.min(3600, Number(url.searchParams.get("inicio")) || 0));
        const grande = { erro: "Arquivo grande demais (até 16 MB)." };
        if (Number(request.headers.get("content-length") ?? 0) > MAX_ORIGEM_DA_FIGURINHA) return json(grande, 413);
        const bytes = Buffer.from(await request.arrayBuffer());
        if (!bytes.length) return json({ erro: "O arquivo está vazio." }, 400);
        if (bytes.length > MAX_ORIGEM_DA_FIGURINHA) return json(grande, 413);
        const ponte = getPonteDeAcoes();
        if (!ponte) return json({ erro: MOTIVOS.indisponivel![1] }, 501);
        try {
          const r = await ponte.prepararFigurinha(bytes, { video: de === "video", inicio });
          // Conferido de novo aqui: o que a tela guarda depois passa pela mesma regra.
          const som = r.som ? conferirSom(r.som, r.segundos) : null;
          if (som && "erro" in som) return json({ erro: som.erro }, 422);
          return json({ imagem: r.imagem?.toString("base64") ?? null, som: r.som?.toString("base64") ?? null, segundos: som?.segundos ?? null }, 200);
        } catch (error) {
          if (request.signal.aborted) return new Response(null, { status: 499 });
          // A Evolution reiniciando (deploy): só vira erro do sistema se durar.
          if (foraDoArAgora(error)) return respostaPassageira("Não foi possível preparar a figurinha agora. Tente de novo.", "json");
          // O que a ponte recusou (sem o ffmpeg na imagem: 501 "indisponivel"), com a frase para a tela.
          if (error instanceof WhatsAppError && error.status !== 504 && error.code && MOTIVOS[error.code]) {
            const [status, mensagem] = MOTIVOS[error.code]!;
            return json({ erro: mensagem }, status);
          }
          if (error instanceof WhatsAppError) return json({ erro: "Não foi possível preparar a figurinha agora. Tente de novo." }, 502);
          throw error;
        }
      },
    },
  },
});
