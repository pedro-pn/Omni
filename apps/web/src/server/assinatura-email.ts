import { randomBytes } from "node:crypto";

import { schema, type Db } from "@omni/db";
import type { AnexoParaEnviar } from "@omni/integrations/graph";
import { asc, eq } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";

/**
 * Assinatura de e-mail em HTML, importada do Outlook (0117).
 *
 * O Outlook guarda cada assinatura como um .htm gerado pelo Word (pasta Signatures) e as imagens
 * numa pasta ao lado. O navegador lê os arquivos, reduz as imagens e troca o endereço de cada uma
 * por "cid:assinatura-N.ext"; aqui o HTML é limpo de novo (nunca confiar no que veio da tela):
 * só formatação, tabelas, links e as imagens da própria assinatura. No envio, as imagens vão como
 * anexos embutidos (cid:), como o Outlook faz.
 */

export const MAX_ASSINATURA_HTML = 100_000;
export const MAX_IMAGEM_ASSINATURA = 300 * 1024;
export const MAX_IMAGENS_ASSINATURA_BYTES = 600 * 1024;
export const MAX_IMAGENS_ASSINATURA = 20;
/** Nome de cada imagem da assinatura (também o CHECK de email_signature_images). */
export const CID_ASSINATURA = /^assinatura-\d{1,2}\.(png|jpg|gif)$/;

export type TipoImagemAssinatura = "image/png" | "image/jpeg" | "image/gif";
export type ImagemDaAssinatura = { cid: string; tipo: TipoImagemAssinatura; dados: Buffer };
export type ImagemEmbutida = ImagemDaAssinatura;
/** A mensagem do editor (corpo-email.ts), já limpa; `html` null: só texto. */
export type MensagemFormatada = { html: string | null; texto: string; imagens: ImagemEmbutida[] };
export type AssinaturaGuardada = { texto: string; html: string | null; imagens: ImagemDaAssinatura[] };

const EXTENSAO: Record<TipoImagemAssinatura, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };
export const extensaoDoTipo = (tipo: TipoImagemAssinatura) => EXTENSAO[tipo];

