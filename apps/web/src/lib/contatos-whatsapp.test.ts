import { describe, expect, it } from "vitest";

import { juntarContatosDoWhatsApp } from "./contatos-whatsapp.ts";

describe("contatos para escolher", () => {
  it("quem vem pelo @lid entra pelo telefone de `outro`; o @lid sozinho fica de fora", () => {
    const r = juntarContatosDoWhatsApp(
      [
        { jid: "5547900000031@s.whatsapp.net", nome: "Bruno", outro: null },
        { jid: "111222333444555@lid", nome: "Erike Perfil", outro: "5547900000032@s.whatsapp.net" },
        { jid: "999888777666555@lid", nome: "Sem número", outro: null },
      ],
      [],
    );
    expect(r.map((c) => [c.nome, c.telefone])).toEqual([
      ["Bruno", "5547900000031"],
      ["Erike Perfil", "5547900000032"],
    ]);
  });

  it("a agenda salva entra mesmo fora da lista da Evolution, e o nome salvo vale mais", () => {
    const r = juntarContatosDoWhatsApp(
      [{ jid: "5547900000032@s.whatsapp.net", nome: "Erike Perfil", outro: null }],
      [
        { jid: "5547900000032@s.whatsapp.net", phone: "5547900000032", nome: "Erike Simas" },
        { jid: "222333444555666@lid", phone: "5547900000033", nome: "Ana Salva" },
        { jid: "333@lid", phone: null, nome: "Sem telefone" },
      ],
    );
    expect(r.map((c) => [c.nome, c.telefone, c.jid])).toEqual([
      ["Ana Salva", "5547900000033", "5547900000033@s.whatsapp.net"],
      ["Erike Simas", "5547900000032", "5547900000032@s.whatsapp.net"],
    ]);
  });

  it("um contato só por telefone, sem nome ficam por último", () => {
    const r = juntarContatosDoWhatsApp(
      [
        { jid: "5547900000040@s.whatsapp.net", nome: null, outro: null },
        { jid: "121212121212121@lid", nome: "Carla", outro: "5547900000040@s.whatsapp.net" },
        { jid: "5547900000041@s.whatsapp.net", nome: null, outro: null },
      ],
      [],
    );
    expect(r.map((c) => [c.nome, c.telefone])).toEqual([
      ["Carla", "5547900000040"],
      [null, "5547900000041"],
    ]);
  });
});
