/**
 * Formatar o que está sendo escrito (15/12/2026): põe ou tira as marcas do texto selecionado, como a
 * barra do WhatsApp Web. Aqui só a conta; quem mexe na caixa é components/comum/CampoFormatado.tsx.
 */

export type Formato = "negrito" | "italico" | "sublinhado" | "riscado" | "codigo" | "lista" | "numerada" | "citacao";

/** Trocar [inicio, fim) por `novo` e deixar [selInicio, selFim) selecionado. */
export type Troca = { inicio: number; fim: number; novo: string; selInicio: number; selFim: number };

const MARCA = { negrito: "*", italico: "_", sublinhado: "__", riscado: "~", codigo: "`" } as const;
const CERCA = "```";
/** Marcador de lista, citação ou título no começo da linha: a marca entra depois dele. */
const COMECO = /^[ \t]*(?:(?:[-*•]|\d{1,3}[.)]|>|#{1,6})[ \t]+(?:\[[ xX]\][ \t]+)?)*/;

export function aplicarFormato(texto: string, inicio: number, fim: number, formato: Formato): Troca {
  if (formato === "lista" || formato === "numerada" || formato === "citacao") return nasLinhas(texto, inicio, fim, formato);
  // Espaço ou quebra nas pontas fica de fora: a marca precisa estar colada no texto.
  while (inicio < fim && /\s/.test(texto[inicio]!)) inicio += 1;
  while (fim > inicio && /\s/.test(texto[fim - 1]!)) fim -= 1;
  const marca = MARCA[formato];
  const n = marca.length;
  if (inicio === fim) return { inicio, fim, novo: marca + marca, selInicio: inicio + n, selFim: inicio + n };
  const trecho = texto.slice(inicio, fim);

  if (formato === "codigo" && trecho.includes("\n")) {
    const dentro = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(trecho);
    if (dentro) return { inicio, fim, novo: dentro[1]!, selInicio: inicio, selFim: inicio + dentro[1]!.length };
    // O bloco abre e fecha em linhas só dele.
    const antes = inicio > 0 && texto[inicio - 1] !== "\n" ? "\n" : "";
    const depois = fim < texto.length && texto[fim] !== "\n" ? "\n" : "";
    const de = inicio + antes.length + CERCA.length + 1;
    return { inicio, fim, novo: `${antes}${CERCA}\n${trecho}\n${CERCA}${depois}`, selInicio: de, selFim: de + trecho.length };
  }

  // A marca em volta da seleção (selecionou só o texto de "*texto*"): tira.
  if (marcadoPorFora(texto, inicio, fim, marca)) {
    return { inicio: inicio - n, fim: fim + n, novo: trecho, selInicio: inicio - n, selFim: fim - n };
  }
  // Cada linha leva a sua: a marca não atravessa a quebra.
  const linhas = trecho.split("\n").map((l, i) => {
    const comeco = i > 0 || inicio === 0 || texto[inicio - 1] === "\n" ? COMECO.exec(l)![0] : "";
    const fimDela = l.trimEnd().length;
    return { comeco, meio: l.slice(comeco.length, Math.max(comeco.length, fimDela)), resto: l.slice(Math.max(comeco.length, fimDela)) };
  });
  const tirar = linhas.every((l) => !l.meio || marcado(l.meio, marca));
  const novo = linhas.map((l) => `${l.comeco}${!l.meio ? "" : tirar ? l.meio.slice(n, -n) : marcado(l.meio, marca) ? l.meio : marca + l.meio + marca}${l.resto}`).join("\n");
  // Uma linha só: fica selecionado o texto, sem as marcas, para dar para somar outra.
  if (linhas.length === 1 && !tirar) return { inicio, fim, novo, selInicio: inicio + linhas[0]!.comeco.length + n, selFim: inicio + novo.length - linhas[0]!.resto.length - n };
  return { inicio, fim, novo, selInicio: inicio, selFim: inicio + novo.length };
}

/** O trecho já está entre as marcas? */
function marcado(t: string, marca: string): boolean {
  if (t.length <= marca.length * 2 || !t.startsWith(marca) || !t.endsWith(marca)) return false;
  const c = marca[0]!;
  let antes = 0;
  while (t[antes] === c) antes += 1;
  if (antes === t.length) return false;
  let depois = 0;
  while (t[t.length - 1 - depois] === c) depois += 1;
  // "*a* e *b*" não é um negrito só.
  if (marca !== "__" && t.slice(antes, t.length - depois).includes(marca)) return false;
  return vale(Math.min(antes, depois), marca);
}
/** A marca nas duas pontas, por fora da seleção. */
function marcadoPorFora(t: string, inicio: number, fim: number, marca: string): boolean {
  const c = marca[0]!;
  let antes = 0;
  while (t[inicio - 1 - antes] === c) antes += 1;
  let depois = 0;
  while (t[fim + depois] === c) depois += 1;
  return vale(Math.min(antes, depois), marca);
}
/** "_" é itálico, "__" é sublinhado e "___", os dois. */
const vale = (quantas: number, marca: string) => (marca === "_" ? quantas === 1 || quantas === 3 : quantas >= marca.length);

function nasLinhas(texto: string, inicio: number, fim: number, formato: "lista" | "numerada" | "citacao"): Troca {
  const de = texto.lastIndexOf("\n", inicio - 1) + 1;
  const quebra = texto.indexOf("\n", fim > inicio && texto[fim - 1] === "\n" ? fim - 1 : fim);
  const ate = quebra < 0 ? texto.length : quebra;
  const linhas = texto.slice(de, ate).split("\n");
  const tem = formato === "lista" ? /^([ \t]*)[-*•] / : formato === "numerada" ? /^([ \t]*)\d{1,3}[.)] / : /^()> /;
  const vazia = (l: string) => linhas.length > 1 && !l.trim();
  const tirar = linhas.every((l) => vazia(l) || tem.test(l));
  let numero = 0;
  const novas = linhas.map((l) => {
    if (vazia(l)) return l;
    if (tirar) return l.replace(tem, "$1");
    if (formato === "citacao") return `> ${l}`;
    numero += 1;
    // Trocar de lista para numerada (e o contrário) não soma marcador.
    return l.replace(/^([ \t]*)(?:[-*•] |\d{1,3}[.)] )?/, `$1${formato === "lista" ? "-" : `${numero}.`} `);
  });
  const novo = novas.join("\n");
  // Sem seleção, o cursor continua no mesmo lugar do texto.
  if (inicio === fim) {
    const cursor = Math.max(de, inicio + novo.length - (ate - de));
    return { inicio: de, fim: ate, novo, selInicio: cursor, selFim: cursor };
  }
  return { inicio: de, fim: ate, novo, selInicio: de, selFim: de + novo.length };
}

type Tecla = { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
/** Ctrl (no Mac, Command: lá o Ctrl+B e o Ctrl+E andam no texto) + B, I, E e Shift+X; U só onde há sublinhado. */
export function formatoDoAtalho(t: Tecla, sublinhado: boolean, mac: boolean): Formato | null {
  if (t.altKey || (mac ? !t.metaKey || t.ctrlKey : !t.ctrlKey || t.metaKey)) return null;
  const letra = t.key.toLowerCase();
  if (t.shiftKey) return letra === "x" ? "riscado" : null;
  return letra === "b" ? "negrito" : letra === "i" ? "italico" : letra === "e" ? "codigo" : letra === "u" && sublinhado ? "sublinhado" : null;
}
