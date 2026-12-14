import { describe, expect, it } from "vitest";

import { CONFERIR_DESCONECTADO_MS, CONFERIR_RECONEXAO_MS, intervaloDeConferencia, JANELA_RECONEXAO_MS, reconectando, respondePeloNumero } from "./whatsapp-conexao.ts";

const agora = Date.parse("2026-12-09T15:00:00Z");
const ha = (ms: number) => new Date(agora - ms).toISOString();

describe("reconectando", () => {
  it("número pareado em conectando há pouco está reconectando", () => {
    expect(reconectando({ status: "conectando", desde: ha(3_000), telefone: "5547999999999" }, agora)).toBe(true);
  });

  it("passada a janela, conta como queda", () => {
    expect(reconectando({ status: "conectando", desde: ha(JANELA_RECONEXAO_MS + 1), telefone: "5547999999999" }, agora)).toBe(false);
  });

  it("pareando pela primeira vez (sem telefone) não é reconexão", () => {
    expect(reconectando({ status: "conectando", desde: ha(3_000), telefone: null }, agora)).toBe(false);
  });

  it("desconectado (o WhatsApp tirou o aparelho) e conectado não são reconexão", () => {
    expect(reconectando({ status: "desconectado", desde: ha(3_000), telefone: "5547999999999" }, agora)).toBe(false);
    expect(reconectando({ status: "conectado", desde: ha(3_000), telefone: "5547999999999" }, agora)).toBe(false);
    expect(reconectando(null, agora)).toBe(false);
  });

  it("aceita a data como Date", () => {
    expect(reconectando({ status: "conectando", desde: new Date(agora - 1_000), telefone: "5547999999999" }, agora)).toBe(true);
  });
});

describe("intervaloDeConferencia", () => {
  it("conectado, sem número, criado ou removido: não confere", () => {
    expect(intervaloDeConferencia(null)).toBe(false);
    expect(intervaloDeConferencia({ status: "conectado", reconectando: false })).toBe(false);
    expect(intervaloDeConferencia({ status: "criado", reconectando: false })).toBe(false);
    expect(intervaloDeConferencia({ status: "removido", reconectando: false })).toBe(false);
  });

  it("reconectando confere logo; desconectado, de minuto em minuto", () => {
    expect(intervaloDeConferencia({ status: "conectando", reconectando: true })).toBe(CONFERIR_RECONEXAO_MS);
    expect(intervaloDeConferencia({ status: "conectando", reconectando: false })).toBe(CONFERIR_DESCONECTADO_MS);
    expect(intervaloDeConferencia({ status: "desconectado", reconectando: false })).toBe(CONFERIR_DESCONECTADO_MS);
  });
});

describe("respondePeloNumero", () => {
  it("o dono responde pelo número, mesmo caído (o envio espera ou avisa)", () => {
    expect(respondePeloNumero(true, "conectado")).toBe(true);
    expect(respondePeloNumero(true, "conectando")).toBe(true);
    expect(respondePeloNumero(true, "desconectado")).toBe(true);
  });

  it("número removido fica só para leitura, mesmo para o dono", () => {
    expect(respondePeloNumero(true, "removido")).toBe(false);
  });

  it("quem não é dono não responde", () => {
    expect(respondePeloNumero(false, "conectado")).toBe(false);
  });
});
