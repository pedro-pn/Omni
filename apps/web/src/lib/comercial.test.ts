import { describe, expect, it } from "vitest";

import { consultaDeResposta, corDaEtiqueta, filtrarRespostas, inserirResposta } from "./comercial.ts";

const respostas = [
  { id: "1", atalho: "endereco", mensagem: "Rua Exemplo, 100 - Itajaí" },
  { id: "2", atalho: "horario", mensagem: "Atendemos das 8h às 18h." },
  { id: "3", atalho: "orcamento", mensagem: "Segue o orçamento em anexo." },
];

describe("respostas rápidas e etiquetas", () => {
  it("o / abre a lista no começo ou depois de espaço, não no meio de um endereço", () => {
    expect(consultaDeResposta("/")).toBe("");
    expect(consultaDeResposta("Oi /hor")).toBe("hor");
    expect(consultaDeResposta("https://exemplo.invalid/a")).toBeNull();
    expect(consultaDeResposta("/horario ")).toBeNull();
  });

  it("acha pelo atalho (sem acento) e pelo texto; troca o /atalho pela mensagem", () => {
    expect(filtrarRespostas(respostas, "hor").map((r) => r.id)).toEqual(["2"]);
    expect(filtrarRespostas(respostas, "orça").map((r) => r.id)).toEqual(["3"]);
    expect(filtrarRespostas(respostas, "itajai").map((r) => r.id)).toEqual(["1"]);
    expect(filtrarRespostas(respostas, "")).toHaveLength(3);
    expect(inserirResposta("Oi /hor", 7, "Atendemos das 8h às 18h.")).toEqual({ texto: "Oi Atendemos das 8h às 18h.", cursor: 27 });
  });

  it("cor da etiqueta: a do WhatsApp, e a primeira para valor estranho", () => {
    expect(corDaEtiqueta(1)).toBe("#64c4ff");
    expect(corDaEtiqueta(99)).toBe("#ff9485");
  });
});
