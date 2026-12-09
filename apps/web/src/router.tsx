import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";

import { ErroDaPagina } from "./components/comum/ErroDaPagina.tsx";
import { tipoDoErro } from "./lib/erro-de-rota.ts";
import { suspeitarForaDoAr } from "./lib/servidor-fora-do-ar.ts";
import { routeTree } from "./routeTree.gen";

/** No servidor, o nonce da CSP desta requisição (apps/web/src/server/csp.ts); no navegador, nada. */
const nonce = () => (typeof window === "undefined" ? (globalThis as { __omniNonce?: () => string | undefined }).__omniNonce?.() : undefined);

/** Consulta ou ação que recebeu a página de manutenção (ou não chegou ao servidor): talvez um deploy. */
const conferirSeForaDoAr = (erro: unknown) => {
  if (tipoDoErro(erro) !== "outro") suspeitarForaDoAr();
};

export function getRouter() {
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: conferirSeForaDoAr }),
    mutationCache: new MutationCache({ onError: conferirSeForaDoAr }),
  });
  return createRouter({
    routeTree,
    ssr: { nonce: nonce() },
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    // Erro numa rota: a tela do Omni (manutenção durante o deploy), nunca o texto cru do erro.
    defaultErrorComponent: ErroDaPagina,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
