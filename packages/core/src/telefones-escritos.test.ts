import { describe, expect, it } from "vitest";

import { dddDoTelefone, telefoneDigitado, telefonesEscritos } from "./telefones-escritos.ts";

/** Cada telefone achado: o trecho do texto e o número completo. */
const achados = (texto: string, dddPadrao?: string | null) =>
  telefonesEscritos(texto, { dddPadrao }).map((t) => [texto.slice(t.inicio, t.fim), t.telefone]);
/** O número completo de um texto que é só o telefone. */
const so = (texto: string, dddPadrao?: string) => {
  const r = telefonesEscritos(texto, { dddPadrao });
  return r.length === 1 && r[0]!.inicio === 0 && r[0]!.fim === texto.length ? r[0]!.telefone : r.map((t) => texto.slice(t.inicio, t.fim));
};

describe("telefonesEscritos", () => {
  it("com o DDI do Brasil, de vários jeitos", () => {
    for (const t of [
      "+55 47 99999-0000",
      "+55 (47) 99999-0000",
      "+55 (47) 9 9999-0000",
      "+55 47 9 9999 0000",
      "+5547999990000",
      "+55-47-99999-0000",
      "+55.47.99999.0000",
      "(+55) 47 99999-0000",
      "+55 047 99999-0000",
      "55 47 99999-0000",
      "55 (47) 99999-0000",
      "5547999990000",
      "0055 47 99999-0000",
      "0055 (47) 99999-0000",
    ])
      expect(so(t), t).toBe("5547999990000");
  });

  it("só com o DDD, é do Brasil", () => {
    for (const t of [
      "(47) 99999-0000",
      "(47)99999-0000",
      "( 47 ) 99999 - 0000",
      "47 99999-0000",
      "47 9 9999-0000",
      "47 9.9999.0000",
      "47-99999-0000",
      "47.99999.0000",
      "4799999-0000",
      "47999990000",
      "(047) 99999-0000",
      "047 99999-0000",
      "047999990000",
      "0xx47 99999-0000",
      "0XX (47) 99999-0000",
      "(0xx47) 99999-0000",
      "0 xx 47 99999-0000",
      "0 21 47 99999-0000",
      "015 (47) 99999-0000",
      "47 99999–0000", // travessão
      "47 99999‑0000", // espaço que não quebra e hífen que não quebra
    ])
      expect(so(t), t).toBe("5547999990000");
  });

  it("fixo e celular antigo, formatados", () => {
    expect(so("(47) 3333-4444")).toBe("554733334444");
    expect(so("47 3333 4444")).toBe("554733334444");
    expect(so("+55 11 3333-4444")).toBe("551133334444");
    expect(so("(47) 9999-0000")).toBe("554799990000");
    expect(so("554799990000")).toBe("554799990000"); // como o WhatsApp manda o número antigo
  });

  it("número copiado do WhatsApp, com os caracteres invisíveis em volta", () => {
    expect(achados("Fala com ‪+55 47 99999-0000‬, ele resolve")).toEqual([["+55 47 99999-0000", "5547999990000"]]);
    expect(achados("⁦(47) 99999-0000⁩")).toEqual([["(47) 99999-0000", "5547999990000"]]);
  });

  it("de outros países, com + ou 00", () => {
    expect(so("+1 (555) 234-5678")).toBe("15552345678");
    expect(so("+1 555 234 5678")).toBe("15552345678");
    expect(so("+351 912 345 678")).toBe("351912345678");
    expect(so("+44 20 7946 0958")).toBe("442079460958");
    expect(so("+54 9 11 1234-5678")).toBe("5491112345678");
    expect(so("00351 912 345 678")).toBe("351912345678");
    expect(so("+598 99 123 456")).toBe("59899123456");
  });

  it("sem DDD: o de quem escreveu, só celular formatado", () => {
    expect(so("99999-0000", "11")).toBe("5511999990000");
    expect(so("9 9999-0000", "47")).toBe("5547999990000");
    expect(so("99999 0000", "47")).toBe("5547999990000");
    expect(achados("99999-0000")).toEqual([]); // sem saber o DDD
    expect(achados("999990000", "47")).toEqual([]); // corrido
    expect(achados("3333-4444", "47")).toEqual([]); // fixo sem DDD
    expect(achados("9999-0000", "47")).toEqual([]);
  });

  it("no meio do texto, com pontuação, negrito e itálico do WhatsApp", () => {
    expect(achados("Meu cel é (47) 99999-0000.")).toEqual([["(47) 99999-0000", "5547999990000"]]);
    expect(achados("Tel: 47 99999-0000; fixo: 47 3333-4444!")).toEqual([
      ["47 99999-0000", "5547999990000"],
      ["47 3333-4444", "554733334444"],
    ]);
    expect(achados("*47 99999-0000*")).toEqual([["47 99999-0000", "5547999990000"]]);
    expect(achados("_+55 47 99999-0000_")).toEqual([["+55 47 99999-0000", "5547999990000"]]);
    expect(achados("(ligue 47 99999-0000)")).toEqual([["47 99999-0000", "5547999990000"]]);
    expect(achados("(47 99999-0000)")).toEqual([["47 99999-0000", "5547999990000"]]);
    expect(achados("tel:+5547999990000")).toEqual([["+5547999990000", "5547999990000"]]);
    expect(achados("Ligar 47 99999-0000\nou 47 98888-7777")).toEqual([
      ["47 99999-0000", "5547999990000"],
      ["47 98888-7777", "5547988887777"],
    ]);
  });

  it("dois números lado a lado", () => {
    expect(achados("47 3333-4444 47 99999-0000")).toEqual([
      ["47 3333-4444", "554733334444"],
      ["47 99999-0000", "5547999990000"],
    ]);
    expect(achados("(47) 3333-4444 / 99999-0000", "47")).toEqual([
      ["(47) 3333-4444", "554733334444"],
      ["99999-0000", "5547999990000"],
    ]);
    expect(achados("47 3333-4444/47 99999-0000")).toEqual([
      ["47 3333-4444", "554733334444"],
      ["47 99999-0000", "5547999990000"],
    ]);
    expect(achados("Fones: 47 3333-4444,47 99999-0000")).toEqual([
      ["47 3333-4444", "554733334444"],
      ["47 99999-0000", "5547999990000"],
    ]);
    expect(achados("Missão 2614 47 99999-0000")).toEqual([["47 99999-0000", "5547999990000"]]);
    expect(telefonesEscritos("47 99999-0000 ".repeat(50))).toHaveLength(50);
  });

  it("o que não é telefone fica de fora", () => {
    for (const t of [
      "CPF 479.999.999-00",
      "CPF: 47999999900",
      "cpf 47999999900",
      "Pedido 47999990000",
      "Pedido nº 47999990000",
      "NF-e 47999990000",
      "CNPJ 12.345.678/0001-90",
      "CEP 88301-000",
      "R$ 1.234.567,89",
      "R$ 47 999,00",
      "Data 09/12/2026 às 14:30",
      "09.12.2026",
      "versão 2026.12.09",
      "192.168.0.1",
      "1 2 3 4 5 6 7 8 9 10 11",
      "4733334444", // fixo corrido
      "1234567890123456",
      "abc47999990000",
      "#47999990000",
      "ana@47999990000.com",
      "47 99999-0000kg",
      "47 99999-0000.5",
      "0800 123 4567",
      "0300 789 1234",
      "+5 kg",
      "+55 12",
      "12 3",
      "9 de 12",
      "1/2",
      "Pedido 4799-9990000",
    ])
      expect(achados(t, "47"), t).toEqual([]);
  });
});

