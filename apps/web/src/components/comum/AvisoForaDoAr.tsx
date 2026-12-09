import { RefreshCw, WifiOff } from "lucide-react";

import { useEstadoDoServidor } from "../../lib/servidor-fora-do-ar.ts";

/**
 * Balão discreto enquanto o Omni não responde (09/12/2026; lib/servidor-fora-do-ar.ts): durante um
 * deploy, "O Omni está sendo atualizado", no lugar do erro vermelho no canto. Some sozinho quando o
 * Omni volta (aí o aviso de versão nova aparece). Não segura cliques: nada embaixo dele fica preso.
 * Mesmo lugar do aviso de versão nova: no celular no alto, na tela larga embaixo, depois do trilho.
 */
export function AvisoForaDoAr() {
  const estado = useEstadoDoServidor();
  if (estado === "no-ar") return null;
  const atualizando = estado === "atualizando";
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40 flex justify-center md:inset-x-auto md:top-auto md:bottom-4 md:left-20">
      <div
        role="status"
        className="flex max-w-80 items-center gap-2.5 rounded-xl border border-linha bg-superficie/95 px-3 py-2 text-ink shadow-lg backdrop-blur motion-safe:animate-[omni-entrar_160ms_ease-out]"
      >
        {atualizando ? (
          <RefreshCw size={16} aria-hidden className="shrink-0 text-floresta-texto motion-safe:animate-[spin_2s_linear_infinite]" />
        ) : (
          <WifiOff size={16} aria-hidden className="shrink-0 text-muted" />
        )}
        <span className="min-w-0 leading-tight">
          <span className="block text-sm font-medium">{atualizando ? "O Omni está sendo atualizado" : "Sem conexão com o Omni"}</span>
          <span className="block text-xs text-muted">{atualizando ? "Pode ficar instável por alguns instantes." : "Tentando de novo…"}</span>
        </span>
      </div>
    </div>
  );
}
