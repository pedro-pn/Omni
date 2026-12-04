import { createFileRoute } from "@tanstack/react-router";

import { violacoesDoRelatorio } from "../../server/csp-relatorio.ts";
import { registrarErroDoWeb } from "../../server/erros.ts";

/**
 * Relatórios de violação da CSP (E12): o navegador manda o que bloqueou (ou bloquearia, em
 * CSP_MODO=relatorio). Vira erro do sistema agrupado pela diretiva e pela origem bloqueada, com a
 * origem do script que tentou; as de extensões do navegador ficam de fora (server/csp-relatorio.ts).
 * Público (o navegador não manda sessão de forma confiável), pequeno e sujeito ao limite geral de
 * requisições.
 */
export const Route = createFileRoute("/api/csp-relatorio")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const texto = await request.text();
        if (texto.length > 16_384) return new Response(null, { status: 413 });
        let corpo: unknown;
        try {
          corpo = JSON.parse(texto);
        } catch {
          return new Response(null, { status: 400 });
        }
        for (const v of violacoesDoRelatorio(corpo)) {
          const diretiva = v.diretiva.replace(/[^a-z-]/gi, "").slice(0, 40) || "?";
          const fonte = v.fonte ? ` (script de ${v.fonte})` : "";
          const erro = Object.assign(new Error(`CSP bloquearia ${v.bloqueado} em ${diretiva}${fonte}`), { name: "CSP", stack: undefined });
          await registrarErroDoWeb(erro, `csp ${diretiva} ${v.bloqueado}`.slice(0, 200));
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
