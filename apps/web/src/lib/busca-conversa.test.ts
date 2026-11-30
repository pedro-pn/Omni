import { describe, expect, it } from "vitest";

import { diaSP, filtrarMensagens, trechos } from "./busca-conversa.ts";

const m = (texto: string, em: string, deMim = false, autorId: string | null = "5547900000011@s.whatsapp.net", arquivo: string | null = null) => ({ texto, arquivo, em, deMim, autorId });

describe("pesquisar na conversa (histórico do aparelho)", () => {
  const msgs = [
    m("Medição aprovada", "2026-11-28T13:00:00Z"),
    m("medicao enviada", "2026-11-29T02:30:00Z", true, null), // 28/11 23:30 em Brasília
    m("Segue o relatório", "2026-11-30T12:00:00Z", false, "5547900000012@s.whatsapp.net", "RDO 30-11.pdf"),
  ];
  it("texto sem acento nem maiúscula, também no nome do arquivo", () => {
    expect(filtrarMensagens(msgs, { termo: "MEDIÇÃO" }).map((x) => x.texto)).toEqual(["Medição aprovada", "medicao enviada"]);
    expect(filtrarMensagens(msgs, { termo: "rdo 30" }).map((x) => x.texto)).toEqual(["Segue o relatório"]);
    expect(filtrarMensagens(msgs, { termo: "m" })).toEqual([]); // sem filtro de verdade
  });
  it("dias de Brasília e quem mandou", () => {
    expect(diaSP("2026-11-29T02:30:00Z")).toBe("2026-11-28");
    expect(filtrarMensagens(msgs, { termo: "", de: "2026-11-28", ate: "2026-11-28" })).toHaveLength(2);
    expect(filtrarMensagens(msgs, { termo: "", autor: "eu" }).map((x) => x.texto)).toEqual(["medicao enviada"]);
    expect(filtrarMensagens(msgs, { termo: "", autor: "5547900000012@s.whatsapp.net" }).map((x) => x.texto)).toEqual(["Segue o relatório"]);
  });
  it("trechos com o termo marcado, sem perder os acentos do texto", () => {
    expect(trechos("A Medição saiu; medição ok", "medicao")).toEqual([
      { t: "A ", achado: false },
      { t: "Medição", achado: true },
      { t: " saiu; ", achado: false },
      { t: "medição", achado: true },
      { t: " ok", achado: false },
    ]);
  });
});
