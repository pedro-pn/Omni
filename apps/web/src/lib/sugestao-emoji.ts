import { buscarEmojis, carregarEmojis, expressao, semTom, type CategoriaDeEmojis, type Emoji } from "./emojis.ts";

/**
 * Sugestão de emoji ao digitar (18/12/2026), como o teclado do Android e do iPhone: a palavra (ou a
 * expressão: "bom dia", "chorando de rir") encostada no cursor, igual a uma palavra-chave do Unicode
 * CLDR em português — as mesmas dos teclados — ou a um atalho do jeito do WhatsApp no Brasil ("kkk",
 * "joinha"), mostra o balão com os emojis; tocar troca a palavra pelo emoji. E, como no WhatsApp Web,
 * ":" seguido de duas letras ou mais (":sorr") pesquisa pelo começo das palavras, como o painel.
 */

export const MAX_SUGESTOES = 8;
/** Palavra-chave de mais que isto de emojis ("rosto", "bandeira", "homem", "mão") não sugere nada sozinha: só o nome igual. */
export const LIMITE_GENERICA = 30;
/** Com menos de 3 letras, só os atalhos; estas também pelo CLDR. */
const CURTAS = new Set(["ok", "oi", "s2"]);
/**
 * Palavras de ligação e comuns demais que o CLDR tem como palavra-chave ("para" das setas, "bom" e
 * "dia" de expressões): sozinhas, quase toda frase abria o balão com emojis sem nada a ver. Os
 * atalhos ("bom dia") e o nome igual continuam valendo.
 */
const COMUNS_DEMAIS = new Set(
  "para pra pro por sem com uma uns umas mais voce voces ser aqui ali nada que ele ela eles elas isso isto este esta esse essa meu minha seu sua dos das nos nas pelo pela tem ter foi vai vou era como mas tambem ate entao bem bom boa dia".split(" "),
);

export type IndiceDeSugestoes = {
  categorias: CategoriaDeEmojis[];
  /** Posição no painel (sem a aba Trabalho, que repete). */
  ordem: Map<string, number>;
  porNome: Map<string, Emoji[]>;
  porAtalho: Map<string, Emoji[]>;
  porChave: Map<string, Emoji[]>;
};

export type SugestaoDeEmoji = {
  modo: "palavra" | "dois-pontos";
  /** O trecho que o emoji substitui: [inicio, fim) no texto. */
  inicio: number;
  fim: number;
  /** O que foi digitado (sem acento): o balão dispensado com Esc só volta quando ele muda. */
  termo: string;
  emojis: Emoji[];
};

function juntar(mapa: Map<string, Emoji[]>, chave: string, e: Emoji) {
  const lista = mapa.get(chave);
  if (!lista) mapa.set(chave, [e]);
  else if (!lista.includes(e)) lista.push(e);
}

export function montarIndice(categorias: CategoriaDeEmojis[]): IndiceDeSugestoes {
  const ordem = new Map<string, number>();
  const porNome = new Map<string, Emoji[]>();
  const porAtalho = new Map<string, Emoji[]>();
  const porChave = new Map<string, Emoji[]>();
  for (const c of categorias) {
    if (c.nome === "Trabalho") continue;
    for (const e of c.emojis) {
      if (ordem.has(e.emoji)) continue;
      ordem.set(e.emoji, ordem.size);
      juntar(porNome, expressao(e.nome), e);
      for (const a of e.atalhos) juntar(porAtalho, a, e);
      for (const k of e.chaves) juntar(porChave, k, e);
    }
  }
  return { categorias, ordem, porNome, porAtalho, porChave };
}

let carregando: Promise<IndiceDeSugestoes> | null = null;
/** O índice, montado uma vez com a lista do painel (carregada só quando alguém começa a digitar). */
export function carregarIndice(): Promise<IndiceDeSugestoes> {
  carregando ??= carregarEmojis()
    .then(montarIndice)
    .catch((erro: unknown) => {
      carregando = null;
      throw erro;
    });
  return carregando;
}

const LETRAS = /^[\p{L}\p{N}]+$/u;
const ehLetra = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/**
 * Os emojis de uma expressão: os atalhos (o jeito do Brasil vale mais: "beijo" é 😘, não o casal que
 * o CLDR chama de "beijo"), o nome igual e as palavras-chave (as genéricas não).
 */
