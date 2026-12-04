import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { NOVIDADES, novidadeParaMostrar, type Novidade } from "./novidades.ts";

const base = { titulo: "T", texto: "x", imagem: { src: "/novidades/a.gif", largura: 1, altura: 1, alt: "a" } };
const lista: Novidade[] = [
  { ...base, id: "nova", ate: "2026-12-09T00:00:00-03:00", modulo: "whatsapp" },
  { ...base, id: "outra", ate: "2026-12-20T00:00:00-03:00" },
];
const agora = new Date("2026-12-05T12:00:00-03:00");

describe("aviso de novidade", () => {
  it("mostra a primeira no prazo que a pessoa ainda não viu", () => {
    expect(novidadeParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora })?.id).toBe("nova");
    expect(novidadeParaMostrar({ novidades: lista, vistas: ["nova"], modulos: ["whatsapp"], agora })?.id).toBe("outra");
    expect(novidadeParaMostrar({ novidades: lista, vistas: ["nova", "outra"], modulos: ["whatsapp"], agora })).toBeNull();
  });

  it("sem o módulo liberado, não aparece", () => {
    expect(novidadeParaMostrar({ novidades: lista, vistas: [], modulos: ["emails"], agora })?.id).toBe("outra");
  });

  it("passado o prazo (meia-noite em Brasília), não aparece mais", () => {
    expect(novidadeParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora: new Date("2026-12-08T23:59:00-03:00") })?.id).toBe("nova");
    expect(novidadeParaMostrar({ novidades: lista, vistas: [], modulos: ["whatsapp"], agora: new Date("2026-12-09T00:00:00-03:00") })?.id).toBe("outra");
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
