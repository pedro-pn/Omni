import { describe, expect, it } from "vitest";

import { medidasReduzidas } from "./imagem-de-fundo.ts";

describe("imagem de fundo", () => {
  it("reduz pelo lado maior e não aumenta a pequena", () => {
    expect(medidasReduzidas(4032, 3024)).toEqual({ largura: 2048, altura: 1536 });
    expect(medidasReduzidas(3024, 4032)).toEqual({ largura: 1536, altura: 2048 });
    expect(medidasReduzidas(800, 600)).toEqual({ largura: 800, altura: 600 });
    expect(medidasReduzidas(10000, 10, 1600)).toEqual({ largura: 1600, altura: 2 });
  });
});
