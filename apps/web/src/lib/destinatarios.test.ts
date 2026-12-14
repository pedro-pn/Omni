import { describe, expect, it } from "vitest";

import { enderecosNoCampo, escolherNoCampo, juntarDestinatarios, sugerirDestinatarios, trechoNoCursor } from "./destinatarios.ts";

const empresa = [
  { email: "ana.lima@empresa.com.br", nome: "Ana Lima", grupo: false, cargo: "Compras", ativa: true },
  { email: "joao@empresa.com.br", nome: "João Souza", grupo: false, cargo: null, ativa: true },
  { email: "joana@empresa.com.br", nome: "Joana Prado", grupo: false, cargo: null, ativa: false },
  { email: "comercial@empresa.com.br", nome: "Comercial", grupo: false, cargo: null, ativa: false },
  { email: "todos@empresa.com.br", nome: "Todos da empresa", grupo: true, cargo: null, ativa: true },
];
const enviados = [
  { email: "Jorge@Cliente.com", nome: "Jorge (Cliente)", vezes: 1 },
  { email: "joao@empresa.com.br", nome: "joao", vezes: 3 },
  { email: "compras@cliente.com", nome: null, vezes: 7 },
];

describe("sugestões de destinatários (como o Outlook)", () => {
  it("junta as fontes num registro por endereço: nome da lista da empresa, origem mais forte", () => {
    const todos = juntarDestinatarios({ enviados, empresa }, ["compras@cliente.com", "Novo@Cliente.com", "não é e-mail"]);
    expect(todos.find((d) => d.email === "joao@empresa.com.br")).toEqual({ email: "joao@empresa.com.br", nome: "João Souza", origem: "enviado", grupo: false, cargo: null, ativa: true, vezes: 3 });
    expect(todos.find((d) => d.email === "jorge@cliente.com")).toMatchObject({ origem: "enviado", nome: "Jorge (Cliente)" });
    expect(todos.find((d) => d.email === "novo@cliente.com")).toMatchObject({ origem: "missao", vezes: 0 });
    expect(todos.find((d) => d.email === "compras@cliente.com")).toMatchObject({ origem: "enviado", vezes: 7 });
    expect(todos.some((d) => d.email.includes("não"))).toBe(false);
  });

  it("quem já recebeu e-mail vem antes da lista da empresa; sem acento e por palavra; ativas antes", () => {
    const todos = juntarDestinatarios({ enviados, empresa });
    expect(sugerirDestinatarios(todos, "jo").map((d) => d.email)).toEqual(["joao@empresa.com.br", "jorge@cliente.com", "joana@empresa.com.br"]);
    expect(sugerirDestinatarios(todos, "JOÃO").map((d) => d.email)).toEqual(["joao@empresa.com.br"]);
    expect(sugerirDestinatarios(todos, "ana li").map((d) => d.email)).toEqual(["ana.lima@empresa.com.br"]);
    expect(sugerirDestinatarios(todos, "lima").map((d) => d.email)).toEqual(["ana.lima@empresa.com.br"]);
    expect(sugerirDestinatarios(todos, "comp").map((d) => d.email)).toEqual(["compras@cliente.com"]);
    expect(sugerirDestinatarios(todos, "todos")[0]).toMatchObject({ grupo: true });
    expect(sugerirDestinatarios(todos, "@empresa")).toEqual([]);
    expect(sugerirDestinatarios(todos, "  ")).toEqual([]);
    expect(sugerirDestinatarios(todos, "j", new Set(), 2)).toHaveLength(2);
  });

  it("não repete o que já está no campo", () => {
    const todos = juntarDestinatarios({ enviados, empresa });
    const valor = "joao@empresa.com.br, jo";
    const t = trechoNoCursor(valor, valor.length);
    expect(sugerirDestinatarios(todos, t.termo, enderecosNoCampo(valor, t)).map((d) => d.email)).toEqual(["jorge@cliente.com", "joana@empresa.com.br"]);
  });

  it("trecho no cursor e a escolha no lugar dele", () => {
    expect(trechoNoCursor("ana", 3)).toEqual({ inicio: 0, fim: 3, termo: "ana" });
    expect(trechoNoCursor("a@b.com; jo", 11)).toEqual({ inicio: 8, fim: 11, termo: "jo" });
    // Cursor no meio do campo: o trecho vai até a próxima vírgula.
    const valor = "a@b.com, jo, c@d.com";
    const t = trechoNoCursor(valor, 11);
    expect(t).toEqual({ inicio: 8, fim: 11, termo: "jo" });
    expect(escolherNoCampo(valor, t, "joao@empresa.com.br")).toEqual({ valor: "a@b.com, joao@empresa.com.br, c@d.com", cursor: 30 });
    expect(escolherNoCampo("jo", trechoNoCursor("jo", 2), "joao@empresa.com.br")).toEqual({ valor: "joao@empresa.com.br, ", cursor: 21 });
    expect(enderecosNoCampo("Ana <ana@x.com>, b@y.com, jo", { inicio: 25, fim: 28 })).toEqual(new Set(["ana", "ana@x.com", "b@y.com"]));
  });
});
