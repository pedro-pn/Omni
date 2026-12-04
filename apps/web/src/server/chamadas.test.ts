import { describe, expect, it } from "vitest";

import { mensagemDaRecusa } from "./chamadas.ts";

describe("recusa do serviço de voz na tela", () => {
  it("o motivo que o serviço mandou, em 4xx", () => {
    expect(mensagemDaRecusa(409, { error: "Conecte a linha antes de ligar." })).toBe("Conecte a linha antes de ligar.");
    expect(mensagemDaRecusa(403, { error: "Gravação não autorizada ou aviso não confirmado." })).toBe("Gravação não autorizada ou aviso não confirmado.");
  });
  it("sem motivo, motivo estranho ou falha do servidor: a mensagem genérica", () => {
    const generica = mensagemDaRecusa(409, null);
    expect(generica).toMatch(/^Não foi possível concluir/);
    expect(mensagemDaRecusa(500, { error: "panic: runtime error" })).toBe(generica);
    expect(mensagemDaRecusa(409, { error: 42 })).toBe(generica);
    expect(mensagemDaRecusa(409, { error: "  " })).toBe(generica);
    expect(mensagemDaRecusa(409, { error: "x".repeat(201) })).toBe(generica);
    expect(mensagemDaRecusa(409, "texto")).toBe(generica);
  });
});
