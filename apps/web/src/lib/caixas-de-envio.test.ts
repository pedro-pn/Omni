import { describe, expect, it } from "vitest";

import { caixasDeEnvio } from "./caixas-de-envio.ts";

const EU = "ana.souza@exemplo.invalid";

describe("caixas de envio", () => {
  it("a minha primeiro e as outras da mais usada para a menos, sem diferença de maiúsculas", () => {
    expect(
      caixasDeEnvio(
        [
          { endereco: "compras@exemplo.invalid", nome: "Compras", vezes: 3 },
          { endereco: "Comercial@exemplo.invalid", nome: "Comercial", vezes: 40 },
          { endereco: "comercial@exemplo.invalid", nome: null, vezes: 2 },
          { endereco: EU, nome: "Ana Souza", vezes: 10 },
        ],
        "Ana.Souza@exemplo.invalid",
      ),
    ).toEqual([
      { endereco: EU, nome: "Minha caixa", principal: true },
      { endereco: "comercial@exemplo.invalid", nome: "Comercial", principal: false },
      { endereco: "compras@exemplo.invalid", nome: "Compras", principal: false },
    ]);
  });

  it("quem só envia pela própria caixa não tem o que separar", () => {
    expect(caixasDeEnvio([{ endereco: EU, nome: "Ana Souza", vezes: 10 }], EU)).toEqual([]);
    expect(caixasDeEnvio([], EU)).toEqual([]);
    // O endereço interno do Exchange não é outra caixa.
    expect(caixasDeEnvio([{ endereco: "/o=ExchangeLabs/ou=x/cn=ana@x", nome: "Ana Souza", vezes: 4 }], EU)).toEqual([]);
  });

  it("quem só envia pela caixa do setor também vê a própria", () => {
    expect(caixasDeEnvio([{ endereco: "comercial@exemplo.invalid", nome: "Comercial", vezes: 1 }], EU).map((c) => c.nome)).toEqual(["Minha caixa", "Comercial"]);
  });

  it("nome que não distingue vira o endereço", () => {
    const nomes = caixasDeEnvio(
      [
        { endereco: EU, nome: "Ana Souza", vezes: 10 },
        { endereco: "ana@exemplo.invalid", nome: "ana souza", vezes: 5 },
        { endereco: "a@exemplo.invalid", nome: "Vendas", vezes: 4 },
        { endereco: "b@exemplo.invalid", nome: "Vendas", vezes: 3 },
        { endereco: "c@exemplo.invalid", nome: " ", vezes: 2 },
      ],
      EU,
    ).map((c) => c.nome);
    expect(nomes).toEqual(["Minha caixa", "ana@exemplo.invalid", "a@exemplo.invalid", "b@exemplo.invalid", "c@exemplo.invalid"]);
  });
});
