import { describe, expect, it } from "vitest";

import { lerEscolha, SOM_PADRAO, SONS } from "./som.ts";

describe("som de notificação", () => {
  it("a escolha guardada vale só se for conhecida; senão, o padrão", () => {
    expect(lerEscolha("gota")).toBe("gota");
    expect(lerEscolha("nenhum")).toBe("nenhum");
    expect(lerEscolha(null)).toBe(SOM_PADRAO);
    expect(lerEscolha("inventado")).toBe(SOM_PADRAO);
  });
  it("o padrão está na lista e cada som tem nome", () => {
    expect(SONS.map((s) => s.id)).toContain(SOM_PADRAO);
    expect(SONS.every((s) => s.nome && s.descricao)).toBe(true);
  });
});
