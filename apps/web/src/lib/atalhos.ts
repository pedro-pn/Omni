/**
 * Atalhos de teclado do WhatsApp do Omni, os do WhatsApp Web (30/11/2026). Ctrl+Alt (no Mac,
 * Control+Option) com a tecla pela posição (`code`), para valer em qualquer layout. O AltGr do
 * teclado brasileiro chega como Ctrl+Alt (AltGr+Q digita "/", AltGr+E digita "°"): com ele, nada.
 */

export type AcaoDeAtalho =
  | "nova-conversa"
  | "novo-grupo"
  | "pesquisar"
  | "pesquisar-na-conversa"
  | "arquivar"
  | "nao-lida"
  | "fixar"
  | "silenciar"
  | "proxima"
  | "anterior"
  | "perfil"
  | "emojis"
  | "figurinhas"
  | "gifs"
  | "ajuda";

export const ATALHOS: Array<{ acao: AcaoDeAtalho; teclas: string; rotulo: string }> = [
  { acao: "nova-conversa", teclas: "Ctrl Alt N", rotulo: "Nova conversa" },
  { acao: "novo-grupo", teclas: "Ctrl Alt Shift N", rotulo: "Novo grupo" },
  { acao: "pesquisar", teclas: "Ctrl Alt /", rotulo: "Pesquisar na lista" },
  { acao: "pesquisar-na-conversa", teclas: "Ctrl Alt Shift F", rotulo: "Pesquisar na conversa" },
  { acao: "proxima", teclas: "Alt ↓", rotulo: "Próxima conversa" },
  { acao: "anterior", teclas: "Alt ↑", rotulo: "Conversa anterior" },
  { acao: "arquivar", teclas: "Ctrl Alt Shift E", rotulo: "Arquivar a conversa" },
  { acao: "nao-lida", teclas: "Ctrl Alt Shift U", rotulo: "Marcar como não lida" },
  { acao: "fixar", teclas: "Ctrl Alt Shift P", rotulo: "Fixar ou desafixar" },
  { acao: "silenciar", teclas: "Ctrl Alt Shift M", rotulo: "Silenciar" },
  { acao: "emojis", teclas: "Ctrl Alt E", rotulo: "Emojis" },
  { acao: "figurinhas", teclas: "Ctrl Alt S", rotulo: "Figurinhas" },
  { acao: "gifs", teclas: "Ctrl Alt G", rotulo: "GIFs" },
  { acao: "perfil", teclas: "Ctrl Alt P", rotulo: "Meu perfil no WhatsApp" },
  { acao: "ajuda", teclas: "Ctrl /", rotulo: "Atalhos do teclado" },
];

/** Na caixa de escrever, com ou sem texto selecionado (lib/formatar-texto.ts). No Mac, Command no lugar do Ctrl. */
export const ATALHOS_DE_FORMATACAO: Array<{ teclas: string; rotulo: string }> = [
  { teclas: "Ctrl B", rotulo: "Negrito" },
  { teclas: "Ctrl I", rotulo: "Itálico" },
  { teclas: "Ctrl Shift X", rotulo: "Riscado" },
  { teclas: "Ctrl E", rotulo: "Código" },
];

type Tecla = { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; altGraph?: boolean };

const BARRA = new Set(["Slash", "IntlRo", "NumpadDivide"]);

/** A ação do atalho (ou null). */
export function acaoDoAtalho(t: Tecla): AcaoDeAtalho | null {
  if (t.metaKey || t.altGraph) return null;
  // Alt + setas: próxima/anterior (sem Ctrl, sem Shift).
  if (t.altKey && !t.ctrlKey && !t.shiftKey) {
    if (t.key === "ArrowDown") return "proxima";
    if (t.key === "ArrowUp") return "anterior";
    return null;
  }
  if (t.ctrlKey && !t.altKey && !t.shiftKey && BARRA.has(t.code)) return "ajuda";
  if (!t.ctrlKey || !t.altKey) return null;
  // Ctrl+Alt+Tab também (como no WhatsApp Web, onde o sistema deixa).
  if (t.key === "Tab") return t.shiftKey ? "anterior" : "proxima";
  if (BARRA.has(t.code) && !t.shiftKey) return "pesquisar";
  const letra = /^Key([A-Z])$/.exec(t.code)?.[1];
  if (!letra) return null;
  const mapa: Record<string, AcaoDeAtalho> = t.shiftKey
    ? { N: "novo-grupo", F: "pesquisar-na-conversa", E: "arquivar", U: "nao-lida", P: "fixar", M: "silenciar" }
    : { N: "nova-conversa", E: "emojis", S: "figurinhas", G: "gifs", P: "perfil" };
  return mapa[letra] ?? null;
}

/** A próxima (ou anterior) da lista na ordem em que aparece; sem nenhuma aberta, a primeira. */
export function vizinhaNaLista(ordem: string[], atual: string | null, passo: 1 | -1): string | null {
  if (!ordem.length) return null;
  const i = atual ? ordem.indexOf(atual) : -1;
  if (i < 0) return ordem[0]!;
  return ordem[Math.min(ordem.length - 1, Math.max(0, i + passo))]!;
}
