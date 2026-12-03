import { describe, expect, it } from "vitest";

import { buscarParaLigar, juntarParaLigar, numeroParaLigar } from "./ligar-busca.ts";

// Dados fictícios.
const agenda = [
  { jid: "5547991110001@s.whatsapp.net", lid: "111@lid", phone: "5547991110001", savedName: "João Obra Itajaí" },
  { jid: "5547991110002@s.whatsapp.net", lid: null, phone: null, savedName: "Ana Compras" },
  { jid: "222@lid", lid: "222@lid", phone: null, savedName: "Só pelo lid" },
  { jid: "554791110003@s.whatsapp.net", lid: null, phone: "554791110003", savedName: "Celular antigo" },
];
const conversas = [
  // O nome da conversa é o de perfil; vale o salvo na agenda.
  { jid: "5547991110001@s.whatsapp.net", lid: "111@lid", telefone: "5547991110001", nome: "joao perfil", nomeManual: false, em: "2026-12-01T10:00:00Z" },
  { jid: "5511988880000@s.whatsapp.net", lid: null, telefone: null, nome: "Antônio Cliente", nomeManual: false, em: "2026-12-03T09:00:00Z" },
  { jid: "5511977770000@s.whatsapp.net", lid: null, telefone: "5511977770000", nome: "Dado no Omni", nomeManual: true, em: null },
  { jid: "333@lid", lid: "333@lid", telefone: null, nome: "Sem telefone", nomeManual: false, em: "2026-12-03T10:00:00Z" },
];

describe("busca do campo de ligar", () => {
  const todos = juntarParaLigar(agenda, conversas);

  it("junta conversas e agenda por telefone, com o nome salvo e sem quem não tem telefone", () => {
    expect(todos.map((c) => [c.telefone, c.nome, c.conversa])).toEqual([
      ["5547991110001", "João Obra Itajaí", true],
      ["5511988880000", "Antônio Cliente", true],
      ["5511977770000", "Dado no Omni", true],
      ["5547991110002", "Ana Compras", false],
      ["554791110003", "Celular antigo", false],
    ]);
  });

  it("acha pelo nome sem acento e por palavras em qualquer ordem", () => {
    expect(buscarParaLigar(todos, "joao").map((c) => c.nome)).toEqual(["João Obra Itajaí"]);
    expect(buscarParaLigar(todos, "itajai obra").map((c) => c.nome)).toEqual(["João Obra Itajaí"]);
    expect(buscarParaLigar(todos, "AN").map((c) => c.nome)).toEqual(["Antônio Cliente", "Ana Compras", "Celular antigo"]);
    expect(buscarParaLigar(todos, "a")).toEqual([]);
  });

  it("acha por parte do número, também do celular antigo sem o 9", () => {
    expect(buscarParaLigar(todos, "9888").map((c) => c.nome)).toEqual(["Antônio Cliente"]);
    expect(buscarParaLigar(todos, "47 99111-0003").map((c) => c.nome)).toEqual(["Celular antigo"]);
    expect(buscarParaLigar(todos, "47")).toEqual([]);
  });

  it("conversas primeiro, a mais recente antes; depois a agenda de A a Z", () => {
    expect(buscarParaLigar(todos, "55119").map((c) => c.nome)).toEqual(["Antônio Cliente", "Dado no Omni"]);
    expect(buscarParaLigar(todos, "1110").map((c) => c.nome)).toEqual(["João Obra Itajaí", "Ana Compras", "Celular antigo"]);
  });

  it("número digitado: com DDI do Brasil e no formato do contato conhecido", () => {
    expect(numeroParaLigar("(11) 96666-5555", todos)).toBe("5511966665555");
    expect(numeroParaLigar("+1 415 555 0100", todos)).toBe("14155550100");
    expect(numeroParaLigar("47 99111-0003", todos)).toBe("554791110003");
    expect(numeroParaLigar("47 9999", todos)).toBeNull();
    expect(numeroParaLigar("Ana", todos)).toBeNull();
  });
});
