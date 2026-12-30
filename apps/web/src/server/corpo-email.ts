import type { AnexoParaEnviar } from "@omni/integrations/graph";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";

import { ErroParaTela } from "../lib/erros.ts";
import { bytesDasImagens, FONTE, limparEstilo, montarCorpo, textoDoHtml, tipoDaImagem, type AssinaturaGuardada, type ImagemEmbutida, type MensagemFormatada } from "./assinatura-email.ts";
import { MAX_ANEXOS_BYTES } from "../lib/limite-anexos-email.ts";
import { lerAnexos, type anexosSchema } from "./email-anexos.ts";

/**
 * Corpo formatado dos e-mails (22/12/2026). O editor da tela manda o HTML da mensagem com as imagens à
 * parte (`cid:imagem-N.ext`); aqui ele é limpo de novo (nunca confiar no que veio da tela) e ganha os
 * estilos no próprio elemento: quem lê é o Outlook, o Gmail, o celular, sem o CSS do Omni. As imagens
 * vão embutidas (cid:), como as da assinatura.
 */

export const MAX_HTML = 400_000;
export const MAX_TEXTO = 20_000;
/** Com os 10 anexos, cabe no limite de 20 do registro de envio (0064). */
export const MAX_IMAGENS_DO_CORPO = 10;
const CID_IMAGEM = /^imagem-\d{1,2}\.(png|jpg|gif)$/;

/** O que a tela manda como mensagem: o HTML do editor e as imagens; `texto` é o das telas de antes do editor. */
export const mensagemSchema = {
  texto: z.string().trim().max(MAX_TEXTO, "Mensagem grande demais.").default(""),
  html: z.string().max(MAX_HTML, "Mensagem grande demais: tire parte da formatação ou do texto.").optional(),
  imagens: z
    .array(z.object({ cid: z.string().regex(CID_IMAGEM), base64: z.string().max(Math.ceil((MAX_ANEXOS_BYTES * 4) / 3) + 8, "Uma das imagens da mensagem é grande demais.") }))
    .max(MAX_IMAGENS_DO_CORPO, "Até 10 imagens na mensagem.")
    .default([]),
};

const TAGS = ["p", "div", "span", "br", "b", "strong", "i", "em", "u", "s", "sub", "sup", "a", "img", "table", "thead", "tbody", "tr", "td", "th", "colgroup", "col", "hr", "h1", "h2", "h3", "ul", "ol", "li", "blockquote", "code", "pre"];

/** Só estilo de texto, caixa e tabela: nada que posicione ou esconda (position, display…). */
const PROPRIEDADES = /^(color|background|background-color|font-family|font-size|font-weight|font-style|text-decoration|text-align|line-height|margin(-\w+)?|padding(-\w+)?|border(-\w+)*|width|height|min-width|max-width|vertical-align|list-style-type|white-space)\s*:/i;

/** O estilo de cada elemento, antes do que a pessoa escolheu (que vem depois e vale mais). */
const PADRAO: Record<string, string> = {
  p: "margin:0",
  h1: "margin:0;font-size:20pt;font-weight:600",
  h2: "margin:0;font-size:16pt;font-weight:600",
  h3: "margin:0;font-size:13pt;font-weight:600",
  ul: "margin:0;padding-left:24pt",
  ol: "margin:0;padding-left:24pt",
  blockquote: "margin:0 0 0 6pt;padding:0 0 0 9pt;border-left:3px solid #cccccc;color:#444444",
  hr: "border:0;border-top:1px solid #bbbbbb;margin:8pt 0",
  code: "font-family:Consolas,'Courier New',monospace;background-color:#f2f2f2",
  pre: "margin:0;padding:8px;font-family:Consolas,'Courier New',monospace;background-color:#f2f2f2;white-space:pre-wrap",
  a: "color:#0563c1",
  table: "border-collapse:collapse",
  // A célula não herda a fonte em alguns leitores (Outlook, Gmail): vai nela.
  td: `${FONTE};padding:4px 8px;vertical-align:top`,
  th: `${FONTE};padding:4px 8px;vertical-align:top;font-weight:600;text-align:left;background-color:#f2f2f2`,
};

const BORDA = "border:1px solid #a6a6a6";