function daExpressao(indice: IndiceDeSugestoes, termo: string, palavras: number): Array<{ e: Emoji; fonte: number }> {
  const curta = palavras === 1 && termo.length < 3 && !CURTAS.has(termo);
  const comum = palavras === 1 && COMUNS_DEMAIS.has(termo);
  const achados: Array<{ e: Emoji; fonte: number }> = [];
  const vistos = new Set<string>();
  const por = (lista: Emoji[] | undefined, fonte: number) => {
    for (const e of lista ?? []) {
      if (vistos.has(e.emoji)) continue;
      vistos.add(e.emoji);
      achados.push({ e, fonte });
    }
  };
  por(indice.porAtalho.get(termo), 0);
  if (!curta) por(indice.porNome.get(termo), 1);
  const chave = indice.porChave.get(termo);
  if (!curta && !comum && chave && chave.length <= LIMITE_GENERICA) por(chave, 2);
  return achados;
}

/**
 * A sugestão para o texto com o cursor em `cursor` (null quando não há): a palavra encostada no
 * cursor (nada de letra logo depois dele), fora de link, @menção, /comando e `código`. A expressão
 * mais longa com emoji vale. `recentes`: os emojis que a pessoa usou por último (vão na frente, depois
 * dos atalhos e do nome igual).
 */
export function sugerirEmojis(indice: IndiceDeSugestoes, texto: string, cursor: number, recentes: readonly string[] = []): SugestaoDeEmoji | null {
  if (cursor <= 0 || cursor > texto.length || ehLetra(texto[cursor])) return null;
  const antes = texto.slice(0, cursor);
  // Dentro de `código` (ou de um bloco ```): o que está ali é para ficar como está.
  if ((antes.match(/`/g)?.length ?? 0) % 2 === 1) return null;

  // ":" + duas letras ou mais, no começo ou depois de um espaço: a pesquisa do painel.
  const dois = /(?:^|\s)(:([\p{L}\p{N}_]{2,40}))$/u.exec(antes);
  if (dois) {
    const termo = dois[2]!.replace(/_/g, " ");
    const emojis = buscarEmojis(indice.categorias, termo, MAX_SUGESTOES);
    return emojis.length ? { modo: "dois-pontos", inicio: cursor - dois[1]!.length, fim: cursor, termo: expressao(termo), emojis } : null;
  }

  // A palavra encostada no cursor e até duas antes dela, separadas por espaço.
  const pedacos: Array<{ palavra: string; inicio: number }> = [];
  let fim = cursor;
  for (let i = 0; i < 3; i += 1) {
    const m = /(\S+)(\s*)$/u.exec(antes.slice(0, fim));
    // A do cursor não tem espaço depois; entre as outras, espaço na mesma linha.
    if (!m || (i === 0 ? m[2] : !/^[ \t\u00a0]+$/.test(m[2]!))) break;
    const palavra = m[1]!;
    if (!LETRAS.test(palavra)) {
      // A palavra do cursor colada em outra coisa (link, @menção, /comando, *negrito*): nada.
      if (i === 0) return null;
      break;
    }
    const inicio = fim - m[0].length;
    pedacos.unshift({ palavra, inicio });
    fim = inicio;
  }
  if (!pedacos.length) return null;

  const posRecente = new Map(recentes.map((r, i) => [semTom(r), i] as const));
  for (let n = pedacos.length; n >= 1; n -= 1) {
    const usados = pedacos.slice(-n);
    const termo = expressao(usados.map((p) => p.palavra).join(" "));
    const achados = daExpressao(indice, termo, n);
    if (!achados.length) continue;
    const emojis = achados
      .sort(
        (a, b) =>
          a.fonte - b.fonte ||
          (posRecente.get(a.e.emoji) ?? Infinity) - (posRecente.get(b.e.emoji) ?? Infinity) ||
          (indice.ordem.get(a.e.emoji) ?? 0) - (indice.ordem.get(b.e.emoji) ?? 0),
      )
      .slice(0, MAX_SUGESTOES)
      .map((a) => a.e);
    return { modo: "palavra", inicio: usados[0]!.inicio, fim: cursor, termo, emojis };
  }
  return null;
}
