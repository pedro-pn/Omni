import { describe, expect, it } from "vitest";

import { juntarContatosDoCliente, nomeDoPapel, variantesDoTelefone, type ContatoDoPrisma, type ParticipanteParaContato } from "./contatos-cliente.ts";

const prisma = (contactId: string, extra: Partial<ContatoDoPrisma> = {}): ContatoDoPrisma => ({
  contactId,
  nome: `Pessoa ${contactId}`,
  cargo: null,
  empresa: "Cliente S.A.",
  emails: [],
  telefones: [],
  origem: "pessoa",
  papeis: [],
  ...extra,
});
const participante = (chave: string, extra: Partial<ParticipanteParaContato> = {}): ParticipanteParaContato => ({
  chave,
  nome: null,
  cargo: null,
  empresa: null,
  email: null,
  telefone: null,
  lado: "cliente",
  setor: false,
  oculto: false,
  origens: ["remetente"],
  ...extra,
});

describe("contatos do cliente na missão", () => {
  it("junta o mesmo contato citado várias vezes, com os papéis e as origens em ordem", () => {
    const r = juntarContatosDoCliente({
      prisma: [
        prisma("k1", { origem: "participante", emails: ["Ana@Cliente.example"], telefones: ["+5547999990001"] }),
        prisma("k1", { origem: "pessoa", papeis: ["decision_maker", "unknown", "buyer"] }),
        prisma("k1", { origem: "oportunidade", cargo: "Compras" }),
      ],
      participantes: [],
    });
    expect(r).toEqual([
      {
        chave: "prisma:k1",
        nome: "Pessoa k1",
        cargo: "Compras",
        empresa: "Cliente S.A.",
        papeis: ["Comprador", "Decisor"],
        telefones: ["5547999990001"],
        emails: ["ana@cliente.example"],
        prismaIds: ["k1"],
        origens: ["oportunidade", "pessoa", "participante"],
        setor: false,
      },
    ]);
  });

  it("junta pelo e-mail ou pelo telefone (o 9 que o WhatsApp manda sem), nunca pelo nome", () => {
    const r = juntarContatosDoCliente({
      prisma: [prisma("k1", { nome: "Ana Souza", emails: ["ana@cliente.example"], telefones: ["+5547999990001"] }), prisma("k2", { nome: "Ana Souza" })],
      participantes: [
        // WhatsApp sem o 9 e lado ainda a definir: o Prisma diz que é do cliente.
        participante("wa:554799990001@s.whatsapp.net", { telefone: "554799990001", lado: "a_definir", origens: ["whatsapp"], nome: "Ana" }),
        participante("email:ana@cliente.example", { email: "ANA@cliente.example", cargo: "Engenheira" }),
      ],
    });
    expect(r.map((c) => [c.chave, c.origens, c.cargo])).toEqual([
      ["prisma:k1", ["pessoa", "emails", "whatsapp"], "Engenheira"],
      ["prisma:k2", ["pessoa"], null],
    ]);
  });

  it("participante enviado ao Prisma junta pelo id do contato", () => {
    const r = juntarContatosDoCliente({
      prisma: [prisma("k7", { origem: "participante" })],
      participantes: [participante("wa:5547977776666@s.whatsapp.net", { telefone: "5547977776666", origens: ["whatsapp"], prismaId: "k7" })],
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ chave: "prisma:k7", telefones: ["5547977776666"], origens: ["participante", "whatsapp"] });
  });

  it("participante só entra sozinho se for do cliente; Filtrovali e ocultos nunca", () => {
    const r = juntarContatosDoCliente({
      prisma: [],
      participantes: [
        participante("email:joao@cliente.example", { nome: "João", email: "joao@cliente.example" }),
        participante("email:compras@cliente.example", { email: "compras@cliente.example", setor: true }),
        participante("email:x@terceiro.example", { email: "x@terceiro.example", lado: "terceiro" }),
        participante("wa:5547988887777@s.whatsapp.net", { telefone: "5547988887777", lado: "a_definir", origens: ["whatsapp"] }),
        participante("email:eu@filtrovali.com.br", { email: "eu@filtrovali.com.br", lado: "filtrovali" }),
        participante("email:oculto@cliente.example", { email: "oculto@cliente.example", oculto: true }),
      ],
    });
    expect(r.map((c) => [c.chave, c.setor])).toEqual([
      ["email:joao@cliente.example", false],
      ["email:compras@cliente.example", true],
    ]);
  });

  it("pessoas do Prisma primeiro, depois pelo nome; setor por último", () => {
    const r = juntarContatosDoCliente({
      prisma: [prisma("k1", { nome: "Zélia" })],
      participantes: [participante("email:a@c.example", { nome: "Bruno", email: "a@c.example" }), participante("email:b@c.example", { nome: "Álvaro", email: "b@c.example" })],
    });
    expect(r.map((c) => c.nome)).toEqual(["Zélia", "Álvaro", "Bruno"]);
  });

  it("papéis e variantes do telefone", () => {
    expect(nomeDoPapel("contract_manager")).toBe("Gestor do contrato");
    expect(nomeDoPapel("unknown")).toBeNull();
    expect(variantesDoTelefone("5547999990001")).toEqual(["5547999990001", "554799990001"]);
    expect(variantesDoTelefone("554733330001")).toEqual(["554733330001"]);
    expect(variantesDoTelefone("14155550100")).toEqual(["14155550100"]);
  });
});
