/**
 * Gatilhos de automação (23/12/2026): mensagem nova numa conversa escolhida do WhatsApp chama o robô da
 * própria pessoa (rotina do Grok Bot ou do OpenBot com webhook), em vez de ele conferir de tempos em tempos.
 * O aviso leva só o id e o link da conversa e quantas mensagens chegaram: nada de texto, nome ou telefone.
 */

export const MAX_GATILHOS = 5;
export const MAX_CONVERSAS_DO_GATILHO = 100;

export type RoboDoGatilho = "Grok" | "OpenBot";

/** Só os webhooks das rotinas do Grok/Cursor e do OpenBot: o servidor não chama um endereço qualquer. */
const DOMINIOS_DO_GROK = ["cursor.sh", "cursor.com", "grok.com", "x.ai"];
const HOST_DO_OPENBOT = "hooks.openbot.run";
const ROTA_DO_OPENBOT = /^\/v1\/webhooks\/[\w-]{1,128}$/;
/** A "URL with secret" do OpenBot: o endereço da rotina e, no fim, o token de 43 caracteres. */
const OPENBOT_COM_TOKEN = /^(https:\/\/hooks\.openbot\.run\/v1\/webhooks\/[\w-]{1,128})\/([\w-]{43})$/i;

/** Tira a chave que veio dentro do endereço: ela é guardada cifrada, e o endereço aparece na tela. */
export function separarChaveDoEndereco(texto: string): { url: string; chave: string | null } {
  const m = OPENBOT_COM_TOKEN.exec(texto.trim());
  return m ? { url: m[1]!, chave: m[2]! } : { url: texto, chave: null };
}

/** De quem é o endereço (já conferido por `enderecoDoGatilho`). */
export const roboDoGatilho = (url: string): RoboDoGatilho => (new URL(url).hostname === HOST_DO_OPENBOT ? "OpenBot" : "Grok");

/** O endereço do webhook, conferido; null se não for de uma rotina do Grok Bot ou do OpenBot. */
export function enderecoDoGatilho(texto: string): string | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.href.length > 500) return null;
  const host = url.hostname.toLowerCase();
  if (host === HOST_DO_OPENBOT) {
    if (!ROTA_DO_OPENBOT.test(url.pathname) || url.search) return null;
  } else if (!DOMINIOS_DO_GROK.some((d) => host === d || host.endsWith(`.${d}`))) return null;
  url.hash = "";
  return url.href;
}

/** A chave, também quando a pessoa cola o cabeçalho inteiro ("Authorization: Bearer …"); null se inválida. */
export function chaveDoGatilho(texto: string): string | null {
  const chave = texto.trim().replace(/^authorization\s*:\s*/i, "").replace(/^bearer\s+/i, "").trim();
  return /^[\x21-\x7e]{8,400}$/.test(chave) ? chave : null;
}

export type AvisoDoGatilho = {
  /** O mesmo nas novas tentativas do mesmo aviso: o OpenBot lê este campo e não roda a rotina duas vezes. */
  event_id: string;
  evento: "whatsapp.mensagem_nova" | "teste";
  enviado_em: string;
  conversas: { id: string; link: string; mensagens_novas: number }[];
};

export function avisoDoGatilho(id: string, evento: AvisoDoGatilho["evento"], conversas: { id: string; mensagens: number }[], origem: string, agora: Date): AvisoDoGatilho {
  return {
    event_id: id,
    evento,
    enviado_em: agora.toISOString(),
    conversas: conversas.map((c) => ({ id: c.id, link: new URL(`/?conversa=${c.id}`, origem).toString(), mensagens_novas: c.mensagens })),
  };
}

/** Quantos minutos esperar depois de N falhas seguidas (1, 2, 4… até 30). */
export const esperaDepoisDaFalha = (falhas: number) => Math.min(30, 2 ** Math.max(0, falhas - 1));

/** Com tantas falhas seguidas, a pessoa recebe um aviso no sino (uma vez por sequência). */
export const FALHAS_PARA_AVISAR = 5;
