import type { MensagemWhatsApp } from "./conversas-fns.ts";

/**
 * O que passa de uma parte da tela do WhatsApp para outra sem estar montada ao mesmo tempo
 * (30/11/2026): a resposta em particular (citação de um grupo) que espera a conversa com a pessoa
 * abrir, a mensagem para onde ir depois de abrir a conversa (favoritas), a ordem da lista que está
 * na tela (atalhos de próxima/anterior) e os arquivos soltos sobre uma conversa da lista. Só na
 * memória da aba.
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

/**
 * Arquivos soltos sobre uma conversa da lista (04/12/2026): a conversa abre e a caixa de escrever
 * dela abre a prévia do envio com eles (legenda por arquivo, editar a foto). Vale só o último pedido
 * e só por um minuto: a conversa que não abriu nesse tempo não recebe os arquivos depois, de surpresa.
 */
export const VALIDADE_ANEXOS_MS = 60_000;
const EVENTO_ANEXOS = "omni:anexos-na-conversa";
let anexos: { chatId: string; arquivos: File[]; em: number } | null = null;

export function anexarDepoisDeAbrir(chatId: string, arquivos: File[], agora = Date.now()) {
  if (!arquivos.length) return;
  anexos = { chatId, arquivos, em: agora };
  // Quem já está na tela (a conversa aberta, a missão do grupo) fica sabendo na hora.
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO_ANEXOS, { detail: chatId }));
}

/** Há arquivos esperando esta conversa abrir (sem tirá-los da espera). */
export function anexosEsperando(chatId: string, agora = Date.now()): boolean {
  if (anexos && agora - anexos.em > VALIDADE_ANEXOS_MS) anexos = null;
  return anexos?.chatId === chatId;
}

/** Os arquivos que esperam esta conversa; saem da espera (só uma caixa de escrever os recebe). */
export function anexosPendentes(chatId: string, agora = Date.now()): File[] {
  if (!anexosEsperando(chatId, agora) || !anexos) return [];
  const { arquivos } = anexos;
  anexos = null;
  return arquivos;
}

export function ouvirAnexos(fazer: (chatId: string) => void): () => void {
  const f = (e: Event) => {
    const d = (e as CustomEvent<unknown>).detail;
    if (typeof d === "string") fazer(d);
  };
  window.addEventListener(EVENTO_ANEXOS, f);
  return () => window.removeEventListener(EVENTO_ANEXOS, f);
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

/**
 * Mensagem enviada desta aba numa conversa (11/12/2026): achou o contato pela busca da lista, abriu e
 * mandou a mensagem — a busca se limpa e a lista volta inteira, com a conversa no alto. Só esta aba:
 * o aviso `whatsapp-envio` do servidor chega a todas as abas da pessoa, e a busca de outra aba fica.
 */
const EVENTO_ENVIO = "omni:mensagem-enviada";

export function avisarEnvioNaConversa(chatId: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO_ENVIO, { detail: chatId }));
}

export function ouvirEnvioNaConversa(fazer: (chatId: string) => void): () => void {
  const f = (e: Event) => {
    const d = (e as CustomEvent<unknown>).detail;
    if (typeof d === "string") fazer(d);
  };
  window.addEventListener(EVENTO_ENVIO, f);
  return () => window.removeEventListener(EVENTO_ENVIO, f);
}
