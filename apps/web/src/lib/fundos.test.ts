import { describe, expect, it } from "vitest";

import { camadaDoDesenho } from "./fundos-desenhos.ts";
import { DESENHOS_DE_SETOR, DESENHOS_LIVRES, desenhosDoSetor, fundoPadrao, fundoPermitido, lerFundo, NOME_DO_DESENHO } from "./fundos.ts";

describe("fundo das conversas por setor", () => {
  it("cada perfil de setor tem o seu desenho como padrão; os outros, Pontos", () => {
    expect(fundoPadrao(["vendas"])).toBe("padrao|vendas");
    expect(fundoPadrao(["supervisor"])).toBe("padrao|tubulacao");
    expect(fundoPadrao(["operacao"])).toBe("padrao|tubulacao");
    expect(fundoPadrao(["lider_projetos"])).toBe("padrao|planejamento");
    expect(fundoPadrao(["diretoria"])).toBe("padrao|administrativo");
    expect(fundoPadrao(["admin", "gerente", "marketing"])).toBe("padrao|pontos");
    expect(fundoPadrao([])).toBe("padrao|pontos");
  });

  it("com mais de um setor: vê todos, e o padrão segue a ordem (diretoria, líder, vendas, operação)", () => {
    expect(desenhosDoSetor(["operacao", "vendas", "admin"])).toEqual(["vendas", "tubulacao"]);
    expect(fundoPadrao(["operacao", "vendas"])).toBe("padrao|vendas");
    expect(fundoPadrao(["vendas", "diretoria"])).toBe("padrao|administrativo");
    expect(desenhosDoSetor(["supervisor", "operacao"])).toEqual(["tubulacao"]);
  });

  it("desenho de setor só para quem tem o perfil; os minimalistas e a imagem para todos", () => {
    expect(fundoPermitido("padrao|vendas", ["vendas"])).toBe(true);
    expect(fundoPermitido("padrao|vendas", ["operacao"])).toBe(false);
    expect(fundoPermitido("areia|malha", [])).toBe(true);
    expect(fundoPermitido("#1a2b3c|constelacao", [])).toBe(true);
    expect(fundoPermitido("imagem|0b8f8c3e-6f4d-4a39-9f43-0c1b2d3e4f50", [])).toBe(true);
    expect(fundoPermitido("roxo|pontos", [])).toBe(false);
    expect(fundoPermitido("padrao|nada", [])).toBe(false);
  });

  it("lê desenho e imagem; recusa o resto", () => {
    expect(lerFundo("menta|cruzes")).toEqual({ tipo: "desenho", cor: "menta", desenho: "cruzes" });
    expect(lerFundo("imagem|0b8f8c3e-6f4d-4a39-9f43-0c1b2d3e4f50")).toEqual({ tipo: "imagem", id: "0b8f8c3e-6f4d-4a39-9f43-0c1b2d3e4f50" });
    expect(lerFundo("imagem|x")).toBeNull();
    expect(lerFundo("menta|cruzes|x")).toBeNull();
    expect(lerFundo("#ABCDEF|pontos")).toBeNull();
    expect(lerFundo(null)).toBeNull();
  });

  it("todo desenho tem nome e CSS (claro e escuro); só o liso não tem", () => {
    for (const d of [...DESENHOS_LIVRES, ...DESENHOS_DE_SETOR.map((x) => x.desenho)]) {
      expect(NOME_DO_DESENHO[d]).toBeTruthy();
      const c = camadaDoDesenho(d);
      if (d === "nenhum") {
        expect(c).toBeNull();
        continue;
      }
      expect(c?.claro).toBeTruthy();
      expect(c?.escuro).toBeTruthy();
      expect(c?.tamanho).toMatch(/px|auto/);
    }
  });

  it("os desenhos em SVG têm versão clara e escura, com o traço do tema, e o SVG é bem formado", () => {
    for (const d of ["tubulacao", "vendas", "administrativo", "planejamento", "constelacao", "gotas", "cruzes"] as const) {
      const c = camadaDoDesenho(d)!;
      expect(c.claro).not.toBe(c.escuro);
      const svg = decodeURIComponent(c.claro.match(/^url\("data:image\/svg\+xml,(.*)"\)$/)![1]!);
      expect(svg.startsWith("<svg xmlns='http://www.w3.org/2000/svg'")).toBe(true);
      expect(svg).toContain("rgba(0,0,0,");
      expect(decodeURIComponent(c.escuro)).toContain("rgba(255,255,255,");
      // Aspas duplas dentro do SVG quebrariam o url("...").
      expect(svg).not.toContain('"');
      // Tags abertas e fechadas batem (sem parser de XML no teste).
      const abertas = (svg.match(/<(?!\/)[a-z]+[^>]*[^/]>/g) ?? []).length;
      const fechadas = (svg.match(/<\/[a-z]+>/g) ?? []).length;
      expect(abertas).toBe(fechadas);
    }
  });
});
