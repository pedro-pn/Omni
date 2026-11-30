import type { MensagemWhatsApp } from "./conversas-fns.ts";

/**
 * O que passa de uma parte da tela do WhatsApp para outra sem estar montada ao mesmo tempo
 * (30/11/2026): a resposta em particular (citação de um grupo) que espera a conversa com a pessoa
 * abrir, a mensagem para onde ir depois de abrir a conversa (favoritas) e a ordem da lista que está
 * na tela (atalhos de próxima/anterior). Só na memória da aba.
 */

const respostas = new Map<string, MensagemWhatsApp>();
const irPara = new Map<string, string>();

/** A conversa com a pessoa abre já respondendo a esta mensagem do grupo. */
export function responderDepoisDeAbrir(chatId: string, m: MensagemWhatsApp) {
  respostas.set(chatId, m);
}

export function respostaPendente(chatId: string): MensagemWhatsApp | null {
  const m = respostas.get(chatId) ?? null;
  respostas.delete(chatId);
  return m;
}

/** Ao abrir a conversa, leva até a mensagem (quando ela carregar). */
export function irDepoisDeAbrir(chatId: string, waId: string) {
  irPara.set(chatId, waId);
}

export function irParaPendente(chatId: string): string | null {
  return irPara.get(chatId) ?? null;
}

export function irParaFeito(chatId: string) {
  irPara.delete(chatId);
}

/** As conversas na ordem em que a lista mostra agora (filtros e pastas valendo). */
export const ordemDaLista: { ids: string[] } = { ids: [] };

/** Atalho de teclado para quem está na tela (lista, conversa, caixa de escrever). */
export function avisarAtalho(acao: string) {
  window.dispatchEvent(new CustomEvent("omni:atalho", { detail: acao }));
}

export function ouvirAtalho(fazer: (acao: string) => void): () => void {
  const f = (e: Event) => {
    const d = (e as CustomEvent<unknown>).detail;
    if (typeof d === "string") fazer(d);
  };
  window.addEventListener("omni:atalho", f);
  return () => window.removeEventListener("omni:atalho", f);
}
