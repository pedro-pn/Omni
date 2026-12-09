import { describe, expect, it } from "vitest";

import type { MensagemWhatsApp } from "./conversas-fns.ts";
import { edicaoValida, podeEditarMensagem, ultimaEditavel } from "./edicao-mensagem.ts";

const agora = Date.parse("2026-12-09T10:20:00-03:00");
const minutos = (n: number) => new Date(agora - n * 60_000).toISOString();
const msg = (id: string, p: Partial<MensagemWhatsApp> = {}): MensagemWhatsApp => ({
  id,
  waId: `wa-${id}`,
  deMim: true,
  autor: null,
  tipo: "texto",
  texto: "Oi",
  arquivo: null,
  em: minutos(1),
  status: "enviada",
  ...p,
});

describe("editar mensagem na caixa de escrever", () => {
  it("só a minha, de texto ou a legenda da foto/vídeo, por 15 minutos", () => {
    expect(podeEditarMensagem(msg("a"), agora)).toBe(true);
    expect(podeEditarMensagem(msg("a", { deMim: false }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { tipo: "imagem", texto: "legenda" }), agora)).toBe(true);
    expect(podeEditarMensagem(msg("a", { tipo: "imagem", texto: null }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { tipo: "audio", texto: null }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { em: minutos(14) }), agora)).toBe(true);
    expect(podeEditarMensagem(msg("a", { em: minutos(15) }), agora)).toBe(false);
  });

  it("nem apagada, nem saindo, nem de ensaio, nem sem id do WhatsApp", () => {
    expect(podeEditarMensagem(msg("a", { apagada: true }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { pendente: true }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { ensaio: true }), agora)).toBe(false);
    expect(podeEditarMensagem(msg("a", { waId: undefined }), agora)).toBe(false);
  });

  it("seta para cima: a minha mais recente que dá para editar", () => {
    const lista = [msg("1", { em: minutos(5) }), msg("2", { em: minutos(3), deMim: false }), msg("3", { em: minutos(2), tipo: "audio", texto: null })];
    expect(ultimaEditavel(lista, agora)?.id).toBe("1");
    expect(ultimaEditavel([...lista, msg("4", { em: minutos(1) })], agora)?.id).toBe("4");
    expect(ultimaEditavel([...lista, msg("4", { em: minutos(0), pendente: true })], agora)?.id).toBe("1");
  });

  it("seta para cima sem nenhuma no prazo: nada", () => {
    expect(ultimaEditavel([msg("1", { em: minutos(20) })], agora)).toBeNull();
    expect(ultimaEditavel([msg("1", { deMim: false })], agora)).toBeNull();
    expect(ultimaEditavel([], agora)).toBeNull();
  });

  it("salvar só com texto novo e não vazio", () => {
    expect(edicaoValida("Oi", "Oi, tudo bem?")).toBe(true);
    expect(edicaoValida("Oi", "Oi")).toBe(false);
    expect(edicaoValida("Oi", " Oi ")).toBe(false);
    expect(edicaoValida("Oi", "   ")).toBe(false);
    expect(edicaoValida(null, "legenda")).toBe(true);
  });
});