describe("telefoneDigitado", () => {
  it("sem DDI é do Brasil; + e 00, de qualquer país; 0 na frente, discagem nacional", () => {
    expect(telefoneDigitado("47 99999-0000")).toBe("5547999990000");
    expect(telefoneDigitado("(47) 3333-4444")).toBe("554733334444");
    expect(telefoneDigitado("+55 47 99999-0000")).toBe("5547999990000");
    expect(telefoneDigitado("5547999990000")).toBe("5547999990000");
    expect(telefoneDigitado("+1 (555) 234-5678")).toBe("15552345678");
    expect(telefoneDigitado("00351 912 345 678")).toBe("351912345678");
    expect(telefoneDigitado("047 99999-0000")).toBe("5547999990000");
    expect(telefoneDigitado("0xx47 99999-0000")).toBe("5547999990000");
    expect(telefoneDigitado("0 21 47 99999-0000")).toBe("5547999990000");
    expect(telefoneDigitado("‪+55 47 99999-0000‬")).toBe("5547999990000");
    expect(telefoneDigitado("351912345678")).toBe("351912345678"); // guardado com o DDI
    expect(telefoneDigitado("99999-0000")).toBeNull();
    expect(telefoneDigitado("")).toBeNull();
    expect(telefoneDigitado("+12")).toBeNull();
  });
});

describe("dddDoTelefone", () => {
  it("só do Brasil", () => {
    expect(dddDoTelefone("5547999990000")).toBe("47");
    expect(dddDoTelefone("554733334444")).toBe("47");
    expect(dddDoTelefone("15552345678")).toBeNull();
    expect(dddDoTelefone(null)).toBeNull();
  });
});
