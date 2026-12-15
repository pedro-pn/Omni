import { cortarTexto } from "./texto.ts";

/** Ajudas para ler o JSON das mensagens da Evolution, sem confiar no formato. */

// Cortado sem partir emoji (o meio emoji quebrava o jsonb no Postgres; texto.ts).
export const s = (v: unknown, max = 4096) => (typeof v === "string" && v.trim() ? cortarTexto(v, max) : null);
export const o = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
export const comoLista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Só endereço da web (http ou https) vira link; o resto fica para o celular. */
export function linkDaWeb(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim() || v.length > 2000) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? v.trim() : null;
  } catch {
    return null;
  }
}

/** Bytes como a Evolution manda: base64, Buffer em JSON ou bytes soltos. */
export function bytesDe(v: unknown): Buffer | null {
  if (typeof v === "string") return Buffer.from(v, "base64");
  if (!v || typeof v !== "object") return null;
  const x = v as { type?: string; data?: unknown };
  const bytes = x.type === "Buffer" && Array.isArray(x.data) ? x.data : Object.values(v);
  return bytes.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 256) ? Buffer.from(bytes as number[]) : null;
}
