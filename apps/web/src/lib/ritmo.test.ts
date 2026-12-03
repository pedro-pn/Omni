import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { filaComRitmo, Ritmo } from "./ritmo.ts";

describe("ritmo dos pedidos da tela", () => {
  it("rajada de uma vez e, depois, o ritmo por minuto", () => {
    let t = 0;
    const r = new Ritmo(3, 30, () => t);
    expect([r.tentar(), r.tentar(), r.tentar(), r.tentar()]).toEqual([true, true, true, false]);
    expect(r.espera()).toBe(2000);
    t = 1999;
    expect(r.tentar()).toBe(false);
    t = 2000;
    expect(r.tentar()).toBe(true);
    // Parado muito tempo, volta só até a rajada.
    t = 600_000;
    expect([r.tentar(), r.tentar(), r.tentar(), r.tentar()]).toEqual([true, true, true, false]);
  });

  it("nenhuma janela fixa de 1 minuto passa de rajada + porMinuto", () => {
    let t = 0;
    const r = new Ritmo(15, 40, () => t);
    const usados: number[] = [];
    for (t = 0; t < 5 * 60_000; t += 100) if (r.tentar()) usados.push(t);
    for (let inicio = 0; inicio < 5 * 60_000; inicio += 60_000) {
      expect(usados.filter((u) => u >= inicio && u < inicio + 60_000).length).toBeLessThanOrEqual(55);
    }
  });
});

describe("fila com ritmo", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a rajada sai na hora; o resto, no ritmo e o mais novo primeiro", async () => {
    const executar = filaComRitmo(new Ritmo(2, 60), 5);
    const saiu: number[] = [];
    const feitos = [1, 2, 3, 4].map((n) => executar(async () => (saiu.push(n), n)));
    await vi.advanceTimersByTimeAsync(0);
    expect(saiu).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saiu).toEqual([1, 2, 4]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saiu).toEqual([1, 2, 4, 3]);
    expect(await Promise.all(feitos)).toEqual([1, 2, 3, 4]);
  });

  it("não passa de `simultaneos` em andamento", async () => {
    const executar = filaComRitmo(new Ritmo(10, 600), 2);
    let ativos = 0;
    let maximo = 0;
    const lento = () =>
      executar(async () => {
        ativos++;
        maximo = Math.max(maximo, ativos);
        await new Promise((r) => setTimeout(r, 50));
        ativos--;
      });
    const todos = Promise.all([lento(), lento(), lento(), lento(), lento()]);
    await vi.advanceTimersByTimeAsync(500);
    await todos;
    expect(maximo).toBe(2);
  });

  it("o pedido cancelado antes de sair não sai", async () => {
    const executar = filaComRitmo(new Ritmo(1, 60), 5);
    const saiu: string[] = [];
    void executar(async () => saiu.push("a"));
    const ctl = new AbortController();
    const b = executar(async () => saiu.push("b"), ctl.signal);
    ctl.abort();
    await expect(b).rejects.toMatchObject({ name: "AbortError" });
    void executar(async () => saiu.push("c"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(saiu).toEqual(["a", "c"]);
  });
});
