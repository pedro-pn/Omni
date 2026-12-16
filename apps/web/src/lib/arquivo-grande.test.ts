import { describe, expect, it } from "vitest";

import { MAX_ARQUIVO_DIRETO, MAX_ARQUIVO_WHATSAPP, MB, parteDoArquivo, partesDoArquivo, porcentagem, vaiEmPartes } from "./arquivo-grande.ts";

describe("arquivo grande pelo WhatsApp", () => {
  it("até 16 MB vai direto; acima, em partes", () => {
    expect(vaiEmPartes(MAX_ARQUIVO_DIRETO)).toBe(false);
    expect(vaiEmPartes(MAX_ARQUIVO_DIRETO + 1)).toBe(true);
  });
  it("partes de 8 MB, a última menor, e continuar de onde parou", () => {
    expect(partesDoArquivo(20 * MB)).toEqual([
      [0, 8 * MB],
      [8 * MB, 16 * MB],
      [16 * MB, 20 * MB],
    ]);
    expect(partesDoArquivo(20 * MB, 8 * MB)).toEqual([
      [8 * MB, 16 * MB],
      [16 * MB, 20 * MB],
    ]);
    expect(partesDoArquivo(500 * MB)).toHaveLength(63);
    expect(partesDoArquivo(0)).toEqual([]);
  });
  it("até 2 GB, com partes de 16 MB acima de 500 MB", () => {
    expect(MAX_ARQUIVO_WHATSAPP).toBe(2 * 1024 ** 3);
    expect(parteDoArquivo(500 * MB)).toBe(8 * MB);
    expect(parteDoArquivo(500 * MB + 1)).toBe(16 * MB);
    expect(partesDoArquivo(MAX_ARQUIVO_WHATSAPP, 0, parteDoArquivo(MAX_ARQUIVO_WHATSAPP))).toHaveLength(128);
  });
  it("porcentagem", () => {
    expect(porcentagem(0, 10)).toBe(0);
    expect(porcentagem(5, 10)).toBe(50);
    expect(porcentagem(10, 10)).toBe(100);
    expect(porcentagem(1, 0)).toBe(0);
  });
});
