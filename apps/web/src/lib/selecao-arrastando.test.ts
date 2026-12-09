import { describe, expect, it } from "vitest";

import { BORDA_DA_ROLAGEM, itemNaAltura, modoDoArraste, PASSO_MAXIMO, passoDaRolagem, selecaoArrastando } from "./selecao-arrastando.ts";

const ordem = ["a", "b", "c", "d", "e"];

describe("selecionar mensagens arrastando", () => {
  it("marca do começo até a de agora, para baixo e para cima", () => {
    expect([...selecaoArrastando(ordem, "b", "d", new Set(), "marcar")]).toEqual(["b", "c", "d"]);
    expect([...selecaoArrastando(ordem, "d", "b", new Set(), "marcar")].sort()).toEqual(["b", "c", "d"]);
    expect([...selecaoArrastando(ordem, "c", "c", new Set(), "marcar")]).toEqual(["c"]);
  });

  it("voltando o mouse, as que saíram do caminho voltam ao que eram antes do gesto", () => {
    const antes = new Set(["e"]);
    expect([...selecaoArrastando(ordem, "a", "d", antes, "marcar")].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect([...selecaoArrastando(ordem, "a", "b", antes, "marcar")].sort()).toEqual(["a", "b", "e"]);
  });

  it("começar numa marcada desmarca o caminho; o resto fica", () => {
    const antes = new Set(["a", "b", "c", "e"]);
    expect(modoDoArraste("b", antes)).toBe("desmarcar");
    expect(modoDoArraste("d", antes)).toBe("marcar");
    expect(modoDoArraste("a", null)).toBe("marcar");
    expect([...selecaoArrastando(ordem, "b", "c", antes, "desmarcar")].sort()).toEqual(["a", "e"]);
  });

  it("não mexe na seleção de antes quando a mensagem sumiu da lista", () => {
    const antes = new Set(["a"]);
    const r = selecaoArrastando(ordem, "x", "c", antes, "marcar");
    expect([...r]).toEqual(["a"]);
    expect(r).not.toBe(antes);
  });
});

describe("mensagem na altura do mouse", () => {
  const caixas = [
    { top: 0, bottom: 40 },
    { top: 50, bottom: 90 },
    { top: 130, bottom: 170 },
  ];
  it("a que tem a altura dentro", () => {
    expect(itemNaAltura(caixas, 10)).toBe(0);
    expect(itemNaAltura(caixas, 50)).toBe(1);
    expect(itemNaAltura(caixas, 170)).toBe(2);
  });
  it("no vão, a mais perto; acima ou abaixo de todas, a da ponta", () => {
    expect(itemNaAltura(caixas, 44)).toBe(0);
    expect(itemNaAltura(caixas, 100)).toBe(1);
    expect(itemNaAltura(caixas, 125)).toBe(2);
    expect(itemNaAltura(caixas, -300)).toBe(0);
    expect(itemNaAltura(caixas, 900)).toBe(2);
  });
  it("sem mensagens", () => expect(itemNaAltura([], 10)).toBe(-1));
});

describe("rolagem ao arrastar perto das bordas", () => {
  it("parada longe das bordas", () => {
    expect(passoDaRolagem(300, 100, 700)).toBe(0);
    expect(passoDaRolagem(100 + BORDA_DA_ROLAGEM, 100, 700)).toBe(0);
  });
  it("para cima junto do topo e para baixo junto da base, mais rápido quanto mais perto", () => {
    expect(passoDaRolagem(140, 100, 700)).toBeLessThan(0);
    expect(passoDaRolagem(110, 100, 700)).toBeLessThan(passoDaRolagem(140, 100, 700));
    expect(passoDaRolagem(690, 100, 700)).toBeGreaterThan(0);
  });
  it("fora da lista, no passo máximo", () => {
    expect(passoDaRolagem(0, 100, 700)).toBe(-PASSO_MAXIMO);
    expect(passoDaRolagem(900, 100, 700)).toBe(PASSO_MAXIMO);
  });
});
