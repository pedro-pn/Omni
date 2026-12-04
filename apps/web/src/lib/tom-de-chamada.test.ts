import { describe, expect, it } from "vitest";

import { chamandoOContato, TOM_DE_CHAMADA, toquesAte } from "./tom-de-chamada.ts";

describe("tom de chamada", () => {
  it("padrão brasileiro: 425 Hz, 1 s ligado e 4 s desligado", () => {
    expect(TOM_DE_CHAMADA.frequencia).toBe(425);
    expect(TOM_DE_CHAMADA.ligado).toBe(1);
    expect(TOM_DE_CHAMADA.periodo - TOM_DE_CHAMADA.ligado).toBe(4);
  });

  it("toca só na ligação feita, enquanto o contato não atende", () => {
    expect(chamandoOContato({ direction: "saida", state: "tocando" })).toBe(true);
    // Discando (ainda sem resposta do WhatsApp), atendida, em conexão ou encerrada: sem tom.
    for (const state of ["ligando", "conectando", "ativa", "encerrada"]) expect(chamandoOContato({ direction: "saida", state })).toBe(false);
    // Chamada recebida tem o toque próprio.
    expect(chamandoOContato({ direction: "entrada", state: "recebendo" })).toBe(false);
    expect(chamandoOContato({ direction: "entrada", state: "tocando" })).toBe(false);
    expect(chamandoOContato(null)).toBe(false);
    expect(chamandoOContato(undefined)).toBe(false);
  });

  it("agenda os toques adiante, no ritmo do período", () => {
    expect(toquesAte(0.05, 0, 15, 5)).toEqual([0.05, 5.05, 10.05]);
    // Nada novo até o próximo caber na janela.
    expect(toquesAte(15.05, 0.5, 15, 5)).toEqual([]);
    expect(toquesAte(15.05, 1.2, 16.2, 5)).toEqual([15.05]);
  });

  it("timer atrasado: pula o toque que já passou sem perder o ritmo", () => {
    expect(toquesAte(5, 12, 25, 5)).toEqual([15, 20, 25]);
    // Exatamente na hora: ainda toca.
    expect(toquesAte(10, 10, 12, 5)).toEqual([10]);
  });
});
