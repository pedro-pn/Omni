/**
 * Gatilhos de automação (23/12/2026): mensagem nova numa conversa escolhida do WhatsApp chama o robô da
 * própria pessoa (rotina do Grok Bot com gatilho de webhook), em vez de ele conferir de tempos em tempos.
 * O aviso leva só o id e o link da conversa e quantas mensagens chegaram: nada de texto, nome ou telefone.
 */

export const MAX_GATILHOS = 5;
export const MAX_CONVERSAS_DO_GATILHO = 30;

/** Só endereços do Grok/Cursor (os webhooks das rotinas): o servidor não chama um endereço qualquer. */
const DOMINIOS = ["cursor.sh", "cursor.com", "grok.com", "x.ai"];

/** O endereço do webhook, conferido; null se não for de uma rotina do Grok Bot. */
export function enderecoDoGatilho(texto: string): string | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.href.length > 500) return null;
  const host = url.hostname.toLowerCase();
  if (!DOMINIOS.some((d) => host === d || host.endsWith(`.${d}`))) return null;
  url.hash = "";
  return url.href;
}

/** A chave, também quando a pessoa cola o cabeçalho inteiro ("Authorization: Bearer …"); null se inválida. */
export function chaveDoGatilho(texto: string): string | null {
  const chave = texto.trim().replace(/^authorization\s*:\s*/i, "").replace(/^bearer\s+/i, "").trim();
  return /^[\x21-\x7e]{8,400}$/.test(chave) ? chave : null;
}

export type AvisoDoGatilho = {
  evento: "whatsapp.mensagem_nova" | "teste";
  enviado_em: string;
  conversas: { id: string; link: string; mensagens_novas: number }[];
};

export function avisoDoGatilho(evento: AvisoDoGatilho["evento"], conversas: { id: string; mensagens: number }[], origem: string, agora: Date): AvisoDoGatilho {
  return {
    evento,
    enviado_em: agora.toISOString(),
    conversas: conversas.map((c) => ({ id: c.id, link: new URL(`/?conversa=${c.id}`, origem).toString(), mensagens_novas: c.mensagens })),
  };
}

/** Quantos minutos esperar depois de N falhas seguidas (1, 2, 4… até 30). */
export const esperaDepoisDaFalha = (falhas: number) => Math.min(30, 2 ** Math.max(0, falhas - 1));

/** Com tantas falhas seguidas, a pessoa recebe um aviso no sino (uma vez por sequência). */
export const FALHAS_PARA_AVISAR = 5;
