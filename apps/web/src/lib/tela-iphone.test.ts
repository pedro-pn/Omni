import { describe, expect, it } from "vitest";

import { barraAntiga } from "./tela-iphone.ts";

describe("ícone do iPhone com a barra translúcida antiga", () => {
  it("reconhece pelas medidas do aparelho (tela 852, janela 793, área segura 59)", () => {
    expect(barraAntiga({ instalado: true, altoSeguro: 59, alturaTela: 852, alturaJanela: 793 })).toBe(true);
  });
  it("barra padrão (área segura 0), navegador ou tela inteira: não", () => {
    expect(barraAntiga({ instalado: true, altoSeguro: 0, alturaTela: 852, alturaJanela: 793 })).toBe(false);
    expect(barraAntiga({ instalado: false, altoSeguro: 59, alturaTela: 852, alturaJanela: 793 })).toBe(false);
    expect(barraAntiga({ instalado: true, altoSeguro: 59, alturaTela: 852, alturaJanela: 852 })).toBe(false);
  });
});
