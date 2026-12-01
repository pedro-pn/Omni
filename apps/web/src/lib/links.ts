/**
 * Links no texto das mensagens (01/12/2026), como o WhatsApp: com https:// ou www. e também o domínio
 * sozinho ("app.filtrovali.com.br", "exemplo.com/pagina") pela terminação. Ficam de fora o e-mail
 * (o domínio depois do @), números ("1.5") e nomes de arquivo — por isso a lista de terminações não
 * tem as que também são extensão (.zip, .mov, .sh, .py, .ai…).
 */
export const TERMINACOES = [
  "com", "net", "org", "br", "gov", "edu", "io", "app", "dev", "info", "biz", "co", "me", "tv",
  "pt", "us", "uk", "eu", "de", "es", "fr", "it", "ar", "cl", "mx", "uy",
  "online", "site", "store", "shop", "tech", "cloud", "digital", "blog", "xyz", "link", "page", "news", "club", "live",
] as const;

// Fim do link: tudo até um espaço, sem a pontuação do fim da frase.
const RESTO = `[^\\s<>"]*[^\\s<>".,;:!?)\\]}'"]`;
const COM_PREFIXO = `(?:https?:\\/\\/|www\\.)[^\\s<>"]+[^\\s<>".,;:!?)\\]}'"]`;
// Domínio sozinho: rótulos + terminação conhecida, sem letra, @ ou ".x" logo depois; porta e caminho opcionais.
const DOMINIO = `(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${TERMINACOES.join("|")})(?![\\w@-]|\\.[\\w-])(?::\\d{2,5})?(?:[/?#]${RESTO})?`;
const LINK = new RegExp(`(${COM_PREFIXO})|(${DOMINIO})`, "gi");
// Antes do domínio sozinho: nada de letra, @ (e-mail), ponto, hífen ou barra (meio de outro texto).
const ANTES_PROIBIDO = /[\w@./-]/;

export type PedacoDeTexto = { texto: string; href?: string };

/** O endereço que o link abre: https:// quando não veio com o protocolo. */
export function hrefDoLink(bruto: string): string {
  return /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`;
}

/** O texto em pedaços: texto puro e links (com o endereço que abrem). */
export function pedacosDeLinks(texto: string): PedacoDeTexto[] {
  const r: PedacoDeTexto[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(LINK)) {
    const inicio = m.index;
    const achado = m[0];
    // \b do link com prefixo; e o domínio sozinho não pode vir grudado em outra coisa.
    const antes = inicio > 0 ? texto[inicio - 1]! : "";
    if (m[1] ? /\w/.test(antes) : ANTES_PROIBIDO.test(antes)) continue;
    if (inicio > ultimo) r.push({ texto: texto.slice(ultimo, inicio) });
    r.push({ texto: achado, href: hrefDoLink(achado) });
    ultimo = inicio + achado.length;
  }
  if (ultimo < texto.length) r.push({ texto: texto.slice(ultimo) });
  return r;
}

/** Os links do texto (sem repetir), cada um com o endereço que abre. */
export function linksDoTexto(texto: string | null | undefined): Array<{ texto: string; href: string }> {
  if (!texto) return [];
  const vistos = new Set<string>();
  return pedacosDeLinks(texto).flatMap((p) => (p.href && !vistos.has(p.href) && vistos.add(p.href) ? [{ texto: p.texto, href: p.href }] : []));
}

/** Até onde o servidor busca a prévia (previaDeLink): link maior fica sem prévia. */
export const MAX_LINK_PREVIA = 2000;

/** Primeiro link do texto (para a prévia), só http(s), com endereço válido e dentro do limite. */
export function primeiroLink(texto: string | null): string | null {
  const l = linksDoTexto(texto)[0];
  if (!l || l.href.length > MAX_LINK_PREVIA) return null;
  try {
    const u = new URL(l.href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * A mesma ideia em expressão regular do Postgres (~*), para contar e filtrar as mensagens com link
 * em "Mídia, links e docs". Um pouco mais larga que a do navegador: a lista mostra o que o
 * navegador acha (linksDoTexto).
 */
export const LINK_POSTGRES = `(https?://|www\\.|(^|[^[:alnum:]_@./-])([[:alnum:]-]+\\.)+(${TERMINACOES.join("|")})([^[:alnum:]_@.-]|\\.([^[:alnum:]_-]|$)|$))`;
