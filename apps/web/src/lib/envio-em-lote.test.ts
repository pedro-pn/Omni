import { describe, expect, it } from "vitest";

import { enviarEmLote, problemaDoLote } from "./envio-em-lote.ts";

describe("envio para vários contatos", () => {
  it("um de cada vez, com pausa entre eles; com arquivos, o texto é a legenda do primeiro", async () => {
    const feito: string[] = [];
    const estados: string[] = [];
    const r = await enviarEmLote({
      chatIds: ["a", "b", "a"],
      texto: "  Segue o relatório  ",
      arquivos: ["r.pdf", "foto.jpg"],
      enviarTexto: async () => feito.push("texto"),
      enviarArquivo: async (chat, arquivo, legenda) => feito.push(`${chat}:${arquivo}:${legenda}`),
      pausa: async () => void feito.push("pausa"),
      aoMudar: (i, e) => estados.push(`${i}${e}`),
    });
    expect(r).toEqual({ enviados: 2, falhas: 0 });
    expect(feito).toEqual(["a:r.pdf:Segue o relatório", "a:foto.jpg:", "pausa", "b:r.pdf:Segue o relatório", "b:foto.jpg:"]);
    expect(estados).toEqual(["0enviando", "0enviado", "1enviando", "1enviado"]);
  });

  it("só texto; a falha de um não para os outros", async () => {
    const estados: string[] = [];
    const r = await enviarEmLote({
      chatIds: ["a", "b", "c"],
      texto: "Bom dia",
      arquivos: [],
      enviarTexto: async (chat) => {
        if (chat === "b") throw new Error("O WhatsApp não aceitou.");
      },
      enviarArquivo: async () => {},
      pausa: async () => {},
      aoMudar: (i, e, erro) => estados.push(`${i}${e}${erro ? `:${erro}` : ""}`),
    });
    expect(r).toEqual({ enviados: 2, falhas: 1 });
    expect(estados).toContain("1falhou:O WhatsApp não aceitou.");
  });

  it("limites: até 5 contatos e 5 arquivos, e algo para mandar", async () => {
    expect(problemaDoLote({ chatIds: [], texto: "oi", arquivos: [] })).toMatch(/ao menos um/);
    expect(problemaDoLote({ chatIds: ["1", "2", "3", "4", "5", "6"], texto: "oi", arquivos: [] })).toMatch(/Até 5 contatos/);
    expect(problemaDoLote({ chatIds: ["1"], texto: "", arquivos: [1, 2, 3, 4, 5, 6] })).toMatch(/Até 5 arquivos/);
    expect(problemaDoLote({ chatIds: ["1"], texto: "  ", arquivos: [] })).toMatch(/Escreva/);
    expect(problemaDoLote({ chatIds: ["1"], texto: "", arquivos: [1] })).toBeNull();
    await expect(enviarEmLote({ chatIds: [], texto: "oi", arquivos: [], enviarTexto: async () => {}, enviarArquivo: async () => {} })).rejects.toThrow(/ao menos um/);
  });
});
