import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * O worklet das chamadas (public/audio/chamada-worklet.js) rodado fora do navegador: o contexto do
 * iPhone roda na taxa do aparelho (48 kHz) e a linha é 16 kHz. Confere a conversão nos dois sentidos
 * e que a 16 kHz nada muda.
 */
type Processador = {
  port: { onmessage: (e: { data: unknown }) => void; postMessage: (b: ArrayBuffer) => void };
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
};
const codigo = readFileSync(new URL("../../../public/audio/chamada-worklet.js", import.meta.url), "utf8");

function criar(taxa: number): { p: Processador; quadros: Int16Array[] } {
  let Classe: (new () => Processador) | null = null;
  const quadros: Int16Array[] = [];
  class Base {
    port = { onmessage: (_: { data: unknown }) => {}, postMessage: (b: ArrayBuffer) => void quadros.push(new Int16Array(b)) };
  }
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", codigo)(Base, (_: string, c: new () => Processador) => (Classe = c), taxa);
  return { p: new Classe!(), quadros };
}

/** Roda blocos de 128 amostras do contexto; devolve o que saiu para a caixa de som. */
function rodar(p: Processador, entrada: Float32Array): Float32Array {
  const saida = new Float32Array(entrada.length);
  for (let i = 0; i < entrada.length; i += 128) {
    const out = new Float32Array(128);
    p.process([[entrada.subarray(i, i + 128)]], [[out]]);
    saida.set(out.subarray(0, Math.min(128, entrada.length - i)), i);
  }
  return saida;
}

const seno = (n: number, taxa: number, freq: number, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / taxa));
const pcm = (x: Float32Array) => {
  const b = new ArrayBuffer(x.length * 2);
  const v = new DataView(b);
  x.forEach((s, i) => v.setInt16(i * 2, Math.round(s * 32767), true));
  return b;
};

describe("worklet das chamadas", () => {
  it("a 48 kHz, o microfone sai a 16 kHz em quadros de 960 (60 ms), com o mesmo tom", () => {
    const { p, quadros } = criar(48000);
    rodar(p, seno(48000 * 0.24, 48000, 1000)); // 240 ms → 4 quadros
    expect(quadros.length).toBe(4);
    expect(quadros.every((q) => q.length === 960)).toBe(true);
    const q = Array.from(quadros[1]!, (s) => s / 32768);
    // O segundo quadro continua a onda do primeiro (deslocado de 960). A média de 3 amostras vale pelo
    // instante da do meio: um terço de amostra da linha de atraso (0,02 ms), sem efeito na voz.
    const desvio = Math.max(...q.map((s, i) => Math.abs(s - 0.5 * Math.sin((2 * Math.PI * 1000 * (i + 960 + 1 / 3)) / 16000))));
    expect(desvio).toBeLessThan(0.01);
  });

  it("a 48 kHz, a voz recebida a 16 kHz toca esticada, sem distorcer", () => {
    const { p } = criar(48000);
    p.port.onmessage({ data: { type: "audio", buffer: pcm(seno(4800, 16000, 500)) } });
    const saida = rodar(p, new Float32Array(48000 * 0.3)); // 300 ms de contexto
    // Depois da subida do volume (5 ms), confere contra o seno de 500 Hz a 48 kHz.
    const desvio = Math.max(...Array.from(saida.subarray(1000, 13000), (s, i) => Math.abs(s - 0.5 * Math.sin((2 * Math.PI * 500 * (i + 1000)) / 48000))));
    expect(desvio).toBeLessThan(0.01);
    // As 4800 amostras da linha (300 ms) cobrem os 300 ms do contexto até o fim.
    expect(Math.max(...Array.from(saida.subarray(14000, 14200), Math.abs))).toBeGreaterThan(0.3);
  });

  it("a 44,1 kHz (passo quebrado), os quadros continuam a sair no tempo certo", () => {
    const { p, quadros } = criar(44100);
    rodar(p, seno(44100, 44100, 300)); // 1 s → 16000 amostras da linha → 16 quadros (e sobra)
    expect(quadros.length).toBe(16);
  });

  it("a 16 kHz, é o mesmo de antes: cada amostra passa direto", () => {
    const { p, quadros } = criar(16000);
    const entrada = seno(960, 16000, 700);
    rodar(p, Float32Array.from({ length: 1024 }, (_, i) => entrada[i] ?? 0));
    expect(Array.from(quadros[0]!)).toEqual(Array.from(entrada, (s) => Math.trunc(s * 32768) || 0));
    const ida = seno(4000, 16000, 400);
    p.port.onmessage({ data: { type: "audio", buffer: pcm(ida) } });
    const saida = rodar(p, new Float32Array(3000));
    expect(Math.abs(saida[2000]! - Math.round(ida[2000]! * 32767) / 32768)).toBeLessThan(1e-6);
  });
});
