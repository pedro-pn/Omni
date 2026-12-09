import { useEffect, useRef, useState, type RefObject } from "react";

import { liberarQuandoSair } from "./player-de-audio.ts";

/**
 * Tempo total do áudio antes do play (02/12/2026), como no WhatsApp. A duração vem, nesta ordem:
 *   1. da própria mensagem (`detalhe.segundos`, o `audioMessage.seconds` do WhatsApp, pelo webhook e
 *      pelo histórico do aparelho);
 *   2. da Evolution, para os áudios de antes (audios-fns.ts: uma consulta por conversa, sem arquivo);
 *   3. do próprio arquivo, em último caso: quando o áudio aparece na tela, a página baixa o arquivo uma
 *      vez — o mesmo pedido que o play faria — e toca a partir da cópia local (`blob:`, liberado em
 *      `media-src`). O OGG/Opus só diz a duração com o arquivo todo e a rota da mídia não tem Range.
 *      Poucos de cada vez e com tempo limite: áudio antigo pode levar até um minuto na Evolution (o
 *      WhatsApp pede o arquivo de novo ao celular de quem mandou) e não pode travar os outros.
 * Nada disso marca o áudio como ouvido.
 */

export const MAX_SIMULTANEOS = 3;
export const TEMPO_LIMITE_MS = 30_000;

/** "0:07", "1:05", "1:02:03". */
export function formatarDuracao(segundos: number | null | undefined): string {
  const t = Math.max(0, Math.floor(Number.isFinite(segundos) ? (segundos as number) : 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Como no WhatsApp: parado no começo, o tempo total; tocando (ou pausado no meio), o tempo corrido. */
export function tempoNaTela(p: { tocando: boolean; atual: number; total: number | null }): string {
  return p.tocando || p.atual > 0 ? formatarDuracao(p.atual) : p.total ? formatarDuracao(p.total) : "0:00";
}

/** Duração que o elemento de áudio informa (o WebM sem cabeçalho diz Infinity; NaN antes de carregar). */
export const duracaoValida = (d: number) => (Number.isFinite(d) && d > 0 ? d : null);

/** Roda no máximo `max` tarefas ao mesmo tempo; as outras esperam na ordem em que chegaram. */
export function filaLimitada(max: number) {
  let rodando = 0;
  const espera: Array<() => void> = [];
  const proxima = () => {
    if (rodando >= max) return;
    const f = espera.shift();
    if (f) f();
  };
  return function rodar<T>(tarefa: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      espera.push(() => {
        rodando += 1;
        tarefa()
          .then(resolve, reject)
          .finally(() => {
            rodando -= 1;
            proxima();
          });
      });
      proxima();
    });
  };
}

const naFila = filaLimitada(MAX_SIMULTANEOS);

/** Só áudio vira cópia local; o resto (erro em texto, arquivo que sumiu) fica para o play mostrar. */
export const ehAudio = (tipo: string | null) => Boolean(tipo && /^audio\//.test(tipo));

/**
 * Endereço para o <audio>: a cópia local quando já baixada; antes disso (ou se não deu), o endereço de
 * sempre. `preload` acompanha: "metadata" na cópia local (o tempo total aparece), "none" no servidor.
 * `alvo`: o que aparece na tela (o <audio> sem controles não aparece); `ativo`: só sem duração conhecida;
 * `comecou`: o player do Omni já está com este áudio (tocando pelo servidor, a cópia não troca a fonte).
 */
export function useAudioAntecipado(
  src: string,
  refs: { alvo: RefObject<HTMLElement | null>; comecou: () => boolean },
  ativo: boolean,
): { src: string; preload: "metadata" | "none" } {
  const [local, setLocal] = useState<{ de: string; url: string } | null>(null);
  const { alvo } = refs;
  const comecouRef = useRef(refs.comecou);
  comecouRef.current = refs.comecou;
  useEffect(() => {
    const el = alvo.current;
    if (!ativo || !el || typeof IntersectionObserver === "undefined") return;
    let vivo = true;
    let url: string | null = null;
    const controle = new AbortController();
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        // Já tocando pelo servidor: o player terá o tempo total do mesmo jeito.
        const comecou = () => comecouRef.current();
        void naFila(async () => {
          if (!vivo || comecou()) return;
          const limite = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
          try {
            const r = await fetch(src, { credentials: "same-origin", signal: controle.signal });
            const blob = r.ok ? await r.blob() : null;
            // Trocar o endereço no meio cortaria o áudio de quem deu play antes de a cópia chegar.
            if (!vivo || !blob || !ehAudio(blob.type) || comecou()) return;
            url = URL.createObjectURL(blob);
            setLocal({ de: src, url });
          } finally {
            clearTimeout(limite);
          }
        }).catch(() => undefined);
      },
      { rootMargin: "300px 0px" },
    );
    observador.observe(el);
    return () => {
      vivo = false;
      observador.disconnect();
      controle.abort();
      // O player ainda toca a cópia (a pessoa saiu da conversa com o áudio tocando): sai depois.
      if (url && !liberarQuandoSair(url)) URL.revokeObjectURL(url);
    };
  }, [src, alvo, ativo]);
  return local?.de === src ? { src: local.url, preload: "metadata" } : { src, preload: "none" };
}
