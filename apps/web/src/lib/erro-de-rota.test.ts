import { describe, expect, it } from "vitest";

import { tipoDoErro } from "./erro-de-rota.ts";

describe("tipo do erro da rota", () => {
  it("a página de manutenção do Caddy (o HTML inteiro vem na mensagem) e o JSON da /api", () => {
    expect(tipoDoErro(new Error('<!doctype html>\n<html lang="pt-BR">\n<head>\n<title>Omni em manutenção</title>'))).toBe("manutencao");
    expect(tipoDoErro(new Error('{"erro":"manutencao","mensagem":"O Omni está em manutenção. Tente de novo em instantes."}'))).toBe("manutencao");
    expect(tipoDoErro(new Error("<html><head><title>502 Bad Gateway</title></head></html>"))).toBe("manutencao");
  });

  it("sem conexão com o servidor", () => {
    expect(tipoDoErro(new TypeError("Failed to fetch"))).toBe("conexao");
    expect(tipoDoErro(new TypeError("NetworkError when attempting to fetch resource."))).toBe("conexao");
    expect(tipoDoErro(new TypeError("Load failed"))).toBe("conexao");
    expect(tipoDoErro(new TypeError("Failed to fetch dynamically imported module: /assets/x.js"))).toBe("conexao");
  });

  it("o resto é erro comum (a tela não mostra o texto)", () => {
    expect(tipoDoErro(new Error("Sessão expirada. Entre de novo."))).toBe("outro");
    expect(tipoDoErro(new TypeError("x is not a function"))).toBe("outro");
    expect(tipoDoErro(null)).toBe("outro");
  });
});
