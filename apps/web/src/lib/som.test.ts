import { describe, expect, it } from "vitest";

import { lerEscolhas, SITUACOES, SONS, sonsDaSituacao } from "./som.ts";

const padrao = Object.fromEntries(SITUACOES.map((s) => [s.id, s.padrao]));

describe("som de notificação", () => {
  it("sem nada guardado: o padrão de cada situação", () => {
    expect(lerEscolhas(null)).toEqual(padrao);
  });
  it("um som por situação; o que não for conhecido volta ao padrão daquela situação", () => {
    expect(lerEscolhas(JSON.stringify({ whatsapp: "harpa", email: "nenhum", aviso: "inventado" }))).toEqual({ whatsapp: "harpa", email: "nenhum", aviso: padrao.aviso });
  });
  it("a escolha de antes (um som só) vale para as três; guardado estragado, o padrão", () => {
    expect(lerEscolhas("gota")).toEqual({ whatsapp: "gota", email: "gota", aviso: "gota" });
    expect(lerEscolhas("nenhum")).toEqual({ whatsapp: "nenhum", email: "nenhum", aviso: "nenhum" });
    expect(lerEscolhas("{quebrado")).toEqual(padrao);
  });
  it("os padrões estão na lista e cada som tem nome", () => {
    for (const s of SITUACOES) expect(SONS.map((x) => x.id)).toContain(s.padrao);
    expect(new Set(SONS.map((s) => s.id)).size).toBe(SONS.length);
    expect(SONS.every((s) => s.nome && s.descricao)).toBe(true);
  });
  it("cada situação oferece o principal primeiro e as opções (sem curadoria, todos)", () => {
    for (const s of SITUACOES) {
      const lista = sonsDaSituacao(s.id);
      expect(lista[0] === s.padrao || !s.opcoes).toBe(true);
      expect(lista).toContain(s.padrao);
      expect(new Set(lista).size).toBe(lista.length);
    }
  });
});
