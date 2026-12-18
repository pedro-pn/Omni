import { describe, expect, it } from "vitest";

import { conferirSom, MAX_SOM_DA_FIGURINHA, rotuloDoSom, segundosDoSom, tipoDoSom } from "./figurinha-com-som.ts";

/** Ogg Opus mínimo: a página do OpusHead (pre-skip 312) e a última com a posição em amostras de 48 kHz. */
function oggOpus(segundos: number): Uint8Array {
  const pagina = (posicao: number, dados: Uint8Array) => {
    const h = new Uint8Array(27 + 1 + dados.length);
    h.set([..."OggS"].map((c) => c.charCodeAt(0)));
    new DataView(h.buffer).setBigUint64(6, BigInt(posicao), true);
    h[26] = 1;
    h[27] = dados.length;
    h.set(dados, 28);
    return h;
  };
  const cabeca = new Uint8Array(19);
  cabeca.set([..."OpusHead"].map((c) => c.charCodeAt(0)));
  cabeca[8] = 1;
  cabeca[9] = 1;
  new DataView(cabeca.buffer).setUint16(10, 312, true);
  const a = pagina(0, cabeca);
  const b = pagina(Math.round(segundos * 48_000) + 312, new Uint8Array(10).fill(1));
  const r = new Uint8Array(a.length + b.length);
  r.set(a);
  r.set(b, a.length);
  return r;
}

/** M4A mínimo: ftyp e o mvhd (versão 0) com a escala e a duração. */
function m4a(escala: number, duracao: number): Uint8Array {
  const b = new Uint8Array(24 + 8 + 100);
  const v = new DataView(b.buffer);
  v.setUint32(0, 24);
  b.set([..."ftypM4A "].map((c) => c.charCodeAt(0)), 4);
  v.setUint32(24, 108);
  b.set([..."mvhd"].map((c) => c.charCodeAt(0)), 28);
  // versão 0 + flags (4), criação (4), modificação (4), escala (4), duração (4)
  v.setUint32(32 + 12, escala);
  v.setUint32(32 + 16, duracao);
  return b;
}

describe("figurinha com som (18/12/2026)", () => {
  it("os formatos que o WhatsApp toca na figurinha: Ogg Opus e MP4/M4A", () => {
    expect(tipoDoSom(oggOpus(3))).toBe("audio/ogg; codecs=opus");
    expect(tipoDoSom(m4a(1000, 3000))).toBe("audio/mp4");
    expect(tipoDoSom(new TextEncoder().encode("ID3\u0004 um mp3 qualquer"))).toBeNull();
    expect(tipoDoSom(new TextEncoder().encode("OggS sem cabeçalho do opus"))).toBeNull();
  });

  it("duração pelo próprio arquivo", () => {
    expect(segundosDoSom(oggOpus(4.2))).toBeCloseTo(4.2, 3);
    expect(segundosDoSom(m4a(44_100, 44_100 * 7))).toBe(7);
    expect(segundosDoSom(new Uint8Array(20))).toBeNull();
  });

  it("confere tamanho e duração; a duração do arquivo vale mais que a informada", () => {
    expect(conferirSom(oggOpus(4.2))).toEqual({ tipo: "audio/ogg; codecs=opus", segundos: 5 });
    expect(conferirSom(oggOpus(3), 20)).toEqual({ tipo: "audio/ogg; codecs=opus", segundos: 3 });
    // MP4 sem mvhd legível: a duração que o WhatsApp informou.
    const semMvhd = m4a(0, 0);
    expect(conferirSom(semMvhd, 6)).toEqual({ tipo: "audio/mp4", segundos: 6 });
    expect(conferirSom(semMvhd)).toEqual({ erro: "Não foi possível ler a duração do som." });
    expect(conferirSom(oggOpus(30.3))).toEqual({ tipo: "audio/ogg; codecs=opus", segundos: 30 });
    expect(conferirSom(oggOpus(31))).toEqual({ erro: "Som longo demais (até 30 segundos)." });
    const grande = new Uint8Array(MAX_SOM_DA_FIGURINHA + 1);
    grande.set(oggOpus(2));
    expect(conferirSom(grande)).toEqual({ erro: "Som grande demais (até 1 MB)." });
    expect(conferirSom(new TextEncoder().encode("ID3 mp3 qualquer"))).toEqual({ erro: "Som num formato que o WhatsApp não toca na figurinha." });
  });

  it("rótulo da duração", () => {
    expect(rotuloDoSom(4)).toBe("4 s");
    expect(rotuloDoSom(null)).toBe("Com som");
  });
});
