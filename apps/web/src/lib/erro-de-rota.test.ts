import { describe, expect, it } from "vitest";

import { ErroForaDoAr, tipoDoErro, traduzirFalha } from "./erro-de-rota.ts";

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

describe("o erro que chega às telas", () => {
  it("manutenção e sem conexão: uma frase, e o tipo continua reconhecido (tela de manutenção, balão)", () => {
    const m = traduzirFalha(new Error('<!doctype html>\n<html lang="pt-BR"><title>Omni em manutenção</title>')) as ErroForaDoAr;
    expect(m.message).toBe("O Omni está sendo atualizado. Tente de novo em instantes.");
    expect(tipoDoErro(m)).toBe("manutencao");
    expect(traduzirFalha(m)).toBe(m);
    const c = traduzirFalha(new TypeError("Failed to fetch")) as ErroForaDoAr;
    expect(c.message).toBe("Sem conexão com o Omni. Confira a internet e tente de novo.");
    expect(tipoDoErro(c)).toBe("conexao");
  });

  it("HTML de qualquer outro proxy não aparece; o resto (mensagem nossa, redirecionamento) passa igual", () => {
    expect((traduzirFalha(new Error("<html><body>413 Request Entity Too Large</body></html>")) as Error).message).toBe("Não foi possível concluir. Tente de novo.");
    const nosso = new Error("Sessão expirada. Entre de novo.");
    expect(traduzirFalha(nosso)).toBe(nosso);
    const redirecionar = { to: "/entrar" };
    expect(traduzirFalha(redirecionar)).toBe(redirecionar);
  });
});
