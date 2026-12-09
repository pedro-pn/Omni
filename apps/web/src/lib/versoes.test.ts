import { describe, expect, it } from "vitest";

import { dataDaVersao, VERSAO_ATUAL, VERSOES } from "./versoes.ts";

describe("Sobre o Omni: versões", () => {
  it("a atual é a primeira; as versões são datas (AAAA.MM.DD), da mais nova para a mais antiga, sem repetir", () => {
    expect(VERSAO_ATUAL).toBe(VERSOES[0]);
    for (const v of VERSOES) {
      expect(v.numero).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
      expect(Number.isNaN(Date.parse(v.numero.replaceAll(".", "-")))).toBe(false);
    }
    const numeros = VERSOES.map((v) => v.numero);
    expect(new Set(numeros).size).toBe(numeros.length);
    expect([...numeros].sort().reverse()).toEqual(numeros);
  });

  it("cada versão diz o que mudou, em frases que terminam com ponto", () => {
    for (const v of VERSOES) {
      expect(v.novidades.length + v.correcoes.length).toBeGreaterThan(0);
      for (const t of [...v.novidades, ...v.correcoes]) expect(t.trim()).toMatch(/\.$/);
    }
  });

  it("a data aparece no formato do Brasil", () => {
    expect(dataDaVersao("2026.12.09")).toBe("09/12/2026");
  });
});
