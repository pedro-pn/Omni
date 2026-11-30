import { useSyncExternalStore } from "react";

/**
 * Rascunho por conversa, como no WhatsApp Web (30/11/2026): o texto não enviado fica na conversa ao
 * trocar de conversa ou recarregar, e a lista mostra "Rascunho:". Só neste aparelho (localStorage),
 * apagado ao sair do Omni junto com o histórico do aparelho; sem armazenamento, fica só na memória.
 */

const PREFIXO = "omni:rascunho:";
const MAX = 4096;
const memoria = new Map<string, string>();
const ouvintes = new Set<() => void>();

function ler(chatId: string): string {
  if (memoria.has(chatId)) return memoria.get(chatId)!;
  let v = "";
  try {
    v = localStorage.getItem(PREFIXO + chatId) ?? "";
  } catch {
    // Sem armazenamento: só a memória.
  }
  memoria.set(chatId, v);
  return v;
}

export function lerRascunho(chatId: string): string {
  return typeof window === "undefined" ? "" : ler(chatId);
}

export function guardarRascunho(chatId: string, texto: string) {
  const v = texto.trim() ? texto.slice(0, MAX) : "";
  if (ler(chatId) === v) return;
  memoria.set(chatId, v);
  try {
    if (v) localStorage.setItem(PREFIXO + chatId, v);
    else localStorage.removeItem(PREFIXO + chatId);
  } catch {
    // Sem armazenamento: só a memória.
  }
  for (const f of ouvintes) f();
}

/** Ao sair do Omni: nenhum rascunho fica no aparelho. */
export function apagarRascunhos() {
  memoria.clear();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIXO)) localStorage.removeItem(k);
  } catch {
    // Sem armazenamento: nada guardado.
  }
  for (const f of ouvintes) f();
}

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

/** O rascunho da conversa (para a lista). */
export function useRascunho(chatId: string): string {
  return useSyncExternalStore(assinar, () => ler(chatId), () => "");
}
