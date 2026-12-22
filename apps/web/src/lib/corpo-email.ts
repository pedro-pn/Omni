/**
 * O que o editor de e-mail (components/emails/EditorDeEmail.tsx) entrega ao servidor e as opções da
 * barra (22/12/2026). No editor, a imagem fica no próprio HTML (data:); no envio ela sai à parte e o
 * HTML a cita por "cid:imagem-N.ext" (server/corpo-email.ts limpa tudo de novo e embute).
 */

export type ImagemDoCorpo = { cid: string; base64: string };
export const MAX_IMAGENS_DO_CORPO = 10;

const EXTENSAO: Record<string, string> = { png: "png", jpeg: "jpg", gif: "gif" };

/** Tira as imagens data: do HTML; a mesma imagem usada duas vezes vai uma vez só. */
export function separarImagens(html: string): { html: string; imagens: ImagemDoCorpo[] } {
  const porDados = new Map<string, ImagemDoCorpo>();
  const semDados = html.replace(/src="data:image\/(png|jpeg|gif);base64,([^"]+)"/g, (_t, tipo: string, base64: string) => {
    let img = porDados.get(base64);
    if (!img) {
      img = { cid: `imagem-${porDados.size + 1}.${EXTENSAO[tipo]}`, base64 };
      porDados.set(base64, img);
    }
    return `src="cid:${img.cid}"`;
  });
  return { html: semDados, imagens: [...porDados.values()] };
}

/** Bytes de uma imagem data: sem decodificar. */
export const bytesDoDataUrl = (src: string) => Math.floor(((src.length - src.indexOf(",") - 1) * 3) / 4);

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Texto puro → o HTML que o editor abre (uma linha por parágrafo). */
export const textoComoParagrafos = (texto: string) =>
  texto
    .split(/\r?\n/)
    .map((l) => `<p>${escapar(l)}</p>`)
    .join("");

/** Fontes que existem no computador e no celular de quem recebe (a primeira é a do Outlook), com a alternativa. */
export const FONTES = [
  { nome: "Aptos", css: "Aptos, Calibri, Arial, sans-serif" },
  { nome: "Arial", css: "Arial, Helvetica, sans-serif" },
  { nome: "Calibri", css: "Calibri, Carlito, Arial, sans-serif" },
  { nome: "Cambria", css: "Cambria, Georgia, serif" },
  { nome: "Courier New", css: "Courier New, Courier, monospace" },
  { nome: "Georgia", css: "Georgia, serif" },
  { nome: "Tahoma", css: "Tahoma, Verdana, sans-serif" },
  { nome: "Times New Roman", css: "Times New Roman, Times, serif" },
  { nome: "Trebuchet MS", css: "Trebuchet MS, Tahoma, sans-serif" },
  { nome: "Verdana", css: "Verdana, Tahoma, sans-serif" },
];
/** O nome da fonte de um estilo (o que foi colado pode ter outra). */
export const nomeDaFonte = (css: string | null | undefined) => (css ? css.split(",")[0]!.replace(/["']/g, "").trim() : FONTES[0]!.nome);
export const TAMANHOS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
export const TAMANHO_PADRAO = 11;
export const ENTRELINHAS = [
  { valor: "1", nome: "Simples" },
  { valor: "1.15", nome: "1,15" },
  { valor: "1.5", nome: "1,5" },
  { valor: "2", nome: "Duplo" },
];
/** Uma linha de cinzas, uma de cores fortes e duas de tons claros e escuros delas. */
export const CORES = [
  ["#000000", "Preto"], ["#434343", "Cinza escuro"], ["#666666", "Cinza"], ["#999999", "Cinza médio"], ["#b7b7b7", "Cinza claro"], ["#d9d9d9", "Cinza bem claro"], ["#f2f2f2", "Quase branco"], ["#ffffff", "Branco"],
  ["#c81519", "Vermelho"], ["#e67e00", "Laranja"], ["#ffc000", "Amarelo ouro"], ["#ffff00", "Amarelo"], ["#30503a", "Verde Filtrovali"], ["#00a651", "Verde"], ["#11437e", "Azul"], ["#7030a0", "Roxo"],
  ["#f8d7da", "Vermelho claro"], ["#fbe5d6", "Laranja claro"], ["#fff2cc", "Amarelo claro"], ["#ffffcc", "Creme"], ["#e2eae4", "Verde acinzentado"], ["#d5f0df", "Verde claro"], ["#dbe9f5", "Azul claro"], ["#e6e1f2", "Roxo claro"],
  ["#7b0d10", "Vermelho escuro"], ["#8a4b00", "Marrom"], ["#7f6000", "Mostarda"], ["#808000", "Oliva"], ["#1b3022", "Verde bem escuro"], ["#00602f", "Verde escuro"], ["#0a2a50", "Azul escuro"], ["#3f1c5a", "Roxo escuro"],
] as const;

/** O endereço digitado no link: site sem https:// ganha, e-mail vira mailto:; null se não serve. */
export function enderecoDoLink(digitado: string): string | null {
  const t = digitado.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^(https?:\/\/|mailto:|tel:)./i.test(t)) return t;
  if (/^[^@/:]+@[^@/:]+\.[a-z]{2,}$/i.test(t)) return `mailto:${t}`;
  return /^[\p{L}\d-]+(\.[\p{L}\d-]+)+([/?#:].*)?$/u.test(t) ? `https://${t}` : null;
}

/** A imagem cabe na largura de um e-mail: até 640 px, sem aumentar. */
export const LARGURA_DO_EMAIL = 640;
export function larguraNaMensagem(natural: number, parte: number | "original" = "original"): number {
  return Math.round(parte === "original" ? Math.min(natural, LARGURA_DO_EMAIL) : Math.min(natural, LARGURA_DO_EMAIL * parte));
}
