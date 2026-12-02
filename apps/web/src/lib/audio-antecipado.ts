import { useEffect, useState, type RefObject } from "react";

/**
 * Tempo total do áudio antes do play (02/12/2026), como no WhatsApp. O arquivo vem da Evolution
 * inteiro, sem Range, e o OGG/Opus das mensagens de voz só diz a duração com o arquivo todo: com
 * `preload="none"` o player mostrava 0:00 até tocar. Quando o áudio aparece na tela (ou chega perto),
 * a página baixa o arquivo uma vez — o mesmo pedido que o play faria — e toca a partir da cópia local
 * (`blob:`, liberado em `media-src`), e o player já mostra o tempo total. Poucos de cada vez, para uma
 * conversa cheia de áudios não pedir tudo à Evolution de uma vez. Não marca o áudio como ouvido.
 */

export const MAX_SIMULTANEOS = 3;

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
 */
export function useAudioAntecipado(src: string, alvo: RefObject<HTMLAudioElement | null>): { src: string; preload: "metadata" | "none" } {
  const [local, setLocal] = useState<{ de: string; url: string } | null>(null);
  useEffect(() => {
    const el = alvo.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let vivo = true;
    let url: string | null = null;
    const controle = new AbortController();
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        // Já tocando pelo servidor: o player terá o tempo total do mesmo jeito.
        const comecou = () => !el.paused || el.currentTime > 0;
        void naFila(async () => {
          if (!vivo || comecou()) return;
          const r = await fetch(src, { credentials: "same-origin", signal: controle.signal });
          const blob = r.ok ? await r.blob() : null;
          // Trocar o endereço no meio cortaria o áudio de quem deu play antes de a cópia chegar.
          if (!vivo || !blob || !ehAudio(blob.type) || comecou()) return;
          url = URL.createObjectURL(blob);
          setLocal({ de: src, url });
        }).catch(() => undefined);
      },
      { rootMargin: "300px 0px" },
    );
    observador.observe(el);
    return () => {
      vivo = false;
      observador.disconnect();
      controle.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, alvo]);
  return local?.de === src ? { src: local.url, preload: "metadata" } : { src, preload: "none" };
}
