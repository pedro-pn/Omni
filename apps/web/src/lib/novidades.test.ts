import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { NOVIDADES, novidadesNoAr, novidadesParaMostrar, paraEsteAparelho, type Novidade } from "./novidades.ts";

const base = { titulo: "T", texto: "x", imagem: { src: "/novidades/a.gif", largura: 1, altura: 1, alt: "a" } };
const lista: Novidade[] = [
  { ...base, id: "nova", ate: "2026-12-09T00:00:00-03:00", modulo: "whatsapp" },
  { ...base, id: "outra", ate: "2026-12-20T00:00:00-03:00" },
];
const agora = new Date("2026-12-05T12:00:00-03:00");

const ids = (l: Novidade[]) => l.map((n) => n.id);

describe("aviso de novidade", () => {
  it("mostra juntas, na ordem da lista, as que estão no prazo e a pessoa ainda não viu", () => {
    expect(ids(novidadesParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora }))).toEqual(["nova", "outra"]);
    expect(ids(novidadesParaMostrar({ novidades: lista, vistas: ["nova"], modulos: ["whatsapp"], agora }))).toEqual(["outra"]);
    expect(novidadesParaMostrar({ novidades: lista, vistas: ["nova", "outra"], modulos: ["whatsapp"], agora })).toEqual([]);
  });

  it("sem o módulo liberado, não aparece", () => {
    expect(ids(novidadesParaMostrar({ novidades: lista, vistas: [], modulos: ["emails"], agora }))).toEqual(["outra"]);
  });

  it("passado o prazo (meia-noite em Brasília), não aparece mais", () => {
    expect(ids(novidadesParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora: new Date("2026-12-08T23:59:00-03:00") }))).toEqual(["nova", "outra"]);
    expect(ids(novidadesParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora: new Date("2026-12-09T00:00:00-03:00") }))).toEqual(["outra"]);
  });

  it("o botão Novidades mostra todas as que estão no ar, também as já vistas", () => {
    expect(ids(novidadesNoAr({ novidades: lista, modulos: ["whatsapp"], agora }))).toEqual(["nova", "outra"]);
    expect(ids(novidadesNoAr({ novidades: lista, modulos: [], agora: new Date("2026-12-10T12:00:00-03:00") }))).toEqual(["outra"]);
    expect(novidadesNoAr({ novidades: lista, modulos: ["whatsapp"], agora: new Date("2026-12-20T00:00:00-03:00") })).toEqual([]);
  });

  it("a só de computador fica de fora no celular", () => {
    const comPc: Novidade[] = [{ ...base, id: "mouse", ate: "2026-12-20T00:00:00-03:00", soComputador: true }, ...lista];
    expect(ids(paraEsteAparelho(comPc, true))).toEqual(["mouse", "nova", "outra"]);
    expect(ids(paraEsteAparelho(comPc, false))).toEqual(["nova", "outra"]);
  });

  it("as novidades do Omni têm id que o banco aceita, prazo válido e imagem em public/novidades", () => {
    for (const n of NOVIDADES) {
      expect(n.id).toMatch(/^[a-z0-9-]{1,60}$/);
      expect(Number.isNaN(Date.parse(n.ate))).toBe(false);
      expect(n.imagem.src).toMatch(/^\/novidades\/[a-z0-9-]+\.(gif|png|webp|jpg)$/);
      expect(existsSync(new URL(`../../public${n.imagem.src}`, import.meta.url))).toBe(true);
    }
    expect(new Set(NOVIDADES.map((n) => n.id)).size).toBe(NOVIDADES.length);
  });
});