/** Limpa o HTML do editor. `cids`: as imagens que vieram junto (as outras saem). */
export function limparCorpo(html: string, cids: ReadonlySet<string>): { html: string; usadas: string[] } {
  const usadas = new Set<string>();
  const limpo = sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "style"],
      img: ["src", "alt", "width", "height", "style"],
      table: ["style", "cellpadding", "cellspacing", "border", "data-sem-bordas"],
      td: ["style", "colspan", "rowspan", "width", "align", "valign", "bgcolor"],
      th: ["style", "colspan", "rowspan", "width", "align", "valign", "bgcolor"],
      ol: ["style", "start", "type"],
      col: ["style", "width"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["cid"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    nonTextTags: ["script", "style", "noscript", "textarea", "option", "title", "xml", "head"],
    transformTags: {
      img: (_tag, attribs) => {
        const cid = /^cid:(.+)$/i.exec((attribs.src ?? "").trim())?.[1]?.toLowerCase() ?? "";
        if (!cids.has(cid)) return { tagName: "omni-sem-imagem", attribs: {} };
        usadas.add(cid);
        const n = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? String(Math.round(Number(v))) : null);
        const largura = n(attribs.width);
        const altura = n(attribs.height);
        // A largura no atributo é a que o Outlook do Windows respeita.
        return { tagName: "img", attribs: { src: `cid:${cid}`, alt: attribs.alt ?? "", ...(largura ? { width: largura } : {}), ...(altura ? { height: altura } : {}), style: "max-width:100%" } };
      },
      "*": (tagName, attribs) => {
        const a = { ...attribs };
        // Largura da coluna (o editor guarda em colwidth): vira a largura da célula.
        if ((tagName === "td" || tagName === "th") && a.colwidth) {
          const larguras = a.colwidth.split(",").map(Number);
          if (larguras.every((l) => Number.isFinite(l) && l > 0)) a.width = String(larguras.reduce((t, l) => t + l, 0));
        }
        if (tagName === "table") Object.assign(a, { cellspacing: "0", cellpadding: "0", border: "0" });
        const padrao = PADRAO[tagName];
        if (padrao) a.style = a.style ? `${padrao};${a.style}` : padrao;
        return { tagName, attribs: a };
      },
    },
  });
  // Bordas: cada célula leva a sua, a não ser nas tabelas "sem bordas" (as de dentro não contam para a de fora).
  const semBordas: boolean[] = [];
  const html2 = limpo
    .replace(/<(\/?)(table|td|th)\b([^>]*)>/g, (tudo, fecha: string, tag: string, resto: string) => {
      if (tag === "table") {
        if (fecha) semBordas.pop();
        else semBordas.push(/\sdata-sem-bordas="/.test(resto));
        return tudo.replace(/\sdata-sem-bordas="[^"]*"/, "");
      }
      return fecha || semBordas.at(-1) ? tudo : `<${tag}${resto.replace(/style="/, `style="${BORDA};`)}>`;
    })
    .replace(/\sstyle="([^"]*)"/g, (_t, estilo: string) => {
      const novo = limparEstilo(estilo.replace(/&quot;/g, '"').replace(/&amp;/g, "&"))
        .split(";")
        .filter((d) => PROPRIEDADES.test(d))
        .join(";");
      return novo ? ` style="${novo.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"` : "";
    })
    // Linha em branco: sem nada dentro, o parágrafo some na leitura.
    .replace(/<(p|h[1-3])((?:\s[^>]*)?)><\/\1>/g, "<$1$2>&nbsp;</$1>");
  return { html: html2, usadas: [...usadas] };
}

type Mensagem = { texto: string; html?: string | undefined; imagens: { cid: string; base64: string }[] };

/** A mensagem pronta para montar: o HTML limpo, o texto dele (registro do envio) e as imagens conferidas. */
export function lerMensagem(m: Mensagem): MensagemFormatada {
  if (m.html === undefined) return { html: null, texto: m.texto, imagens: [] };
  const imagens = m.imagens.map((i): ImagemEmbutida => {
    const dados = Buffer.from(i.base64, "base64");
    const tipo = tipoDaImagem(dados);
    if (!tipo) throw new ErroParaTela("Uma das imagens da mensagem não é PNG, JPEG ou GIF.");
    return { cid: i.cid, tipo, dados };
  });
  const { html, usadas } = limparCorpo(m.html, new Set(imagens.map((i) => i.cid)));
  const texto = textoDoHtml(html);
  if (texto.length > MAX_TEXTO) throw new ErroParaTela("Mensagem grande demais: até 20.000 caracteres.");
  return { html, texto, imagens: imagens.filter((i) => usadas.includes(i.cid)) };
}

/**
 * Tudo o que o envio precisa: o corpo com a assinatura, os anexos (com as imagens embutidas) e o
 * registro (sem o conteúdo). `podeVazia`: encaminhar vai sem mensagem.
 */
export function prepararEmail(
  data: Mensagem & { anexos: z.infer<typeof anexosSchema> },
  assinatura: AssinaturaGuardada | null,
  podeVazia = false,
): { corpo: ReturnType<typeof montarCorpo>; anexos: AnexoParaEnviar[]; registro: { nome: string; tipo: string; tamanho: number }[] } {
  const mensagem = lerMensagem(data);
  if (!podeVazia && !mensagem.texto && !mensagem.imagens.length) throw new ErroParaTela("Escreva a mensagem.");
  const bytes = mensagem.imagens.reduce((t, i) => t + i.dados.length, 0);
  const { anexos, registro } = lerAnexos(data.anexos, bytesDasImagens(assinatura) + bytes);
  const corpo = montarCorpo(mensagem, assinatura);
  return {
    corpo,
    anexos: [...anexos, ...corpo.embutidas],
    registro: [...registro, ...mensagem.imagens.map((i) => ({ nome: i.cid, tipo: i.tipo, tamanho: i.dados.length }))],
  };
}
