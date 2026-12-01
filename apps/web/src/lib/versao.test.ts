import { describe, expect, it } from "vitest";

import { haVersaoNova } from "./versao.ts";

describe("aviso de versão nova", () => {
  it("avisa quando o servidor está em outra versão (nova ou a anterior)", () => {
    expect(haVersaoNova("a1b2c3d", "e4f5a6b")).toBe(true);
  });
  it("não avisa na mesma versão", () => {
    expect(haVersaoNova("a1b2c3d", "a1b2c3d")).toBe(false);
  });
  it("sem versão conhecida (desenvolvimento, CI) ou resposta estranha, não avisa", () => {
    expect(haVersaoNova("desconhecida", "e4f5a6b")).toBe(false);
    expect(haVersaoNova("", "e4f5a6b")).toBe(false);
    expect(haVersaoNova("a1b2c3d", "desconhecida")).toBe(false);
    expect(haVersaoNova("a1b2c3d", undefined)).toBe(false);
    expect(haVersaoNova("a1b2c3d", 42)).toBe(false);
    expect(haVersaoNova("a1b2c3d", "")).toBe(false);
  });
});
