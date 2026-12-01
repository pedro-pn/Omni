import { describe, expect, it } from "vitest";

import { lerEscolhas, SITUACOES, SONS, sonsDaSituacao } from "./som.ts";

const padrao = Object.fromEntries(SITUACOES.map((s) => [s.id, s.padrao]));

describe("som de notificação", () => {
  it("sem nada guardado: o padrão de cada situação", () => {
    expect(lerEscolhas(null)).toEqual(padrao);
  });
  it("um som por situação; fora das opções da situação ou desconhecido, volta ao principal", () => {
    expect(lerEscolhas(JSON.stringify({ whatsapp: "ping", email: "nenhum", aviso: "inventado" }))).toEqual({ whatsapp: "ping", email: "nenhum", aviso: padrao.aviso });
    // Celesta é opção do e-mail, não do WhatsApp.
    expect(lerEscolhas(JSON.stringify({ whatsapp: "celesta", email: "celesta", aviso: "harpa" }))).toEqual({ whatsapp: padrao.whatsapp, email: "celesta", aviso: "harpa" });
  });
  it("a escolha de antes (um som só) vale onde for opção; guardado estragado, o principal", () => {
    expect(lerEscolhas("gota")).toEqual({ whatsapp: "gota", email: padrao.email, aviso: padrao.aviso });
    expect(lerEscolhas("alerta")).toEqual({ whatsapp: padrao.whatsapp, email: "alerta", aviso: "alerta" });
    expect(lerEscolhas("nenhum")).toEqual({ whatsapp: "nenhum", email: "nenhum", aviso: "nenhum" });
    expect(lerEscolhas("{quebrado")).toEqual(padrao);
  });
  it("os padrões estão na lista e cada som tem nome", () => {
    for (const s of SITUACOES) expect(SONS.map((x) => x.id)).toContain(s.padrao);
    expect(new Set(SONS.map((s) => s.id)).size).toBe(SONS.length);
    expect(SONS.every((s) => s.nome && s.descricao)).toBe(true);
  });
  it("a curadoria: o principal primeiro e as opções escolhidas, todas existentes", () => {
    expect(sonsDaSituacao("whatsapp")).toEqual(["duplo", "gota", "gotas", "bolha", "ping", "recado", "acorde", "discreto"]);
    expect(sonsDaSituacao("email")[0]).toBe("vibrafone");
    expect(sonsDaSituacao("aviso")).toEqual(["campainha", "violao", "harpa", "epiano", "alerta", "discreto", "recado"]);
    const ids = new Set(SONS.map((x) => x.id));
    for (const s of SITUACOES) for (const id of sonsDaSituacao(s.id)) expect(ids.has(id)).toBe(true);
    // Todo som do app está em alguma situação (nada sobrando).
    const usados = new Set(SITUACOES.flatMap((s) => sonsDaSituacao(s.id)));
    expect([...ids].filter((id) => !usados.has(id))).toEqual([]);
  });
});
