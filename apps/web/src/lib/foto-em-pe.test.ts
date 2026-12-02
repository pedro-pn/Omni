import { describe, expect, it } from "vitest";

import { escalaParaCaber, orientacaoDoJpeg, tamanhoDoJpeg, transformacaoDoExif, trocaLados } from "./foto-em-pe.ts";

/** JPEG mínimo: SOI, APP1 com o EXIF (só a Orientation), SOF0 com o tamanho e SOS. */
function jpeg({ orientacao, pequeno = false, largura = 4032, altura = 3024 }: { orientacao?: number; pequeno?: boolean; largura?: number; altura?: number }) {
  const b: number[] = [0xff, 0xd8];
  if (orientacao !== undefined) {
    const u16 = (v: number) => (pequeno ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
    const u32 = (v: number) => (pequeno ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
    const tiff = [...(pequeno ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(2),
      // Uma entrada qualquer antes (Make) e a Orientation (SHORT, 1 valor).
      ...u16(0x010f), ...u16(2), ...u32(4), ...u32(0),
      ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientacao), 0, 0,
      ...u32(0)];
    const corpo = [...[..."Exif"].map((c) => c.charCodeAt(0)), 0, 0, ...tiff];
    b.push(0xff, 0xe1, (corpo.length + 2) >> 8, (corpo.length + 2) & 0xff, ...corpo);
  }
  b.push(0xff, 0xc0, 0, 17, 8, altura >> 8, altura & 0xff, largura >> 8, largura & 0xff, 3, ...Array(9).fill(0));
  b.push(0xff, 0xda, 0, 2);
  return new Uint8Array(b);
}

describe("foto em pé", () => {
  it("lê a Orientation do EXIF nos dois formatos (II e MM)", () => {
    expect(orientacaoDoJpeg(jpeg({ orientacao: 6 }))).toBe(6);
    expect(orientacaoDoJpeg(jpeg({ orientacao: 8, pequeno: true }))).toBe(8);
    expect(orientacaoDoJpeg(jpeg({ orientacao: 3, pequeno: true }))).toBe(3);
  });
  it("sem EXIF, valor fora do padrão ou arquivo que não é JPEG: 1 (não mexe)", () => {
    expect(orientacaoDoJpeg(jpeg({}))).toBe(1);
    expect(orientacaoDoJpeg(jpeg({ orientacao: 9 }))).toBe(1);
    expect(orientacaoDoJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    expect(orientacaoDoJpeg(jpeg({ orientacao: 6 }).slice(0, 20))).toBe(1);
  });
  it("tamanho gravado no JPEG (antes de girar)", () => {
    expect(tamanhoDoJpeg(jpeg({ orientacao: 6, largura: 4032, altura: 3024 }))).toEqual({ largura: 4032, altura: 3024 });
    expect(tamanhoDoJpeg(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it("giro: o canto de cima à esquerda da imagem crua vai para o lugar certo", () => {
    const ponto = (o: number, x: number, y: number, l = 40, a = 30) => {
      const [m0, m1, m2, m3, m4, m5] = transformacaoDoExif(o, l, a);
      return [m0 * x + m2 * y + m4, m1 * x + m3 * y + m5];
    };
    // 6: girar 90° no sentido horário — o canto de cima à esquerda vai para cima à direita (canvas 30×40).
    expect(ponto(6, 0, 0)).toEqual([30, 0]);
    expect(ponto(6, 40, 30)).toEqual([0, 40]);
    // 8: 90° no sentido anti-horário — vai para baixo à esquerda.
    expect(ponto(8, 0, 0)).toEqual([0, 40]);
    // 3: de ponta-cabeça.
    expect(ponto(3, 0, 0)).toEqual([40, 30]);
    expect(trocaLados(6) && trocaLados(8) && !trocaLados(3) && !trocaLados(1)).toBe(true);
  });
  it("foto grande cabe no limite do canvas do iPhone", () => {
    expect(escalaParaCaber(3024, 4032)).toBe(1);
    const k = escalaParaCaber(6048, 8064); // 48 MP
    expect(Math.max(6048, 8064) * k).toBeLessThanOrEqual(4096);
    expect(6048 * k * 8064 * k).toBeLessThanOrEqual(16_000_000);
  });
});
