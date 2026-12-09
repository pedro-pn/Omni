import { useSyncExternalStore } from "react";

import type { MensagemWhatsApp } from "./conversas-fns.ts";

/**
 * Player de áudio do Omni (09/12/2026): um só para o app inteiro, fora das conversas, para o áudio
 * continuar tocando enquanto a pessoa navega (o balão flutuante, `PlayerFlutuante.tsx`, mostra o que
 * toca, com pausar, velocidade, tempo e fechar). Como no WhatsApp: um áudio por vez e, terminado um,
 * o seguinte da conversa (logo depois, sem outra mensagem no meio) toca sozinho.
 *
 * O elemento <audio> não fica na página: removido dela, o navegador pausaria (o balão da mensagem
 * desmonta ao trocar de conversa). As mensagens só leem o estado e mandam tocar.
 */

export const VELOCIDADES = [1, 1.5, 2] as const;
export type Velocidade = (typeof VELOCIDADES)[number];

export type Faixa = {
  /** Id da mensagem. */
  id: string;
  src: string;
  chatId: string;
  /** Id da mensagem no WhatsApp: o balão leva até ela. */
  waId: string | null;
  /** Quem mandou ("Você", o nome do contato). */
  titulo: string;
  /** A conversa e a hora. */
  subtitulo: string;
  /** Duração já conhecida (da mensagem ou da Evolution), antes de o arquivo carregar. */
  duracao: number | null;
  /** O áudio logo depois deste na conversa, lido na hora em que este termina. */
  seguinte?: () => Faixa | null;
  /** Começou a tocar (marca o áudio recebido como ouvido). */
  aoTocar?: () => void;
};

export type EstadoDoPlayer = {
  faixa: Faixa | null;
  tocando: boolean;
  carregando: boolean;
  atual: number;
  total: number | null;
  velocidade: Velocidade;
  erro: boolean;
};

/** Áudio que dá para tocar: nem apagado, nem saindo, nem de ensaio, nem de visualização única. */
export function audioTocavel(m: MensagemWhatsApp): boolean {
  return m.tipo === "audio" && !m.apagada && !m.ensaio && !m.pendente && !m.chamada && !m.detalhe?.visualizacaoUnica;
}

/** Áudios em sequência: a mensagem logo depois desta, se for áudio (de qualquer pessoa, como no WhatsApp). */
export function proximoAudio(mensagens: readonly MensagemWhatsApp[], id: string): MensagemWhatsApp | null {
  const i = mensagens.findIndex((m) => m.id === id);
  const prox = i >= 0 ? mensagens[i + 1] : undefined;
  return prox && audioTocavel(prox) ? prox : null;
}

/** 1× → 1,5× → 2× → 1×. */
export const velocidadeSeguinte = (v: Velocidade): Velocidade => VELOCIDADES[(VELOCIDADES.indexOf(v) + 1) % VELOCIDADES.length]!;

export const rotuloDaVelocidade = (v: number) => `${String(v).replace(".", ",")}×`;

/** Lugar do balão flutuante (canto de cima à esquerda), sempre dentro da tela com uma margem. */
export type Posicao = { x: number; y: number };
const MARGEM = 8;
export function dentroDaTela(p: Posicao, caixa: { largura: number; altura: number }, tela: { largura: number; altura: number }): Posicao {
  return {
    x: Math.round(Math.min(Math.max(MARGEM, p.x), Math.max(MARGEM, tela.largura - caixa.largura - MARGEM))),
    y: Math.round(Math.min(Math.max(MARGEM, p.y), Math.max(MARGEM, tela.altura - caixa.altura - MARGEM))),
  };
}

const CHAVE_VELOCIDADE = "omni-audio-velocidade";

function velocidadeGuardada(): Velocidade {
  try {
    const v = Number(localStorage.getItem(CHAVE_VELOCIDADE));
    return (VELOCIDADES as readonly number[]).includes(v) ? (v as Velocidade) : 1;
  } catch {
    return 1;
  }
}

const INICIAL: EstadoDoPlayer = { faixa: null, tocando: false, carregando: false, atual: 0, total: null, velocidade: 1, erro: false };
let estado: EstadoDoPlayer = INICIAL;
const ouvintes = new Set<() => void>();
let elemento: HTMLAudioElement | null = null;
// Cópias locais (blob:) que a mensagem já não usa e o player ainda toca: saem quando ele troca de áudio.
const blobsParaLiberar = new Set<string>();

function mudar(parcial: Partial<EstadoDoPlayer>) {
  estado = { ...estado, ...parcial };
  for (const f of ouvintes) f();
}

const duracaoValida = (d: number) => (Number.isFinite(d) && d > 0 ? d : null);

function liberarBlobs() {
  for (const url of blobsParaLiberar) if (url !== elemento?.src) (URL.revokeObjectURL(url), blobsParaLiberar.delete(url));
}

function audio(): HTMLAudioElement {
  if (elemento) return elemento;
  const el = new Audio();
  el.preload = "auto";
  el.addEventListener("play", () => {
    el.playbackRate = estado.velocidade;
    mudar({ tocando: true, erro: false });
  });
  el.addEventListener("playing", () => mudar({ carregando: false }));
  el.addEventListener("waiting", () => mudar({ carregando: true }));
  el.addEventListener("pause", () => mudar({ tocando: false, carregando: false }));
  el.addEventListener("timeupdate", () => mudar({ atual: el.currentTime }));
  const lerDuracao = () => {
    const d = duracaoValida(el.duration);
    if (d) mudar({ total: d });
  };
  el.addEventListener("loadedmetadata", lerDuracao);
  el.addEventListener("durationchange", lerDuracao);
  el.addEventListener("ended", () => {
    // Áudios em sequência: o seguinte da conversa toca sozinho; sem ele, o balão fecha.
    const prox = estado.faixa?.seguinte?.() ?? null;
    if (prox) tocar(prox);
    else fechar();
  });
  el.addEventListener("error", () => {
    // Sem fonte (fechado), não é erro.
    if (!el.error || !estado.faixa) return;
    mudar({ erro: true, tocando: false, carregando: false });
  });
  elemento = el;
  ligarControlesDoSistema();
  return el;
}

