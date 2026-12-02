/**
 * Foto do celular deitada no WhatsApp (02/12/2026). A câmera grava a foto em pé com os pixels
 * deitados e a marca "girar 90°" no EXIF (Orientation). A Evolution regrava toda imagem
 * (`sharp(...).jpeg()`), o que apaga o EXIF sem girar os pixels, e a foto chega deitada. Antes de
 * mandar, a foto com essa marca é redesenhada em pé no navegador; a que já está em pé (marca 1 ou
 * nenhuma) segue como veio, sem regravar.
 */

/** Orientation do EXIF de um JPEG (1 a 8); 1 quando não há (ou o arquivo não é JPEG). */
export function orientacaoDoJpeg(b: Uint8Array): number {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 1;
    const marca = b[i + 1]!;
    // Início da imagem comprimida (SOS) ou fim: não há mais cabeçalhos.
    if (marca === 0xda || marca === 0xd9) return 1;
    const tamanho = (b[i + 2]! << 8) | b[i + 3]!;
    if (tamanho < 2) return 1;
    if (marca === 0xe1 && tamanho >= 16 && texto(b, i + 4, 6) === "Exif\0\0") {
      const o = lerOrientacaoTiff(b, i + 10, Math.min(b.length, i + 2 + tamanho));
      if (o) return o;
    }
    i += 2 + tamanho;
  }
  return 1;
}

function texto(b: Uint8Array, ini: number, n: number) {
  let s = "";
  for (let k = 0; k < n && ini + k < b.length; k++) s += String.fromCharCode(b[ini + k]!);
  return s;
}

function lerOrientacaoTiff(b: Uint8Array, ini: number, fim: number): number | null {
  if (ini + 8 > fim) return null;
  const pequeno = b[ini] === 0x49 && b[ini + 1] === 0x49; // "II": little-endian
  if (!pequeno && !(b[ini] === 0x4d && b[ini + 1] === 0x4d)) return null;
  const u16 = (p: number) => (p + 2 > fim ? -1 : pequeno ? b[p]! | (b[p + 1]! << 8) : (b[p]! << 8) | b[p + 1]!);
  const u32 = (p: number) =>
    p + 4 > fim ? -1 : pequeno ? (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24)) >>> 0 : ((b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!) >>> 0;
  if (u16(ini + 2) !== 42) return null;
  const ifd = ini + u32(ini + 4);
  const entradas = u16(ifd);
  if (entradas < 0) return null;
  for (let k = 0; k < entradas; k++) {
    const e = ifd + 2 + k * 12;
    if (u16(e) === 0x0112) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : null;
    }
  }
  return null;
}

/** Largura e altura gravadas no JPEG (antes de girar), pelo cabeçalho SOF. */
export function tamanhoDoJpeg(b: Uint8Array): { largura: number; altura: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1]!;
    if (marca === 0xda || marca === 0xd9) return null;
    const tamanho = (b[i + 2]! << 8) | b[i + 3]!;
    // SOF0–SOF15, menos DHT (C4), JPG (C8) e DAC (CC).
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
      return { altura: (b[i + 5]! << 8) | b[i + 6]!, largura: (b[i + 7]! << 8) | b[i + 8]! };
    }
    if (tamanho < 2) return null;
    i += 2 + tamanho;
  }
  return null;
}

/** Orientações que trocam largura e altura (giro de 90° ou 270°). */
export const trocaLados = (o: number) => o >= 5 && o <= 8;

/**
 * Como desenhar a imagem crua (sem o EXIF aplicado) para ela ficar em pé: a matriz do canvas
 * (a, b, c, d, e, f de `setTransform`) para uma imagem de largura `l` e altura `a`.
 */
export function transformacaoDoExif(o: number, l: number, a: number): [number, number, number, number, number, number] {
  switch (o) {
    case 2: return [-1, 0, 0, 1, l, 0];
    case 3: return [-1, 0, 0, -1, l, a];
    case 4: return [1, 0, 0, -1, 0, a];
    case 5: return [0, 1, 1, 0, 0, 0];
    case 6: return [0, 1, -1, 0, a, 0];
    case 7: return [0, -1, -1, 0, a, l];
    case 8: return [0, -1, 1, 0, 0, l];
    default: return [1, 0, 0, 1, 0, 0];
  }
}

/** Lado maior e área máxima da foto redesenhada (o canvas do iPhone para em 16,7 milhões de pixels). */
const LADO_MAXIMO = 4096;
const AREA_MAXIMA = 16_000_000;

export function escalaParaCaber(largura: number, altura: number): number {
  return Math.min(1, LADO_MAXIMO / Math.max(largura, altura), Math.sqrt(AREA_MAXIMA / (largura * altura)));
}

/**
 * A foto pronta para o WhatsApp: JPEG com marca de giro sai redesenhado em pé; o resto, como veio.
 * Nunca falha: se não conseguir redesenhar, manda a original.
 */
export async function fotoEmPe(arquivo: File): Promise<File> {
  if (arquivo.type !== "image/jpeg" && !/\.jpe?g$/i.test(arquivo.name)) return arquivo;
  try {
    const cabeca = new Uint8Array(await arquivo.slice(0, 256 * 1024).arrayBuffer());
    const o = orientacaoDoJpeg(cabeca);
    if (o === 1) return arquivo;
    const cru = tamanhoDoJpeg(cabeca);
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // O navegador já aplica o EXIF na imagem (Chrome 81+, Safari 13.1+, Firefox 77+). Se não
      // aplicou (os lados não trocaram onde deviam), o giro é feito aqui.
      const jaAplicado = !cru || !trocaLados(o) || img.naturalWidth === cru.altura;
      const l = img.naturalWidth;
      const a = img.naturalHeight;
      const [lf, af] = jaAplicado ? [l, a] : trocaLados(o) ? [a, l] : [l, a];
      const k = escalaParaCaber(lf, af);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(lf * k);
      canvas.height = Math.round(af * k);
      const ctx = canvas.getContext("2d");
      if (!ctx) return arquivo;
      ctx.scale(k, k);
      if (!jaAplicado) ctx.transform(...transformacaoDoExif(o, l, a));
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
      if (!blob) return arquivo;
      return new File([blob], arquivo.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: arquivo.lastModified });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return arquivo;
  }
}
