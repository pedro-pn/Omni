import { describe, expect, it } from "vitest";

import { blocosDaConversa } from "./sequencias.ts";

const diaDe = (em: Date) => em.toISOString().slice(0, 10);
const msg = (id: string, em: string, autorId: string | null, extra: Partial<{ deMim: boolean; chamada: boolean; tipo: string; autor: string }> = {}) => ({
  id,
  em,
  m: { deMim: false, autorId, autor: extra.autor ?? autorId, ...extra },
});
const forma = (b: ReturnType<typeof blocosDaConversa>) => b.map((x) => `${x.autor ? (x.autor.id ?? x.autor.nome) : "-"}:${x.itens.map((i) => i.item.id).join(",")}`);

describe("sequências nos grupos", () => {
  it("junta as mensagens seguidas da mesma pessoa; outra pessoa ou eu abrimos outro bloco", () => {
    const itens = [
      msg("1", "2026-12-08T11:59:00Z", "caio"),
      msg("2", "2026-12-08T11:59:10Z", "caio"),
      msg("3", "2026-12-08T12:02:00Z", "caio"),
      msg("4", "2026-12-08T12:03:00Z", null, { deMim: true }),
      msg("5", "2026-12-08T12:04:00Z", "caio"),
      msg("6", "2026-12-08T12:05:00Z", "ana"),
    ];
    expect(forma(blocosDaConversa(itens, { grupo: true, divisor: null, diaDe }))).toEqual(["caio:1,2,3", "-:4", "caio:5", "ana:6"]);
  });

  it("dia novo, aviso de não lidas e ligação quebram a sequência; o separador fica no primeiro do bloco", () => {
    const itens = [
      msg("1", "2026-12-07T20:00:00Z", "caio"),
      msg("2", "2026-12-08T08:00:00Z", "caio"),
      msg("3", "2026-12-08T08:01:00Z", "caio"),
      msg("4", "2026-12-08T08:02:00Z", "caio", { chamada: true }),
      msg("5", "2026-12-08T08:03:00Z", "caio"),
    ];
    const b = blocosDaConversa(itens, { grupo: true, divisor: "3", diaDe });
    expect(forma(b)).toEqual(["caio:1", "caio:2", "caio:3", "-:4", "caio:5"]);
    expect(b.map((x) => x.itens[0]!.novoDia)).toEqual([true, true, false, false, false]);
  });

  it("o aviso de entrada no grupo não é de ninguém: fica solto", () => {
    const itens = [msg("1", "2026-12-30T11:00:00Z", null, { tipo: "aviso" }), msg("2", "2026-12-30T11:01:00Z", "ana", { tipo: "texto" })];
    expect(forma(blocosDaConversa(itens, { grupo: true, divisor: null, diaDe }))).toEqual(["-:1", "ana:2"]);
  });

  it("fora de grupo e e-mails ficam soltos", () => {
    const itens = [msg("1", "2026-12-08T11:00:00Z", "x"), msg("2", "2026-12-08T11:01:00Z", "x"), { id: "email-1", em: "2026-12-08T11:02:00Z" }];
    expect(forma(blocosDaConversa(itens, { grupo: false, divisor: null, diaDe }))).toEqual(["-:1", "-:2", "-:email-1"]);
    expect(forma(blocosDaConversa(itens, { grupo: true, divisor: null, diaDe }))).toEqual(["x:1,2", "-:email-1"]);
  });
});