/** Tocar a faixa: a mesma continua de onde parou (ou tenta de novo depois de erro); outra começa do início. */
export function tocar(faixa: Faixa) {
  const el = audio();
  if (estado.faixa?.id === faixa.id) {
    // A mensagem pode ter ganhado a cópia local ou a duração depois: o resto da faixa fica.
    if (estado.erro) {
      el.load();
      mudar({ erro: false });
    }
    mudar({ carregando: true });
    void el.play().catch(() => mudar({ carregando: false }));
    return;
  }
  el.pause();
  // A troca de fonte volta a velocidade para a padrão do elemento: as duas ficam na escolhida.
  el.defaultPlaybackRate = estado.velocidade;
  el.src = faixa.src;
  el.playbackRate = estado.velocidade;
  mudar({ faixa, atual: 0, total: faixa.duracao, tocando: false, carregando: true, erro: false });
  liberarBlobs();
  atualizarControlesDoSistema();
  faixa.aoTocar?.();
  void el.play().catch(() => mudar({ carregando: false }));
}

export function pausar() {
  elemento?.pause();
}

/** O botão de tocar/pausar da mensagem ou do balão. */
export function alternar(faixa: Faixa) {
  if (estado.faixa?.id === faixa.id && estado.tocando) return pausar();
  tocar(faixa);
}

export function posicionar(segundos: number) {
  if (!elemento || !estado.faixa) return;
  elemento.currentTime = Math.max(0, segundos);
  mudar({ atual: elemento.currentTime });
}

/** A velocidade vale para os próximos áudios também, e fica guardada neste aparelho. */
export function trocarVelocidade() {
  const v = velocidadeSeguinte(estado.velocidade);
  if (elemento) {
    elemento.defaultPlaybackRate = v;
    elemento.playbackRate = v;
  }
  try {
    localStorage.setItem(CHAVE_VELOCIDADE, String(v));
  } catch {
    // sem armazenamento: vale só nesta aba
  }
  mudar({ velocidade: v });
}

/** Pula para o áudio seguinte da conversa (se houver). */
export function pularParaSeguinte() {
  const prox = estado.faixa?.seguinte?.() ?? null;
  if (prox) tocar(prox);
}

/** Fechar o balão: para o áudio e esquece a faixa. */
export function fechar() {
  if (elemento) {
    elemento.pause();
    elemento.removeAttribute("src");
    elemento.load();
  }
  mudar({ faixa: null, tocando: false, carregando: false, atual: 0, total: null, erro: false });
  liberarBlobs();
  atualizarControlesDoSistema();
}

/** A mensagem desmontou com a cópia local (blob:) que o player ainda toca: libera quando ele trocar. */
export function liberarQuandoSair(url: string): boolean {
  if (elemento?.src !== url) return false;
  blobsParaLiberar.add(url);
  return true;
}

export const faixaAtual = () => estado.faixa;

function ouvir(f: () => void) {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
}

let velocidadeLida = false;
function lerEstado() {
  // A velocidade guardada só é lida no navegador (o servidor renderiza com 1×).
  if (!velocidadeLida && typeof window !== "undefined") {
    velocidadeLida = true;
    const v = velocidadeGuardada();
    if (v !== estado.velocidade) estado = { ...estado, velocidade: v };
  }
  return estado;
}

/** O estado inteiro (o balão flutuante). */
export function usePlayer(): EstadoDoPlayer {
  return useSyncExternalStore(ouvir, lerEstado, () => INICIAL);
}

/** O estado só quando a faixa é esta mensagem (as outras mensagens não redesenham a cada segundo). */
export function useEstadoDaFaixa(id: string): EstadoDoPlayer | null {
  return useSyncExternalStore(
    ouvir,
    () => (lerEstado().faixa?.id === id ? estado : null),
    () => null,
  );
}

export function useVelocidade(): Velocidade {
  return useSyncExternalStore(ouvir, () => lerEstado().velocidade, () => 1);
}

/** Controles do sistema (fone com botão, tela bloqueada, teclas de mídia): Media Session. */
function ligarControlesDoSistema() {
  const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
  if (!ms) return;
  const acoes: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ["play", () => estado.faixa && tocar(estado.faixa)],
    ["pause", () => pausar()],
    ["stop", () => fechar()],
    ["nexttrack", () => pularParaSeguinte()],
    ["seekto", (d) => typeof d.seekTime === "number" && posicionar(d.seekTime)],
  ];
  for (const [acao, f] of acoes) {
    try {
      ms.setActionHandler(acao, f);
    } catch {
      // ação que este navegador não conhece
    }
  }
}

function atualizarControlesDoSistema() {
  const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
  if (!ms || typeof MediaMetadata === "undefined") return;
  const f = estado.faixa;
  ms.metadata = f ? new MediaMetadata({ title: `Áudio de ${f.titulo}`, artist: f.subtitulo, album: "Omni" }) : null;
}
