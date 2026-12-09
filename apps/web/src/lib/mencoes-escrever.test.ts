import { describe, expect, it } from "vitest";

import { consultaDeMencao, filtrarParaMarcar, inserirMencao, textoParaEnviar } from "./mencoes-escrever.ts";

const lista = [
  { jid: "5547900000011@s.whatsapp.net", nome: "Ana Paula", telefone: "5547900000011" },
  { jid: "5547900000012@s.whatsapp.net", nome: "Bruno Ávila", telefone: "5547900000012" },
  { jid: "123456789012345@lid", nome: "+55 47 90000-0013", perfil: "Carla", telefone: null },
  { jid: "5547900000014@s.whatsapp.net", nome: "Ana", telefone: "5547900000014" },
];

describe("marcar pessoas ao escrever", () => {
  it("só abre depois de um @ que começa palavra", () => {
    expect(consultaDeMencao("Bom dia @an")).toBe("an");
    expect(consultaDeMencao("@")).toBe("");
    expect(consultaDeMencao("email@exemplo")).toBeNull();
  });

  it("continua com o nome completo (até 4 palavras), como no WhatsApp, e fecha em dois espaços ou quebra de linha", () => {
    expect(consultaDeMencao("Bom dia @ana ")).toBe("ana ");
    expect(consultaDeMencao("Bom dia @Ana Pa")).toBe("Ana Pa");
    expect(consultaDeMencao("@Maria da Silva Souza")).toBe("Maria da Silva Souza");
    expect(consultaDeMencao("@um dois tres quatro cinco")).toBeNull();
    expect(consultaDeMencao("Bom dia @ana  ")).toBeNull();
    expect(consultaDeMencao("Bom dia @ana\nok")).toBeNull();
    expect(consultaDeMencao(`@${"a".repeat(41)}`)).toBeNull();
    // Depois de um nome já escolhido, o que se escreve é o resto da frase.
    expect(consultaDeMencao("Oi @Ana Paula ", ["@Ana Paula"])).toBeNull();
    expect(consultaDeMencao("Oi @Ana Paula, tudo", ["@Ana Paula"])).toBe("Ana Paula, tudo");
    expect(consultaDeMencao("Oi @Ana Paula tudo", ["@Ana Paula"])).toBeNull();
    expect(consultaDeMencao("Oi @Ana Pa", ["@Ana"])).toBeNull();
    expect(consultaDeMencao("Oi @Ana Pa", ["@Bruno Ávila"])).toBe("Ana Pa");
  });

  it("o nome com espaço filtra a lista pelo nome inteiro", () => {
    expect(filtrarParaMarcar(lista, "ana p").map((p) => p.nome)).toEqual(["Ana Paula"]);
    expect(filtrarParaMarcar(lista, "Bruno Avila ").map((p) => p.nome)).toEqual(["Bruno Ávila"]);
    expect(filtrarParaMarcar(lista, "ana paula tudo")).toEqual([]);
  });

  it("acha por nome (sem acento), nome de perfil e número", () => {
    expect(filtrarParaMarcar(lista, "ana").map((p) => p.nome)).toEqual(["Ana", "Ana Paula"]);
    expect(filtrarParaMarcar(lista, "avila").map((p) => p.nome)).toEqual(["Bruno Ávila"]);
    expect(filtrarParaMarcar(lista, "carla").map((p) => p.jid)).toEqual(["123456789012345@lid"]);
    expect(filtrarParaMarcar(lista, "0012").map((p) => p.nome)).toEqual(["Bruno Ávila"]);
    expect(filtrarParaMarcar(lista, "")).toHaveLength(4);
  });

  it("insere o nome no lugar do @ e, ao enviar, troca pelo número de quem continua marcado", () => {
    const r = inserirMencao("Oi @an tudo bem?", 6, "Ana Paula");
    expect(r).toEqual({ texto: "Oi @Ana Paula  tudo bem?", cursor: 14, rotulo: "@Ana Paula" });
    const final = textoParaEnviar("Oi @Ana Paula e @Ana, e @Carla", [
      { rotulo: "@Ana", jid: "5547900000014@s.whatsapp.net" },
      { rotulo: "@Ana Paula", jid: "5547900000011@s.whatsapp.net" },
      { rotulo: "@Bruno Ávila", jid: "5547900000012@s.whatsapp.net" }, // apagado do texto: não marca
    ]);
    expect(final).toEqual({ texto: "Oi @5547900000011 e @5547900000014, e @Carla", jids: ["5547900000011@s.whatsapp.net", "5547900000014@s.whatsapp.net"], todos: false });
    expect(textoParaEnviar("Oi @Carla", [{ rotulo: "@Carla", jid: "123456789012345@lid" }]).texto).toBe("Oi @123456789012345");
    // "@todos": o texto fica como está e marca o grupo inteiro; apagado do texto, não marca.
    expect(textoParaEnviar("Reunião às 14h @todos", [{ rotulo: "@todos", jid: "todos" }])).toEqual({ texto: "Reunião às 14h @todos", jids: [], todos: true });
    expect(textoParaEnviar("Reunião às 14h", [{ rotulo: "@todos", jid: "todos" }]).todos).toBe(false);
    expect(textoParaEnviar("@todosjuntos", [{ rotulo: "@todos", jid: "todos" }]).todos).toBe(false);
  });

  it("escolher na lista com o nome já digitado por inteiro troca o trecho todo", () => {
    expect(inserirMencao("Oi @Ana Pau", 11, "Ana Paula")).toEqual({ texto: "Oi @Ana Paula ", cursor: 14, rotulo: "@Ana Paula" });
  });

  it('"@Nome" escrito à mão marca quem tem esse nome no grupo (agenda ou perfil, sem maiúsculas nem acentos)', () => {
    expect(textoParaEnviar("@bruno avila, confere?", [], lista)).toEqual({ texto: "@5547900000012, confere?", jids: ["5547900000012@s.whatsapp.net"], todos: false });
    // O nome mais longo vale ("@Ana Paula" não é "@Ana"); o de perfil também; quem foi escolhido na lista continua.
    expect(textoParaEnviar("Oi @Ana Paula e @Ana. @Carla!", [{ rotulo: "@Bruno Ávila", jid: "5547900000012@s.whatsapp.net" }], lista)).toEqual({
      texto: "Oi @5547900000011 e @5547900000014. @123456789012345!",
      jids: ["5547900000011@s.whatsapp.net", "5547900000014@s.whatsapp.net", "123456789012345@lid"],
      todos: false,
    });
    expect(textoParaEnviar("@Bruno Ávila e @Bruno Ávila de novo", [{ rotulo: "@Bruno Ávila", jid: "5547900000012@s.whatsapp.net" }], lista)).toEqual({
      texto: "@5547900000012 e @5547900000012 de novo",
      jids: ["5547900000012@s.whatsapp.net"],
      todos: false,
    });
  });

  it("à mão, não marca o que não é exatamente um nome do grupo", () => {
    const igual = (texto: string) => expect(textoParaEnviar(texto, [], lista)).toEqual({ texto, jids: [], todos: false });
    igual("@Anabela chegou"); // começa como "Ana", mas é outro nome
    igual("email@Ana Paula"); // o @ não começa palavra
    igual("@Daniel, tudo bem?"); // ninguém com esse nome
    igual("@+55 47 90000-0013"); // nome que é só o número não vale
    // O mesmo nome para duas pessoas: fica como texto, sem adivinhar.
    const repetido = [...lista, { jid: "5547900000015@s.whatsapp.net", nome: "Bruno Ávila", telefone: "5547900000015" }];
    expect(textoParaEnviar("@Bruno Ávila", [], repetido)).toEqual({ texto: "@Bruno Ávila", jids: [], todos: false });
    // JID que não é de pessoa nunca entra.
    expect(textoParaEnviar("@Grupo", [], [{ jid: "120363000000000001@g.us", nome: "Grupo" }]).jids).toEqual([]);
  });
});
