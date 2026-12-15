import { LINGUAGENS_DE_CODIGO } from "@omni/core";
import { describe, expect, it } from "vitest";

import { colorirCodigo, type PedacoDeCodigo } from "./colorir-codigo.ts";

const texto = (p: PedacoDeCodigo[]): string => p.map((x) => (typeof x === "string" ? x : texto(x.filhos))).join("");

describe("cores do código", () => {
  it("toda linguagem reconhecida tem cores, e o código sai igual", () => {
    const codigo = 'int a = 1; // "x" <b> & fim\n';
    for (const l of LINGUAGENS_DE_CODIGO) expect(texto(colorirCodigo(codigo, l) ?? []), l).toBe(codigo);
    expect(colorirCodigo("x", "nenhuma")).toBeNull();
  });
  it("palavra da linguagem ganha a classe", () => {
    expect(colorirCodigo("return 0;", "c")![0]).toEqual({ classe: "hljs-keyword", filhos: ["return"] });
  });
});
