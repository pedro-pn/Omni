import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { SERVIDOR_VOLTOU, useEstadoDoServidor } from "../../lib/servidor-fora-do-ar.ts";
import { haVersaoNova, SEM_VERSAO } from "../../lib/versao.ts";

const MINHA = typeof __OMNI_VERSAO__ === "string" ? __OMNI_VERSAO__ : SEM_VERSAO;
const INTERVALO_MS = 2 * 60_000;

/**
 * "Nova versão do Omni disponível" (01/12/2026), como no Foco e no filtroAPP: depois de um deploy, a
 * tela que já estava aberta avisa e oferece Atualizar. Confere a versão do servidor (/api/saude) a cada
 * 2 minutos, ao voltar para a aba, quando o Omni volta depois do balão "O Omni está sendo atualizado"
 * (AvisoForaDoAr) e quando um pedaço do JS antigo não existe mais (vite:preloadError).
 */
export function AvisoNovaVersao() {
  const [disponivel, setDisponivel] = useState(false);
  const [depois, setDepois] = useState(false);
  // Enquanto o Omni não responde, o balão de atualização fica no mesmo lugar: este espera.
  const foraDoAr = useEstadoDoServidor() !== "no-ar";
  useEffect(() => {
    if (MINHA === SEM_VERSAO) return;
    let vivo = true;
    const conferir = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/saude", { cache: "no-store", credentials: "omit" });
        const corpo = (await r.json().catch(() => null)) as { versao?: unknown } | null;
        if (vivo && haVersaoNova(MINHA, corpo?.versao)) setDisponivel(true);
      } catch {
        // Sem rede ou servidor reiniciando: tenta de novo na próxima.
      }
    };
    const aoVoltar = () => void conferir();
    // O JS de uma tela ainda não aberta sumiu com o deploy: é versão nova, com certeza.
    const pedacoSumiu = () => setDisponivel(true);
    const t = window.setInterval(() => void conferir(), INTERVALO_MS);
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    window.addEventListener(SERVIDOR_VOLTOU, aoVoltar);
    window.addEventListener("vite:preloadError", pedacoSumiu);
    return () => {
      vivo = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
      window.removeEventListener(SERVIDOR_VOLTOU, aoVoltar);
      window.removeEventListener("vite:preloadError", pedacoSumiu);
    };
  }, []);
  if (!disponivel || foraDoAr) return null;
  // No celular fica no alto (embaixo estão a barra de navegação e a caixa de escrever); na tela larga,
  // no canto de baixo à esquerda, logo depois do trilho (a caixa de escrever fica à direita).
  const lugar = "fixed z-40 left-3 right-3 top-[max(0.75rem,env(safe-area-inset-top))] md:right-auto md:left-20 md:top-auto md:bottom-4";
  if (depois)
    return (
      <aside aria-label="Atualização do Omni" className={`${lugar} flex justify-end md:block`}>
        <button
          type="button"
          onClick={() => setDepois(false)}
          className="flex items-center gap-1.5 rounded-full border border-linha bg-superficie px-3 py-1.5 text-sm font-medium text-ink shadow-lg hover:bg-superficie-2"
        >
          <RefreshCw size={14} aria-hidden className="text-floresta-texto" /> Nova versão
        </button>
      </aside>
    );
  return (
    <aside aria-label="Atualização do Omni" className={`${lugar} rounded-lg border border-linha bg-superficie p-4 shadow-xl md:w-80`}>
      <div role="status" className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-floresta-clara text-floresta-texto">
          <RefreshCw size={18} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">Nova versão do Omni disponível</span>
          <span className="mt-0.5 block text-sm text-muted">Salve o que estiver escrevendo antes de atualizar.</span>
        </span>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={() => setDepois(true)} className="rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:bg-superficie-2 hover:text-ink">
          Mais tarde
        </button>
        <button type="button" onClick={() => window.location.reload()} className="rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura">
          Atualizar
        </button>
      </div>
    </aside>
  );
}
