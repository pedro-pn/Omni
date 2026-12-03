import type { QueryKey } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { recargasAgrupadas } from "./recarga-agrupada.ts";

function cliente() {
  const recargas: QueryKey[] = [];
  const emAndamento = new Set<string>();
  const opcoes: unknown[] = [];
  return {
    recargas,
    emAndamento,
    opcoes,
    isFetching: ({ queryKey }: { queryKey?: QueryKey } = {}) => (emAndamento.has(JSON.stringify(queryKey)) ? 1 : 0),
    invalidateQueries: (filtro: { queryKey?: QueryKey }, o?: unknown) => {
      recargas.push(filtro.queryKey!);
      opcoes.push(o);
      return Promise.resolve();
    },
  };
}

const LISTA = ["whatsapp", "conversas"];

describe("recargas agrupadas dos eventos ao vivo", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("uma rajada de eventos vira uma recarga só, sem cancelar a que está em andamento", () => {
    const qc = cliente();
    const r = recargasAgrupadas(qc as never, { espera: 1000, maximo: 4000 });
    for (let i = 0; i < 10; i++) {
      r.pedir(LISTA);
      vi.advanceTimersByTime(100);
    }
    expect(qc.recargas).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(qc.recargas).toEqual([LISTA]);
    expect(qc.opcoes).toEqual([{ cancelRefetch: false }]);
  });

  it("com eventos sem parar, recarrega no máximo a cada `maximo`", () => {
    const qc = cliente();
    const r = recargasAgrupadas(qc as never, { espera: 1000, maximo: 4000 });
    for (let i = 0; i < 100; i++) {
      r.pedir(LISTA);
      vi.advanceTimersByTime(500);
    }
    // 50 s de eventos a cada meio segundo: uma recarga a cada 4 s, não 100.
    expect(qc.recargas.length).toBeGreaterThanOrEqual(11);
    expect(qc.recargas.length).toBeLessThanOrEqual(13);
  });

  it("espera a recarga em andamento terminar e recarrega uma vez depois dela", () => {
    const qc = cliente();
    const r = recargasAgrupadas(qc as never, { espera: 1000, maximo: 4000 });
    qc.emAndamento.add(JSON.stringify(LISTA));
    r.pedir(LISTA);
    vi.advanceTimersByTime(10_000);
    expect(qc.recargas).toEqual([]);
    qc.emAndamento.clear();
    vi.advanceTimersByTime(1000);
    expect(qc.recargas).toEqual([LISTA]);
    vi.advanceTimersByTime(10_000);
    expect(qc.recargas).toEqual([LISTA]);
  });

  it("chaves diferentes não se misturam; encerrar cancela as pendentes", () => {
    const qc = cliente();
    const r = recargasAgrupadas(qc as never, { espera: 300, maximo: 1000 });
    r.pedir(["whatsapp", "mensagens", "a"]);
    r.pedir(["whatsapp", "mensagens", "b"]);
    r.pedir(["whatsapp", "mensagens", "a"]);
    vi.advanceTimersByTime(300);
    expect(qc.recargas).toEqual([
      ["whatsapp", "mensagens", "b"],
      ["whatsapp", "mensagens", "a"],
    ]);
    r.pedir(LISTA);
    r.encerrar();
    vi.advanceTimersByTime(5000);
    expect(qc.recargas).toHaveLength(2);
  });
});
