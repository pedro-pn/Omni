import { describe, expect, it } from "vitest";

import { aplicarFormato, formatoDoAtalho, type Formato } from "./formatar-texto.ts";

/** A seleção vai entre ‹ e › no texto, na entrada e na saída. */
function com(escrito: string, formato: Formato): string {
  const inicio = escrito.indexOf("‹");
  const fim = escrito.indexOf("›") - 1;
  const r = aplicarFormato(escrito.replace(/[‹›]/g, ""), inicio, fim, formato);
  const t = escrito.replace(/[‹›]/g, "");
  const novo = t.slice(0, r.inicio) + r.novo + t.slice(r.fim);
  return `${novo.slice(0, r.selInicio)}‹${novo.slice(r.selInicio, r.selFim)}›${novo.slice(r.selFim)}`;
}

describe("formatar o texto selecionado", () => {
  it("põe e tira, com a marca colada no texto", () => {
    expect(com("a ‹b c › d", "negrito")).toBe("a *‹b c›*  d");
    expect(com("a *‹b c›* d", "negrito")).toBe("a ‹b c› d");
    expect(com("a ‹*b c*› d", "negrito")).toBe("a ‹b c› d");
    expect(com("‹oi›", "codigo")).toBe("`‹oi›`");
    expect(com("ab‹›", "negrito")).toBe("ab*‹›*");
  });
  it("soma as marcas, sem confundir itálico com sublinhado", () => {
    expect(com("*‹oi›*", "italico")).toBe("*_‹oi›_*");
    expect(com("__‹oi›__", "italico")).toBe("___‹oi›___");
    expect(com("___‹oi›___", "italico")).toBe("__‹oi›__");
    expect(com("__‹oi›__", "sublinhado")).toBe("‹oi›");
  });
  it("várias linhas: cada uma com a sua marca, depois do marcador da lista", () => {
    expect(com("‹um\n\n- dois›", "negrito")).toBe("‹*um*\n\n- *dois*›");
    expect(com("‹*um*\n\n- *dois*›", "negrito")).toBe("‹um\n\n- dois›");
    expect(com("x ‹a\nb›", "codigo")).toBe("x \n```\n‹a\nb›\n```");
    expect(com("‹```\na\nb\n```›", "codigo")).toBe("‹a\nb›");
  });
  it("listas e citação nas linhas inteiras", () => {
    expect(com("u‹m\nd›ois", "lista")).toBe("‹- um\n- dois›");
    expect(com("‹- um\n- dois›", "numerada")).toBe("‹1. um\n2. dois›");
    expect(com("‹1. um\n2. dois›", "numerada")).toBe("‹um\ndois›");
    expect(com("a\nb‹›c", "citacao")).toBe("a\n> b‹›c");
  });
});

describe("atalhos", () => {
  const t = (key: string, x: Partial<Parameters<typeof formatoDoAtalho>[0]> = {}) => ({ key, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, ...x });
  it("Ctrl no Windows, Command no Mac; AltGr não conta", () => {
    expect(formatoDoAtalho(t("b"), false, false)).toBe("negrito");
    expect(formatoDoAtalho(t("X", { shiftKey: true }), false, false)).toBe("riscado");
    expect(formatoDoAtalho(t("x"), false, false)).toBeNull();
    expect(formatoDoAtalho(t("u"), false, false)).toBeNull();
    expect(formatoDoAtalho(t("u"), true, false)).toBe("sublinhado");
    expect(formatoDoAtalho(t("e", { altKey: true }), false, false)).toBeNull();
    expect(formatoDoAtalho(t("b"), false, true)).toBeNull();
    expect(formatoDoAtalho(t("b", { ctrlKey: false, metaKey: true }), false, true)).toBe("negrito");
  });
});
