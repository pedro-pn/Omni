import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { esperaParaReabrir, estadoPelaSaude, proximoEstado } from "./servidor-fora-do-ar.ts";

describe("Omni fora do ar (balão durante o deploy)", () => {
  it("a /api/saude diz se o Omni está sendo atualizado", () => {
    // A página de manutenção do Caddy (o web sendo trocado) e o gateway sem resposta.
    expect(estadoPelaSaude(503)).toBe("atualizando");
    expect(estadoPelaSaude(502)).toBe("atualizando");
    expect(estadoPelaSaude(504)).toBe("atualizando");
    expect(estadoPelaSaude(200)).toBe("no-ar");
    // Respondeu, mesmo com erro: o Omni está no ar (o balão não é para isso).
    expect(estadoPelaSaude(500)).toBe("no-ar");
    expect(estadoPelaSaude(429)).toBe("no-ar");
    expect(estadoPelaSaude(null)).toBe("sem-conexao");
  });

  it("sem chegar ao servidor uma vez só (o notebook acordando), não mostra nada", () => {
    expect(proximoEstado("no-ar", "sem-conexao", 1)).toBe("no-ar");
    expect(proximoEstado("no-ar", "sem-conexao", 2)).toBe("sem-conexao");
    // Já mostrando a atualização, um tropeço da rede não troca o balão.
    expect(proximoEstado("atualizando", "sem-conexao", 1)).toBe("atualizando");
    expect(proximoEstado("sem-conexao", "atualizando", 0)).toBe("atualizando");
  });

  it("o tempo real que fechou de vez reabre logo e, se continuar fechando, cada vez mais devagar", () => {
    expect(esperaParaReabrir(0)).toBe(1_000);
    expect(esperaParaReabrir(1)).toBe(5_000);
    expect(esperaParaReabrir(2)).toBe(10_000);
    expect(esperaParaReabrir(3)).toBe(20_000);
    expect(esperaParaReabrir(10)).toBe(60_000);
  });
});

describe("conferência até o Omni voltar", () => {
  let janela: EventTarget;
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    janela = new EventTarget();
    vi.stubGlobal("window", janela);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const respostas = (...lista: Array<number | "falha">) => {
    const fetch = vi.fn(async () => {
      const r = lista.shift() ?? 200;
      if (r === "falha") throw new TypeError("Failed to fetch");
      return new Response(null, { status: r });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("deploy: mostra o balão, some quando volta, avisa a volta e solta quem esperava", async () => {
    const fetch = respostas(503, 503, 200);
    const m = await import("./servidor-fora-do-ar.ts");
    const voltou = vi.fn();
    janela.addEventListener(m.SERVIDOR_VOLTOU, voltou);
    const reabrir = vi.fn();
    m.quandoResponder(reabrir);
    m.suspeitarForaDoAr(); // a segunda suspeita não abre outra conferência
    await vi.advanceTimersByTimeAsync(0);
    expect(m.estadoDoServidor()).toBe("atualizando");
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS);
    expect(m.estadoDoServidor()).toBe("atualizando");
    expect(reabrir).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS);
    expect(m.estadoDoServidor()).toBe("no-ar");
    expect(voltou).toHaveBeenCalledTimes(1);
    expect(reabrir).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    // Parou de conferir.
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("suspeita à toa (o Omni respondeu): nada aparece e a volta não é avisada", async () => {
    respostas(200);
    const m = await import("./servidor-fora-do-ar.ts");
    const voltou = vi.fn();
    janela.addEventListener(m.SERVIDOR_VOLTOU, voltou);
    const reabrir = vi.fn();
    m.quandoResponder(reabrir);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.estadoDoServidor()).toBe("no-ar");
    expect(voltou).not.toHaveBeenCalled();
    expect(reabrir).toHaveBeenCalledTimes(1);
  });

  it("sem rede: só depois de duas falhas seguidas", async () => {
    respostas("falha", "falha", 200);
    const m = await import("./servidor-fora-do-ar.ts");
    m.suspeitarForaDoAr();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.estadoDoServidor()).toBe("no-ar");
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS);
    expect(m.estadoDoServidor()).toBe("sem-conexao");
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS);
    expect(m.estadoDoServidor()).toBe("no-ar");
  });

  it("quem desistiu de esperar não é chamado", async () => {
    respostas(503, 200);
    const m = await import("./servidor-fora-do-ar.ts");
    const reabrir = vi.fn();
    const desistir = m.quandoResponder(reabrir);
    await vi.advanceTimersByTimeAsync(0);
    desistir();
    await vi.advanceTimersByTimeAsync(m.CONFERIR_A_CADA_MS);
    expect(m.estadoDoServidor()).toBe("no-ar");
    expect(reabrir).not.toHaveBeenCalled();
  });
});
