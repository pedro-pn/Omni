import { useSyncExternalStore } from "react";

import { VOLTAS_DO_SOM } from "./figurinha-com-som.ts";
import { pausar as pausarOPlayer } from "./player-de-audio.ts";

/**
 * O som das figurinhas com som (18/12/2026), como no WhatsApp: chega mudo; tocar no alto-falante toca
 * o som três vezes e para; tocar de novo para. Um som por vez no Omni todo (o da figurinha pausa o
 * player dos áudios). O arquivo vem pelo servidor (`?som=1`), como a figurinha.
 */

type Estado = { url: string | null; tocando: boolean; erro: string | null };

let estado: Estado = { url: null, tocando: false, erro: null };
let audio: HTMLAudioElement | null = null;
let voltas = 0;
const ouvintes = new Set<() => void>();

function mudar(novo: Partial<Estado>) {
  estado = { ...estado, ...novo };
  for (const f of ouvintes) f();
}

export function pararSomDaFigurinha() {
  audio?.pause();
  if (estado.url) mudar({ url: null, tocando: false });
}

/** Toca o som desta figurinha (ou para, se é ele que está tocando). */
export function alternarSomDaFigurinha(url: string) {
  if (estado.url === url) return pararSomDaFigurinha();
  audio?.pause();
  pausarOPlayer();
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("ended", () => {
      voltas += 1;
      if (voltas < VOLTAS_DO_SOM && audio && estado.url) {
        audio.currentTime = 0;
        void audio.play().catch(() => pararSomDaFigurinha());
      } else pararSomDaFigurinha();
    });
    audio.addEventListener("error", () => {
      if (estado.url) mudar({ url: null, tocando: false, erro: estado.url });
    });
  }
  voltas = 0;
  audio.src = url;
  mudar({ url, tocando: true, erro: estado.erro === url ? null : estado.erro });
  void audio.play().catch((e: unknown) => {
    // Outro som começou antes deste carregar (AbortError): não é falha deste.
    if (e instanceof DOMException && e.name === "AbortError") return;
    if (estado.url === url) mudar({ url: null, tocando: false, erro: url });
  });
}

const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
};

/** "tocando", "erro" (o som não abriu: saiu do WhatsApp ou a rede caiu) ou "parado". */
export function useSomDaFigurinha(url: string): "tocando" | "erro" | "parado" {
  return useSyncExternalStore(
    assinar,
    () => (estado.url === url && estado.tocando ? "tocando" : estado.erro === url ? "erro" : "parado"),
    () => "parado",
  );
}
