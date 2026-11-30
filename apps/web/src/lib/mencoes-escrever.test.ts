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
    expect(consultaDeMencao("Bom dia @ana ")).toBeNull();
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
});
