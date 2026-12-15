import { bytesDe, comoLista, linkDaWeb, o, s } from "./leitura.ts";

/**
 * Resposta da Meta AI (15/12/2026): chega como `richResponseMessage` — quase sempre encaminhada, dentro
 * de `botForwardedMessage` — e o Omni a mostrava como "Mensagem que o Omni ainda não mostra". O texto
 * vem em partes (texto em markdown, tabela, código, fórmula, imagem, mapa) e as fontes citadas, só no
 * JSON do `unifiedResponse`.
 */

export type FonteDaMetaAi = { titulo: string; site?: string; url: string };

const MAX_FONTES = 10;
/** O detalhe da mensagem inteiro cabe em 4096 bytes no banco (CHECK da 0097): as fontes param antes. */
const MAX_BYTES_DAS_FONTES = 3000;
const MAX_BYTES_DO_JSON = 1_000_000;
/** Imagem, mapa e vídeos da resposta: o Omni não mostra, e diz onde ver (nunca some em silêncio). */
const SO_NO_CELULAR = "[Imagem, mapa ou vídeo: veja no celular]";

/** Markdown da Meta AI → a formatação do WhatsApp (*negrito*, _itálico_, ~riscado~). Código fica como veio. */
export function markdownParaWhatsApp(md: string): string {
  return md
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((pedaco, i) => {
      if (i % 2) return pedaco;
      return pedaco
        .replace(/^([ \t]*)\*[ \t]+/gm, "$1- ")
        .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
        .replace(/^#{1,6}[ \t]+(.+?)[ \t]*$/gm, (_, titulo: string) => `**${titulo.replaceAll("**", "")}**`)
        // Itálico antes do negrito: o asterisco sozinho só pode ser o do markdown.
        .replace(/(?<![*\w])\*(?![*\s])([^*\n]+?)(?<!\s)\*(?![*\w])/g, "_$1_")
        .replace(/\*\*(?!\s)([^\n]+?)(?<!\s)\*\*/g, "*$1*")
        .replace(/~~(?!\s)([^\n]+?)(?<!\s)~~/g, "~$1~");
    })
    .join("");
}

/** Uma parte da resposta em texto; o que é só visual vira o aviso. */
function parteEmTexto(x: Record<string, unknown>): string | null {
  if (x.tableMetadata) {
    const t = o(x.tableMetadata);
    const linhas = comoLista(t.rows).flatMap((r) => {
      const celulas = comoLista(o(r).items).map((c) => (typeof c === "string" ? markdownParaWhatsApp(c).trim().replace(/\s+/g, " ").replaceAll("|", "/") : ""));
      return celulas.some(Boolean) ? [celulas] : [];
    });
    // Tabela em markdown, que a tela desenha (@omni/core, formatacao.ts); a primeira linha é o cabeçalho.
    const colunas = Math.max(0, ...linhas.map((l) => l.length));
    const tabela = linhas.map((l) => `| ${Array.from({ length: colunas }, (_, i) => l[i] ?? "").join(" | ")} |`);
    if (colunas > 1) tabela.splice(1, 0, `|${" --- |".repeat(colunas)}`);
    const titulo = s(t.title, 200);
    return [...(titulo ? [`*${titulo}*`] : []), ...(colunas > 1 ? tabela : linhas.flat())].join("\n") || null;
  }
  if (x.codeMetadata) {
    const codigo = comoLista(o(x.codeMetadata).codeBlocks)
      .map((b) => (typeof o(b).codeContent === "string" ? (o(b).codeContent as string) : ""))
      .join("");
    const linguagem = s(o(x.codeMetadata).codeLanguage, 20)?.match(/^[\w+#.-]+$/)?.[0] ?? "";
    return codigo.trim() ? `\`\`\`${linguagem}\n${codigo.trimEnd()}\n\`\`\`` : null;
  }
  if (x.latexMetadata) {
    const l = o(x.latexMetadata);
    return s(l.text) ?? (comoLista(l.expressions).flatMap((e) => s(o(e).latexExpression) ?? []).join("\n") || null);
  }
  if (typeof x.messageText === "string") return markdownParaWhatsApp(x.messageText).trim() || null;
  return ["gridImageMetadata", "imageMetadata", "dynamicMetadata", "mapMetadata", "contentItemsMetadata"].some((k) => x[k]) ? SO_NO_CELULAR : null;
}

/** As fontes citadas no texto, sem repetir o endereço. */
function fontesCitadas(unificada: unknown): FonteDaMetaAi[] {
  const bytes = bytesDe(o(unificada).data);
  if (!bytes || bytes.length > MAX_BYTES_DO_JSON) return [];
  let json: Record<string, unknown>;
  try {
    json = o(JSON.parse(bytes.toString("utf8")));
  } catch {
    return [];
  }
  const fontes: FonteDaMetaAi[] = [];
  const citacoes = comoLista(json.sections).flatMap((x) => comoLista(o(o(o(x).view_model).primitive).inline_entities).map((e) => o(o(e).metadata)));
  for (const c of citacoes) {
    const brutas = comoLista(c.sources).length
      ? comoLista(c.sources).map((f) => ({ titulo: o(f).source_subtitle, site: o(f).source_display_name, url: o(f).source_url }))
      : [{ titulo: c.reference_title, site: c.reference_display_name, url: c.reference_url }];
    for (const b of brutas) {
      const url = linkDaWeb(b.url);
      if (!url || fontes.some((f) => f.url === url)) continue;
      const site = s(b.site, 60);
      const fonte: FonteDaMetaAi = { titulo: s(b.titulo, 120) ?? site ?? new URL(url).hostname, ...(site ? { site } : {}), url };
      if (fontes.length >= MAX_FONTES) return fontes;
      // Endereço comprido demais fica de fora; as outras ainda podem caber.
      if (Buffer.byteLength(JSON.stringify([...fontes, fonte])) <= MAX_BYTES_DAS_FONTES) fontes.push(fonte);
    }
  }
  return fontes;
}

/** Lê a resposta da Meta AI (mensagem já sem o invólucro); null quando não é uma, ou quando não traz nada que se mostre. */
export function respostaDaMetaAi(m: Record<string, unknown>): { texto: string; fontes: FonteDaMetaAi[] } | null {
  if (!("richResponseMessage" in m)) return null;
  const r = o(m.richResponseMessage);
  const partes = comoLista(r.submessages).flatMap((x) => parteEmTexto(o(x)) ?? []);
  // Várias imagens seguidas: um aviso só.
  const texto = s(partes.filter((p, i) => p !== SO_NO_CELULAR || partes[i - 1] !== p).join("\n\n"));
  return texto ? { texto, fontes: fontesCitadas(r.unifiedResponse) } : null;
}
