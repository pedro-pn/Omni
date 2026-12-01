import { fotoDoWhatsApp } from "../routes/api/whatsapp/foto/$chatId.ts";
import { getWhatsApp } from "./whatsapp.ts";

/**
 * Foto de perfil de uma pessoa no WhatsApp, pelo servidor (participante de grupo, contato da agenda,
 * pessoa nas listas de escolha): o endereço vem do WhatsApp pelo número da pessoa do Omni e fica em
 * memória por 6 horas; a imagem passa pelo Omni (a CSP não libera o WhatsApp). Nada fica guardado.
 */
const MAX_BYTES = 2 * 1024 * 1024;
const VALIDADE_MS = 6 * 3600_000;
const enderecos = new Map<string, { em: number; url: string | null }>();

export const JID_DA_FOTO = /^\d{6,20}@(s\.whatsapp\.net|lid)$/;
export const respostaVazia = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, max-age=3600" } });

export async function servirFotoDoPerfil(instancia: string, jid: string): Promise<Response> {
  const wa = getWhatsApp();
  if (!wa) return respostaVazia(404);
  const chave = `${instancia}|${jid}`;
  let guardado = enderecos.get(chave);
  if (!guardado || Date.now() - guardado.em > VALIDADE_MS) {
    guardado = { em: Date.now(), url: await wa.whatsapp.fotoDoPerfil(instancia, jid).catch(() => null) };
    if (enderecos.size > 5000) enderecos.delete(enderecos.keys().next().value!);
    enderecos.set(chave, guardado);
  }
  const url = fotoDoWhatsApp(guardado.url);
  if (!url) return respostaVazia(404);
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8_000), headers: { accept: "image/*" } });
    const tipo = r.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) return respostaVazia(404);
    const corpo = new Uint8Array(await r.arrayBuffer());
    if (corpo.length > MAX_BYTES) return respostaVazia(404);
    return new Response(corpo, {
      headers: {
        "Content-Type": tipo,
        "Content-Length": String(corpo.length),
        "Cache-Control": "private, max-age=21600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      },
    });
  } catch {
    return respostaVazia(404);
  }
}
