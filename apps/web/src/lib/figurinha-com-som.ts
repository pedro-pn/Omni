/**
 * Figurinhas com som (18/12/2026): o WhatsApp manda a figurinha com um som dentro
 * (StickerMessage.audioMessage). Os limites são os do WhatsApp Web (WAWebSoundStickerUtils): até
 * 1 MB e 30 s, em Ogg Opus ou MP4/M4A; o resto ele descarta. Regras puras (servidor e tela).
 */

export const MAX_SOM_DA_FIGURINHA = 1_000_000;
export const MAX_SEGUNDOS_DO_SOM = 30;
/** O vídeo ou o áudio que a pessoa escolhe para criar (a ponte converte com o ffmpeg). */
export const MAX_ORIGEM_DA_FIGURINHA = 16 * 1024 * 1024;
/** Como no WhatsApp: tocar na figurinha toca o som três vezes e para. */
export const VOLTAS_DO_SOM = 3;

export type TipoDoSom = "audio/ogg; codecs=opus" | "audio/mp4";

const latin1 = (b: Uint8Array, de: number, ate: number) => String.fromCharCode(...b.subarray(de, ate));

function achar(b: Uint8Array, texto: string, de = 0, ultima = false): number {
  const alvo = [...texto].map((c) => c.charCodeAt(0));
  const confere = (i: number) => alvo.every((x, k) => b[i + k] === x);
  if (ultima) {
    for (let i = b.length - alvo.length; i >= de; i--) if (confere(i)) return i;
    return -1;
  }
  for (let i = de; i <= b.length - alvo.length; i++) if (confere(i)) return i;
  return -1;
}

/** O tipo do som pela assinatura do arquivo (null: um formato que o WhatsApp não toca na figurinha). */
export function tipoDoSom(b: Uint8Array): TipoDoSom | null {
  if (b.length < 12) return null;
  if (latin1(b, 0, 4) === "OggS" && achar(b.subarray(0, 512), "OpusHead") >= 0) return "audio/ogg; codecs=opus";
  if (latin1(b, 4, 8) === "ftyp") return "audio/mp4";
  return null;
}

/** Duração em segundos: no Ogg Opus, pela última página (a 48 kHz, menos o pre-skip); no MP4, pelo mvhd. */
export function segundosDoSom(b: Uint8Array): number | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tipo = tipoDoSom(b);
  if (tipo === "audio/ogg; codecs=opus") {
    const cabeca = achar(b, "OpusHead");
    const ultima = achar(b, "OggS", 0, true);
    if (cabeca < 0 || ultima < 0 || ultima + 14 > b.length || cabeca + 12 > b.length) return null;
    const preSkip = v.getUint16(cabeca + 10, true);
    const s = (Number(v.getBigUint64(ultima + 6, true)) - preSkip) / 48_000;
    return Number.isFinite(s) && s > 0 ? s : null;
  }
  if (tipo === "audio/mp4") {
    const i = achar(b, "mvhd");
    if (i < 0) return null;
    const versao = b[i + 4];
    const base = i + 8 + (versao === 1 ? 16 : 8);
    if (base + (versao === 1 ? 12 : 8) > b.length) return null;
    const escala = v.getUint32(base);
    const duracao = versao === 1 ? Number(v.getBigUint64(base + 4)) : v.getUint32(base + 4);
    const s = escala ? duracao / escala : 0;
    return Number.isFinite(s) && s > 0 ? s : null;
  }
  return null;
}

/**
 * O som que pode ir numa figurinha, com a duração em segundos inteiros (1–30), ou o motivo de não poder.
 * `segundos`: o que o WhatsApp informou (a duração do próprio arquivo, quando se lê, vale mais).
 */
export function conferirSom(b: Uint8Array, segundos?: number | null): { tipo: TipoDoSom; segundos: number } | { erro: string } {
  const tipo = tipoDoSom(b);
  if (!tipo) return { erro: "Som num formato que o WhatsApp não toca na figurinha." };
  if (b.length > MAX_SOM_DA_FIGURINHA) return { erro: "Som grande demais (até 1 MB)." };
  const s = segundosDoSom(b) ?? (segundos && segundos > 0 ? segundos : null);
  if (!s) return { erro: "Não foi possível ler a duração do som." };
  if (s > MAX_SEGUNDOS_DO_SOM + 0.5) return { erro: "Som longo demais (até 30 segundos)." };
  return { tipo, segundos: Math.min(MAX_SEGUNDOS_DO_SOM, Math.max(1, Math.ceil(s - 0.05))) };
}

/** Rótulo curto da duração ("4 s"). */
export const rotuloDoSom = (segundos: number | null | undefined) => (segundos ? `${segundos} s` : "Com som");
