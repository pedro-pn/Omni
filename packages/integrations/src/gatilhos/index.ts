import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { roboDoGatilho } from "@omni/core";

/**
 * Gatilhos de automação (0128): a cifra da chave do webhook e o envio, iguais no web (cadastro e teste) e no
 * worker (mensagem nova). A chave de cifra é derivada da GRAVACOES_CHAVE_MESTRA, que os dois já têm, só para
 * este uso; o id do gatilho entra como dado autenticado (a chave de um não abre em outro).
 */
const derivada = (mestraHex: string) => {
  if (!/^[0-9a-f]{64}$/i.test(mestraHex)) throw new Error("Chave mestra inválida");
  return Buffer.from(hkdfSync("sha256", Buffer.from(mestraHex, "hex"), "", "omni-gatilhos-v1", 32));
};
const aad = (id: string) => Buffer.from(`omni-gatilho:${id}`, "utf8");

/** nonce (12) ‖ cifra ‖ tag (16). */
export function cifrarChaveDoGatilho(chave: string, mestraHex: string, id: string): Buffer {
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", derivada(mestraHex), nonce);
  c.setAAD(aad(id));
  return Buffer.concat([nonce, c.update(chave, "utf8"), c.final(), c.getAuthTag()]);
}

export function decifrarChaveDoGatilho(cifrada: Uint8Array, mestraHex: string, id: string): string {
  const b = Buffer.from(cifrada);
  const d = createDecipheriv("aes-256-gcm", derivada(mestraHex), b.subarray(0, 12));
  d.setAAD(aad(id));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
}

export type RespostaDoGatilho = { ok: true } | { ok: false; erro: string };

/** Chama o webhook. O motivo da falha é um texto nosso, para a tela: nunca o que o outro lado respondeu. */
export async function chamarGatilho(url: string, chave: string, corpo: object, buscar: typeof fetch = fetch): Promise<RespostaDoGatilho> {
  const robo = roboDoGatilho(url);
  let status: number;
  try {
    const r = await buscar(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    status = r.status;
    await r.body?.cancel().catch(() => undefined);
  } catch {
    return { ok: false, erro: `O ${robo} não respondeu.` };
  }
  if (status >= 200 && status < 300) return { ok: true };
  if (status === 401 || status === 403) return { ok: false, erro: `O ${robo} recusou a chave. Copie a chave de novo na rotina.` };
  if (status === 400) return { ok: false, erro: `O ${robo} recusou o aviso. Confira se a rotina está ativa.` };
  if (status === 404) return { ok: false, erro: `O ${robo} não achou esta rotina. Confira o endereço.` };
  if (status === 429) return { ok: false, erro: `A rotina passou do limite de execuções do ${robo}.` };
  if (robo === "OpenBot" && status === 503) return { ok: false, erro: "O OpenBot está desligado ou ocupado. Confira se ele está aberto no computador ou servidor." };
  return { ok: false, erro: `O ${robo} respondeu com erro (${status}).` };
}
