import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SEM_PULSO_MS, vigiarPulso } from "./pulso.ts";

describe("pulso do tempo real", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("com pulso não reabre; sem pulso, reabre uma vez por prazo; encerrado, para", () => {
    const morreu = vi.fn();
    const v = vigiarPulso(morreu);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(25_000);
      v.sinal();
    }
    expect(morreu).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SEM_PULSO_MS + 10_000);
    expect(morreu).toHaveBeenCalledTimes(1);
    v.encerrar();
    vi.advanceTimersByTime(SEM_PULSO_MS * 5);
    expect(morreu).toHaveBeenCalledTimes(1);
  });
});
