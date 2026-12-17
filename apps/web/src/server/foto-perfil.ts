import { getWhatsApp } from "./whatsapp.ts";

/**
 * Fotos do WhatsApp pelo servidor: a de uma conversa (contato ou grupo) e a de uma pessoa (participante
 * de grupo, contato da agenda, listas de escolha). A imagem passa pelo Omni (a CSP não libera o
 * WhatsApp) e nada fica guardado: só o endereço dela, em memória, por 6 horas (1 hora quando não veio
 * foto: pode ser que a pessoa não tenha, ou que o WhatsApp não tenha respondido).
 */
const MAX_BYTES = 2 * 1024 * 1024;
const VALIDADE_MS = 6 * 3600_000;
const VALIDADE_SEM_FOTO_MS = 3600_000;
const enderecos = new Map<string, { em: number; url: string | null }>();
/** Consultas em andamento: a mesma foto pedida por várias telas vai uma vez só ao WhatsApp. */
const consultas = new Map<string, Promise<string | null>>();

export const JID_DA_FOTO = /^\d{6,20}@(s\.whatsapp\.net|lid)$/;
export const respostaVazia = (status: number, segundos = 3600) => new Response(null, { status, headers: { "Cache-Control": `private, max-age=${segundos}` } });

/** Só endereços do próprio WhatsApp (pps.whatsapp.net e afins), sempre https. */
export function fotoDoWhatsApp(url: string | null): URL | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)whatsapp\.net$/.test(u.hostname) && !u.port && !u.username ? u : null;
  } catch {
    return null;
  }
}

/** A imagem deste endereço, pronta para o navegador; null se não é do WhatsApp, venceu ou não é imagem. */
async function servirEndereco(endereco: string | null): Promise<Response | null> {
  const url = fotoDoWhatsApp(endereco);
  if (!url) return null;
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8_000), headers: { accept: "image/*" } });
    const tipo = r.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) return null;
    const corpo = new Uint8Array(await r.arrayBuffer());
    if (corpo.length > MAX_BYTES) return null;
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
    return null;
  }
}

/** O endereço atual da foto, perguntado ao WhatsApp pelo número da pessoa do Omni. */
async function enderecoAtual(instancia: string, jid: string): Promise<string | null> {
  const chave = `${instancia}|${jid}`;
  const guardado = enderecos.get(chave);
  if (guardado && Date.now() - guardado.em <= (guardado.url ? VALIDADE_MS : VALIDADE_SEM_FOTO_MS)) return guardado.url;
  const emAndamento = consultas.get(chave);
  if (emAndamento) return emAndamento;
  const consulta = (async () => (await getWhatsApp()?.whatsapp.fotoDoPerfil(instancia, jid).catch(() => null)) ?? null)();
  consultas.set(chave, consulta);
  try {
    const url = await consulta;
    if (enderecos.size > 5000) enderecos.delete(enderecos.keys().next().value!);
    enderecos.set(chave, { em: Date.now(), url });
    return url;
  } finally {
    consultas.delete(chave);
  }
}

export async function servirFotoDoPerfil(instancia: string, jid: string): Promise<Response> {
  return (await servirEndereco(await enderecoAtual(instancia, jid))) ?? respostaVazia(404);
}

/**
 * Foto de uma conversa (17/12/2026): o endereço que o job whatsapp-perfis guardou e, sem ele ou com ele
 * vencido, o atual. A Evolution só lê a foto quando chega mensagem na conversa: o grupo parado desde que
 * o número conectou ficava sem foto, e no que ficou quieto por semanas o endereço vencia.
 */
export async function servirFotoDaConversa(c: { guardado: string | null; jid: string; instancia: string | null; conectado: boolean }): Promise<Response> {
  const daLista = await servirEndereco(c.guardado);
  if (daLista) return daLista;
  if (!c.instancia || !c.conectado) return respostaVazia(404, 600);
  return servirFotoDoPerfil(c.instancia, c.jid);
}
