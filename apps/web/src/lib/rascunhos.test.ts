import { afterEach, describe, expect, it, vi } from "vitest";
import { apagarRascunhos, comRascunhosNoLugar, ESPERA_SAINDO_MS, ESPERA_SAIU_MS, guardarRascunho, horasDosRascunhos, marcarEnvio } from "./rascunhos.ts";

const c = (id: string, ultimaEm: string | null) => ({ id, ultimaEm });
// Na ordem da lista (mais recente primeiro).
const lista = [c("a", "2026-12-02T10:00:00.000Z"), c("b", "2026-12-02T09:00:00.000Z"), c("c", "2026-12-02T08:00:00.000Z"), c("d", null)];
const ids = (l: { id: string }[]) => l.map((x) => x.id).join("");

describe("conversa com rascunho na lista", () => {
  it("sem rascunho, a ordem fica como veio", () => {
    expect(ids(comRascunhosNoLugar(lista, {}))).toBe("abcd");
  });

  it("sobe pela hora do rascunho: acima das mensagens mais antigas que ele, abaixo das mais novas", () => {
    expect(ids(comRascunhosNoLugar(lista, { c: "2026-12-02T11:00:00.000Z" }))).toBe("cabd");
    expect(ids(comRascunhosNoLugar(lista, { d: "2026-12-02T09:30:00.000Z" }))).toBe("adbc");
    // dois rascunhos: o mais novo primeiro
    expect(ids(comRascunhosNoLugar(lista, { c: "2026-12-02T11:00:00.000Z", d: "2026-12-02T12:00:00.000Z" }))).toBe("dcab");
  });

  it("mensagem mais nova que o rascunho, ou rascunho apagado: volta ao lugar", () => {
    expect(ids(comRascunhosNoLugar(lista, { b: "2026-12-02T08:30:00.000Z" }))).toBe("abcd");
    expect(ids(comRascunhosNoLugar(lista, { b: "data ruim" }))).toBe("abcd");
  });
});

describe("mensagem saindo pelo Omni sobe a conversa (marcarEnvio)", () => {
  afterEach(() => {
    apagarRascunhos();
    vi.useRealTimers();
  });

  it("sobe na hora; depois de sair, fica no alto 20 s até a lista trazer a mensagem", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    marcarEnvio("c", "inicio");
    expect(horasDosRascunhos().c).toBe("2026-12-02T12:00:00.000Z");
    expect(ids(comRascunhosNoLugar(lista, horasDosRascunhos()))).toBe("cabd");
    // Um arquivo grande ainda saindo depois de 5 min continua no alto.
    vi.advanceTimersByTime(5 * 60_000);
    expect(horasDosRascunhos().c).toBe("2026-12-02T12:00:00.000Z");
    marcarEnvio("c", "enviada");
    vi.advanceTimersByTime(ESPERA_SAIU_MS - 1);
    expect(horasDosRascunhos().c).toBe("2026-12-02T12:00:00.000Z");
    vi.advanceTimersByTime(1);
    expect(horasDosRascunhos().c).toBeUndefined();
  });

  it("o envio que nunca termina sai do alto depois de 10 min", () => {
    vi.useFakeTimers();
    marcarEnvio("b", "inicio");
    vi.advanceTimersByTime(ESPERA_SAINDO_MS);
    expect(horasDosRascunhos().b).toBeUndefined();
  });

  it("não saiu: volta ao lugar", () => {
    vi.useFakeTimers();
    marcarEnvio("c", "inicio");
    marcarEnvio("c", "erro");
    expect(horasDosRascunhos().c).toBeUndefined();
    expect(ids(comRascunhosNoLugar(lista, horasDosRascunhos()))).toBe("abcd");
  });

  it("aviso de envio que terminou sem ter visto o começo (outra aba): sobe pelos 20 s", () => {
    vi.useFakeTimers();
    marcarEnvio("d", "enviada");
    expect(horasDosRascunhos().d).toBeDefined();
    vi.advanceTimersByTime(ESPERA_SAIU_MS);
    expect(horasDosRascunhos().d).toBeUndefined();
  });

  it("encaminhar para uma conversa com rascunho não apaga o rascunho dela", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    guardarRascunho("b", "texto pela metade");
    vi.setSystemTime(new Date("2026-12-02T12:05:00.000Z"));
    marcarEnvio("b", "inicio");
    expect(horasDosRascunhos().b).toBe("2026-12-02T12:05:00.000Z");
    marcarEnvio("b", "erro");
    // O rascunho ficou: volta a valer a hora dele.
    expect(horasDosRascunhos().b).toBe("2026-12-02T12:00:00.000Z");
  });

  it("enviar pela caixa apaga o rascunho e mantém a conversa no alto pelo envio", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    guardarRascunho("c", "oi");
    vi.setSystemTime(new Date("2026-12-02T12:01:00.000Z"));
    guardarRascunho("c", "", { enviado: true });
    expect(horasDosRascunhos().c).toBe("2026-12-02T12:01:00.000Z");
    marcarEnvio("c", "enviada");
    vi.advanceTimersByTime(ESPERA_SAIU_MS);
    expect(horasDosRascunhos().c).toBeUndefined();
  });
});
