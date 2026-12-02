import { describe, expect, it } from "vitest";

import { duracaoValida, ehAudio, filaLimitada, formatarDuracao, tempoNaTela } from "./audio-antecipado.ts";

const esperar = () => new Promise((r) => setTimeout(r, 0));

describe("áudio baixado antes do play", () => {
  it("baixa no máximo N ao mesmo tempo, na ordem em que chegaram", async () => {
    const rodar = filaLimitada(2);
    const ativos: number[] = [];
    let maximo = 0;
    const soltar: Array<() => void> = [];
    const ordem: number[] = [];
    const tarefa = (i: number) => () =>
      new Promise<number>((resolve) => {
        ativos.push(i);
        ordem.push(i);
        maximo = Math.max(maximo, ativos.length);
        soltar.push(() => {
          ativos.splice(ativos.indexOf(i), 1);
          resolve(i);
        });
      });
    const todas = [1, 2, 3, 4, 5].map((i) => rodar(tarefa(i)));
    await esperar();
    expect(ordem).toEqual([1, 2]);
    while (soltar.length) {
      soltar.shift()!();
      await esperar();
      await esperar();
    }
    expect(await Promise.all(todas)).toEqual([1, 2, 3, 4, 5]);
    expect(ordem).toEqual([1, 2, 3, 4, 5]);
    expect(maximo).toBe(2);
  });

  it("uma que falha não trava a fila", async () => {
    const rodar = filaLimitada(1);
    const falha = rodar(() => Promise.reject(new Error("sumiu")));
    const depois = rodar(() => Promise.resolve("ok"));
    await expect(falha).rejects.toThrow("sumiu");
    await expect(depois).resolves.toBe("ok");
  });

  it("só áudio vira cópia local (erro em texto fica para o play)", () => {
    expect(ehAudio("audio/ogg; codecs=opus")).toBe(true);
    expect(ehAudio("audio/mpeg")).toBe(true);
    expect(ehAudio("text/plain;charset=utf-8")).toBe(false);
    expect(ehAudio("")).toBe(false);
    expect(ehAudio(null)).toBe(false);
  });
});

describe("tempo do player", () => {
  it("formata como o WhatsApp", () => {
    expect([0, 7, 65, 600, 3723].map(formatarDuracao)).toEqual(["0:00", "0:07", "1:05", "10:00", "1:02:03"]);
    expect([null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -4, 12.9].map(formatarDuracao)).toEqual(["0:00", "0:00", "0:00", "0:00", "0:00", "0:12"]);
  });

  it("parado no começo mostra o total; tocando ou pausado no meio, o tempo corrido", () => {
    expect(tempoNaTela({ tocando: false, atual: 0, total: 12 })).toBe("0:12");
    expect(tempoNaTela({ tocando: true, atual: 0.4, total: 12 })).toBe("0:00");
    expect(tempoNaTela({ tocando: false, atual: 5.2, total: 12 })).toBe("0:05");
    expect(tempoNaTela({ tocando: false, atual: 0, total: null })).toBe("0:00");
  });

  it("só vale a duração que o arquivo informa de verdade", () => {
    expect([12.0065, 0, Number.NaN, Number.POSITIVE_INFINITY].map(duracaoValida)).toEqual([12.0065, null, null, null]);
  });
});
