import { describe, expect, it } from "vitest";

import type { MensagemWhatsApp } from "./conversas-fns.ts";
import { audioTocavel, dentroDaTela, proximoAudio, rotuloDaVelocidade, velocidadeSeguinte } from "./player-de-audio.ts";

const msg = (id: string, p: Partial<MensagemWhatsApp> = {}): MensagemWhatsApp => ({
  id,
  waId: `wa-${id}`,
  deMim: false,
  autor: "Contato",
  tipo: "audio",
  texto: null,
  arquivo: null,
  em: "2026-12-09T10:00:00-03:00",
  status: null,
  ...p,
});

describe("player de áudio", () => {
  it("áudios em sequência: o seguinte é a mensagem logo depois, se for áudio (de qualquer pessoa)", () => {
    const lista = [msg("1"), msg("2"), msg("3", { deMim: true }), msg("4", { tipo: "texto", texto: "ok" }), msg("5")];
    expect(proximoAudio(lista, "1")?.id).toBe("2");
    expect(proximoAudio(lista, "2")?.id).toBe("3");
    // Uma mensagem no meio quebra a sequência; o último não tem seguinte.
    expect(proximoAudio(lista, "3")).toBeNull();
    expect(proximoAudio(lista, "5")).toBeNull();
    expect(proximoAudio(lista, "nao-existe")).toBeNull();
  });

  it("não emenda áudio apagado, saindo, de ensaio ou de visualização única", () => {
    expect(audioTocavel(msg("a"))).toBe(true);
    expect(audioTocavel(msg("a", { apagada: true }))).toBe(false);
    expect(audioTocavel(msg("a", { pendente: true }))).toBe(false);
    expect(audioTocavel(msg("a", { ensaio: true }))).toBe(false);
    expect(audioTocavel(msg("a", { detalhe: { visualizacaoUnica: true } }))).toBe(false);
    expect(proximoAudio([msg("1"), msg("2", { apagada: true }), msg("3")], "1")).toBeNull();
  });

  it("velocidade: 1× → 1,5× → 2× → 1×", () => {
    expect(velocidadeSeguinte(1)).toBe(1.5);
    expect(velocidadeSeguinte(1.5)).toBe(2);
    expect(velocidadeSeguinte(2)).toBe(1);
    expect(rotuloDaVelocidade(1.5)).toBe("1,5×");
  });

  it("o balão fica sempre dentro da tela", () => {
    const caixa = { largura: 300, altura: 80 };
    const tela = { largura: 1000, altura: 700 };
    expect(dentroDaTela({ x: 500, y: 300 }, caixa, tela)).toEqual({ x: 500, y: 300 });
    expect(dentroDaTela({ x: -40, y: -10 }, caixa, tela)).toEqual({ x: 8, y: 8 });
    expect(dentroDaTela({ x: 990, y: 690 }, caixa, tela)).toEqual({ x: 692, y: 612 });
    // Tela menor que o balão: encosta na margem de cima/esquerda.
    expect(dentroDaTela({ x: 50, y: 50 }, caixa, { largura: 200, altura: 60 })).toEqual({ x: 8, y: 8 });
  });
});
