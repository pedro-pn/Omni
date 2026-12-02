import { describe, expect, it } from "vitest";
import { comRascunhosNoLugar } from "./rascunhos.ts";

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