/** O tipo pelo começo do arquivo (não pelo que a tela disse). */
export function tipoDaImagem(dados: Buffer): TipoImagemAssinatura | null {
  if (dados.length >= 8 && dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (dados.length >= 3 && dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff) return "image/jpeg";
  if (dados.length >= 6 && /^GIF8[79]a$/.test(dados.subarray(0, 6).toString("latin1"))) return "image/gif";
  return null;
}

const TAGS = ["p", "div", "span", "br", "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "small", "big", "font", "a", "img", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "colgroup", "col", "caption", "hr", "center", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote"];
const ATRIBUTOS = ["style", "align", "valign", "width", "height", "bgcolor", "color", "border", "cellpadding", "cellspacing", "colspan", "rowspan", "dir", "nowrap", "bordercolor"];

const FAMILIA_GENERICA = /(^|,)\s*(serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/i;

/**
 * Estilo inline sem o que é só do Word (mso-*) e sem url() (nada carrega de fora). Fonte sem
 * alternativa (o Word escreve só `font-family:"Poppins"`) ganha sans-serif: quem não tem a fonte
 * vê uma sem serifa, não a Times do padrão.
 */
export function limparEstilo(estilo: string): string {
  return estilo
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d && /^[a-z-]+\s*:/i.test(d) && !/^mso-/i.test(d) && !/^(tab-interval|text-underline|text-underline-style|page)\s*:/i.test(d) && !/url\s*\(|expression\s*\(|javascript:/i.test(d))
    .map((d) => {
      const fonte = /^font-family\s*:\s*(.+)$/i.exec(d);
      return fonte && !FAMILIA_GENERICA.test(fonte[1]!) ? `font-family:${fonte[1]!.trim()},sans-serif` : d;
    })
    .join(";");
}

/**
 * Limpa o HTML de uma assinatura do Outlook. `cids`: as imagens que vieram junto; uma <img> que
 * não aponta para uma delas sai. Devolve o HTML (só o conteúdo do <body>) e as imagens usadas.
 */
export function limparAssinatura(html: string, cids: ReadonlySet<string>): { html: string; usadas: string[] } {
  const corpo = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  // VML do Word (<!--[if gte vml 1]>…<![endif]-->) sai inteiro; o "<![if !vml]>…<![endif]>" é o
  // HTML de verdade, então só os marcadores saem.
  const semVml = corpo.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "").replace(/<!\[(?:if\s[^\]]*|endif)\]>/gi, "");
  const usadas = new Set<string>();
  const limpo = sanitizeHtml(semVml, {
    allowedTags: TAGS,
    allowedAttributes: { "*": ATRIBUTOS, a: ["href", ...ATRIBUTOS], img: ["src", "alt", ...ATRIBUTOS], font: ["face", "size", "color"] },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["cid"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    nonTextTags: ["script", "style", "noscript", "textarea", "option", "title", "xml", "head"],
    transformTags: {
      a: (_tag, attribs) => {
        const href = (attribs.href ?? "").trim();
        const { href: _href, ...resto } = attribs;
        return { tagName: "a", attribs: /^(https?:|mailto:|tel:)/i.test(href) ? { ...resto, href } : resto };
      },
      img: (_tag, attribs) => {
        const cid = /^cid:(.+)$/i.exec((attribs.src ?? "").trim())?.[1]?.toLowerCase() ?? "";
        // Tag que não está na lista: some (a imagem não tem conteúdo).
        if (!cids.has(cid)) return { tagName: "omni-sem-imagem", attribs: {} };
        usadas.add(cid);
        return { tagName: "img", attribs: { ...attribs, src: `cid:${cid}` } };
      },
      // Sem o <style> do Word, o MsoNormal (margem zero) some: a margem vai para o próprio parágrafo.
      p: (_tag, attribs) => {
        const estilo = attribs.style ?? "";
        return { tagName: "p", attribs: { ...attribs, style: /(^|;)\s*margin(-top|-bottom)?\s*:/i.test(estilo) ? estilo : `margin:0;${estilo}` } };
      },
    },
  });
  // O sanitize-html aplica o transformTags antes de filtrar os atributos: os estilos são limpos depois.
  const html2 = limpo
    .replace(/\sstyle="([^"]*)"/g, (_t, estilo: string) => {
      const novo = limparEstilo(estilo.replace(/&quot;/g, '"'));
      return novo ? ` style="${novo.replace(/"/g, "&quot;")}"` : "";
    })
    .replace(/[ \t]*\r?\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return { html: html2, usadas: [...usadas] };
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** O texto de um HTML já limpo: uma linha por parágrafo, "- " nos itens de lista; linhas em branco ficam. */
export function textoDoHtml(html: string): string {
  return html
    .replace(/\s+/g, " ")
    // O parágrafo dentro do item ou da célula não vira outra linha.
    .replace(/<\/p>\s*(?=<\/(?:li|t[dh])>)/gi, "")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<(?:ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote|pre)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tudo, e: string) => {
      if (e.startsWith("#x") || e.startsWith("#X")) return String.fromCodePoint(Number.parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return String.fromCodePoint(Number(e.slice(1)));
      return ENTIDADES[e.toLowerCase()] ?? tudo;
    })
    .split("\n")
    .map((l) => l.replace(/[\s\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** O texto da assinatura (para o registro do envio e para quem lê só texto): sem linhas em branco. */
export const textoDaAssinatura = (html: string) => textoDoHtml(html).replace(/\n{2,}/g, "\n").slice(0, 2000);

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto digitado → HTML: escapado, quebras de linha e links (http/https) clicáveis. */
export function textoParaHtml(texto: string): string {
  return escapar(texto)
    .replace(/https?:\/\/[^\s<>"]+/g, (url) => {
      // Pontuação no fim da frase não faz parte do link.
      const fim = /[.,;:!?)\]]+$/.exec(url)?.[0] ?? "";
      const link = fim ? url.slice(0, -fim.length) : url;
      return `<a href="${link}">${link}</a>${fim}`;
    })
    .replace(/\r?\n/g, "<br>");
}

/** Fonte padrão do corpo, como o Outlook novo (Aptos 11pt). */
export const FONTE = "font-family:Aptos,Calibri,Arial,sans-serif;font-size:11pt;color:#000";

/** Troca o cid de cada imagem por um contentId do envio (como o Outlook): imagens de e-mails diferentes não se confundem no fio. */
function embutir(html: string, imagens: ImagemEmbutida[], sufixo: string): { html: string; embutidas: AnexoParaEnviar[] } {
  const embutidas: AnexoParaEnviar[] = [];
  for (const img of imagens) {
    const contentId = `${img.cid}@${sufixo}`;
    const antes = html;
    html = html.split(`cid:${img.cid}"`).join(`cid:${contentId}"`);
    if (html !== antes) embutidas.push({ nome: img.cid, tipo: img.tipo, conteudo: img.dados, contentId });
  }
  return { html, embutidas };
}

/**
 * Corpo do e-mail: a mensagem (texto digitado ou o HTML do editor, com as imagens) e a assinatura
 * (HTML com as imagens embutidas, ou o texto com "-- "). `html` é um trecho (a resposta põe acima do
 * e-mail citado); `documento`, o e-mail inteiro.
 */
export function montarCorpo(
  mensagem: string | MensagemFormatada,
  assinatura: AssinaturaGuardada | null,
): { html: string; documento: string; texto: string; embutidas: AnexoParaEnviar[] } {
  const m = typeof mensagem === "string" ? { html: null, texto: mensagem, imagens: [] } : mensagem;
  const { texto } = m;
  const sufixo = randomBytes(6).toString("hex");
  const daMensagem = embutir(m.html ?? textoParaHtml(texto), m.imagens, sufixo);
  const corpo = `<div style="${FONTE}">${daMensagem.html}</div>`;
  const embutidas = daMensagem.embutidas;
  let html = corpo;
  let textoFinal = texto;
  if (assinatura?.html) {
    const daAssinatura = embutir(assinatura.html, assinatura.imagens, sufixo);
    embutidas.push(...daAssinatura.embutidas);
    html = `${corpo}<div style="${FONTE}"><br></div><div>${daAssinatura.html}</div>`;
    if (assinatura.texto) textoFinal = `${texto}\n\n${assinatura.texto}`;
  } else if (assinatura?.texto) {
    html = `${corpo}<div style="${FONTE}"><br>-- <br>${textoParaHtml(assinatura.texto)}</div>`;
    textoFinal = `${texto}\n\n-- \n${assinatura.texto}`;
  }
  const documento = `<html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
  return { html, documento, texto: textoFinal, embutidas };
}

/** Prévia na tela: as imagens viram data: (o quadro isolado só carrega data:). */
export function assinaturaParaPrevia(a: AssinaturaGuardada): string | null {
  if (!a.html) return null;
  let html = a.html;
  for (const img of a.imagens) html = html.split(`cid:${img.cid}"`).join(`data:${img.tipo};base64,${img.dados.toString("base64")}"`);
  return html;
}

/** A assinatura da pessoa da sessão (RLS: só a própria). */
export async function lerAssinatura(db: Db, personId: string): Promise<AssinaturaGuardada | null> {
  const [a] = await db
    .select({ texto: schema.emailSignatures.signature, html: schema.emailSignatures.signatureHtml })
    .from(schema.emailSignatures)
    .where(eq(schema.emailSignatures.personId, personId));
  if (!a || (!a.texto && !a.html)) return null;
  const imagens = a.html
    ? await db
        .select({ cid: schema.emailSignatureImages.contentId, tipo: schema.emailSignatureImages.contentType, dados: schema.emailSignatureImages.data })
        .from(schema.emailSignatureImages)
        .where(eq(schema.emailSignatureImages.personId, personId))
        .orderBy(asc(schema.emailSignatureImages.contentId))
    : [];
  return { texto: a.texto, html: a.html, imagens };
}

export const bytesDasImagens = (a: AssinaturaGuardada | null) => (a?.html ? a.imagens.reduce((t, i) => t + i.dados.length, 0) : 0);
