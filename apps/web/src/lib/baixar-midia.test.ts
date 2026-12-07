import { describe, expect, it } from "vitest";

import { FALHA_GENERICA, mensagemDaFalha, nomeDoArquivo } from "./baixar-midia.ts";

describe("mensagemDaFalha", () => {
  it("mostra o texto da rota quando é texto puro e curto", () => {
    expect(mensagemDaFalha("text/plain; charset=utf-8", "O arquivo não está mais disponível no WhatsApp.\n")).toBe(
      "O arquivo não está mais disponível no WhatsApp.",
    );
  });

  it("nunca mostra HTML (página de manutenção, erro do proxy)", () => {
    expect(mensagemDaFalha("text/html; charset=utf-8", "<!doctype html><title>Manutenção</title>")).toBe(FALHA_GENERICA);
    expect(mensagemDaFalha("text/plain", "<html>erro</html>")).toBe(FALHA_GENERICA);
  });

  it("sem corpo, sem tipo, JSON ou texto longo demais: a mensagem genérica", () => {
    expect(mensagemDaFalha("text/plain", "   ")).toBe(FALHA_GENERICA);
    expect(mensagemDaFalha(null, "O arquivo não está mais disponível no WhatsApp.")).toBe(FALHA_GENERICA);
    expect(mensagemDaFalha("application/json", '{"erro":"x"}')).toBe(FALHA_GENERICA);
    expect(mensagemDaFalha("text/plain", "x".repeat(201))).toBe(FALHA_GENERICA);
  });
});

describe("nomeDoArquivo", () => {
  it("usa o filename* (UTF-8) da rota, com acento", () => {
    expect(nomeDoArquivo(`attachment; filename="relat_rio.pdf"; filename*=UTF-8''relat%C3%B3rio.pdf`, "arquivo")).toBe("relatório.pdf");
  });

  it("sem filename*, usa o filename simples", () => {
    expect(nomeDoArquivo(`inline; filename="foto.jpg"`, "arquivo")).toBe("foto.jpg");
  });

  it("filename* quebrado cai no filename simples", () => {
    expect(nomeDoArquivo(`attachment; filename="a.pdf"; filename*=UTF-8''%E0%A4%A`, "arquivo")).toBe("a.pdf");
  });

  it("sem cabeçalho, o nome de reserva", () => {
    expect(nomeDoArquivo(null, "documento.pdf")).toBe("documento.pdf");
    expect(nomeDoArquivo("attachment", "documento.pdf")).toBe("documento.pdf");
  });
});
