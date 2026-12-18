import { semAcento } from "./contatos-whatsapp.ts";

/**
 * Todos os emojis do painel (15/12/2026): o mesmo na caixa de escrever e nas reações, com pesquisa
 * em português, tom de pele e os usados por último na frente. A lista vem de `emojis-dados.ts`
 * (gerada), carregada só quando o painel ou a fileira de reações abre. Recentes e tom ficam só neste
 * navegador.
 */
export type Emoji = {
  emoji: string;
  nome: string;
  /** Palavras soltas do nome, das palavras-chave e dos atalhos (sem acento), para a pesquisa do painel. */
  busca: string[];
  /** Palavras-chave do CLDR inteiras ("chorando de rir"), sem acento: a sugestão ao digitar compara a expressão. */
  chaves: string[];
  /** O jeito de escrever do WhatsApp no Brasil que falta no CLDR ("joinha", "bom dia"), sem acento. */
  atalhos: string[];
  tom: boolean;
  /** Emoji 13 em diante: o aparelho pode não ter o desenho. */
  novo: boolean;
};
export type CategoriaDeEmojis = { nome: string; icone: string; emojis: Emoji[] };

/** Na ordem dos grupos de `emojis-dados.ts`. */
const CATEGORIAS = [
  { nome: "Rostos e emoções", icone: "😀" },
  { nome: "Pessoas e gestos", icone: "👍" },
  { nome: "Animais e natureza", icone: "🌿" },
  { nome: "Comida e bebida", icone: "☕" },
  { nome: "Viagens e lugares", icone: "🚚" },
  { nome: "Atividades", icone: "⚽" },
  { nome: "Objetos", icone: "💡" },
  { nome: "Símbolos", icone: "✅" },
  { nome: "Bandeiras", icone: "🏁" },
];
/** Os do dia a dia da empresa juntos (também estão nas categorias deles). */
export const TRABALHO =
  "🛠️ 🔧 🔩 ⚙️ 🧰 🪛 🔨 ⛏️ 🪚 🧪 🧯 🛢️ ⛽ 🚚 🚛 🚜 🏗️ 🏭 🚢 ⚓ ✈️ 🚗 🛻 📦 📋 📄 📑 📊 📈 📉 🗂️ 📁 📌 📍 📎 🖊️ ✏️ 📝 📅 📆 🗓️ ⏰ ⏱️ ⌛ 💼 💰 💵 🧾 💳 📞 📱 💻 🖨️ 📷 🔒 🔑 💡 🔋 🔌 🧲".split(" ");
/** A fileira de reações de quem ainda não reagiu pelo Omni (as mesmas do WhatsApp). */
export const REACOES = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

/** A fonte colorida de cada sistema (sem ela, alguns saem em preto e branco). */
export const FAMILIA_EMOJI = `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

const palavrasDe = (texto: string) => semAcento(texto).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Uma expressão sem acento, minúscula e com um espaço só entre as palavras. */
export const expressao = (texto: string) => semAcento(texto).trim().replace(/\s+/g, " ");
const expressoesDe = (lista: string) => (lista ? lista.split(",").map(expressao).filter(Boolean) : []);

/** Uma linha de `emojis-dados.ts`: emoji|nome|palavras-chave|marcas|atalhos (palavras e atalhos separados por vírgula). */
function daLinha(linha: string): Emoji {
  const [emoji = "", nome = "", chaves = "", marcas = "", atalhos = ""] = linha.split("|");
  return {
    emoji,
    nome,
    busca: [...new Set(palavrasDe(`${chaves} ${atalhos}`))],
    chaves: expressoesDe(chaves),
    atalhos: expressoesDe(atalhos),
    tom: marcas.includes("t"),
    novo: marcas.includes("n"),
  };
}

export function montarCategorias(grupos: readonly string[], aparece: (e: Emoji) => boolean = () => true): CategoriaDeEmojis[] {
  const categorias = CATEGORIAS.map((c, i) => ({ ...c, emojis: (grupos[i] ?? "").split("\n").map(daLinha).filter(aparece) }));
  const todos = new Map(categorias.flatMap((c) => c.emojis.map((e) => [e.emoji, e] as const)));
  const trabalho = TRABALHO.flatMap((e) => todos.get(e) ?? []);
  return [...categorias.slice(0, 2), { nome: "Trabalho", icone: "🛠️", emojis: trabalho }, ...categorias.slice(2)];
}

/**
 * O aparelho tem o desenho do emoji? Só para os mais novos (Emoji 13 em diante): sem ele, apareceria um
 * quadrado ou as partes soltas. Com desenho, a cor da letra não muda nada; quadrado muda. Partes
 * soltas saem mais largas que um emoji só.
 */
function conferirNoAparelho(): (e: Emoji) => boolean {
  const tela = document.createElement("canvas");
  tela.width = tela.height = 20;
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  if (!ctx) return () => true;
  ctx.font = `16px ${FAMILIA_EMOJI}`;
  ctx.textBaseline = "top";
  const largura = ctx.measureText("😀").width;
  const desenho = (emoji: string, cor: string) => {
    ctx.clearRect(0, 0, 20, 20);
    ctx.fillStyle = cor;
    ctx.fillText(emoji, 0, 0);
    return ctx.getImageData(0, 0, 20, 20).data.join();
  };
  return (e) => !e.novo || (ctx.measureText(e.emoji).width < largura * 1.8 && desenho(e.emoji, "#000") === desenho(e.emoji, "#fff"));
}

let carregando: Promise<CategoriaDeEmojis[]> | null = null;
/** A lista completa, só com o que este aparelho sabe desenhar (carregada uma vez). */
export function carregarEmojis(): Promise<CategoriaDeEmojis[]> {
  carregando ??= import("./emojis-dados.ts")
    .then((d) => montarCategorias(d.GRUPOS_DE_EMOJIS, conferirNoAparelho()))
    .catch((erro: unknown) => {
      carregando = null;
      throw erro;
    });
  return carregando;
}

/**
 * Pesquisa sem acento, pelo começo de cada palavra do nome ou das palavras de busca ("cora verm" acha
 * o coração vermelho). Primeiro o nome igual, depois quem tem as palavras inteiras ("sim" traz o
 * polegar antes de "símbolo de…"), o nome que tem o começo delas e o resto; no empate, a ordem do painel.
 */
export function buscarEmojis(categorias: CategoriaDeEmojis[], termo: string, limite = 200): Emoji[] {
  const procuradas = palavrasDe(termo);
  if (!procuradas.length) return [];
  const inteiro = procuradas.join(" ");
  const achados = new Map<string, { e: Emoji; nota: number }>();
  for (const e of categorias.flatMap((c) => c.emojis)) {
    if (achados.has(e.emoji)) continue;
    const nome = palavrasDe(e.nome);
    const palavras = [...nome, ...e.busca];
    const comecam = (lista: string[]) => procuradas.every((p) => lista.some((x) => x.startsWith(p)));
    if (!comecam(palavras)) continue;
    const nota = nome.join(" ") === inteiro ? 0 : procuradas.every((p) => palavras.includes(p)) ? 1 : comecam(nome) ? 2 : 3;
    achados.set(e.emoji, { e, nota });
  }
  return [...achados.values()].sort((a, b) => a.nota - b.nota).slice(0, limite).map((a) => a.e);
}

// ——— Tom de pele ———

/** Do padrão (amarelo) ao mais escuro. */
export const TONS = ["", "🏻", "🏼", "🏽", "🏾", "🏿"];
export const NOMES_DOS_TONS = ["Padrão", "Pele clara", "Pele morena clara", "Pele morena", "Pele morena escura", "Pele escura"];

/** O emoji com o tom em cada pessoa ou mão dele (o aperto de mão de 🧑‍🤝‍🧑 não leva tom). */
export function comTom(e: Pick<Emoji, "emoji" | "tom">, tom: string): string {
  if (!tom || !e.tom) return e.emoji;
  return e.emoji.replace(/(\p{Emoji_Modifier_Base})️?/gu, (tudo, base: string, i: number) => (base === "🤝" && i > 0 ? tudo : base + tom));
}
export const semTom = (emoji: string) => emoji.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "");

// ——— Usados por último ———

const CHAVE_RECENTES = "omni:emojis-recentes";
const CHAVE_REACOES = "omni:reacoes-recentes";
const CHAVE_TOM = "omni:emojis-tom";
const MAX_RECENTES = 24;

/** O último usado na frente, sem repetir. */
export const comRecente = (lista: readonly string[], emoji: string, limite = MAX_RECENTES) => [emoji, ...lista.filter((e) => e !== emoji)].slice(0, limite);

function ler(chave: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(chave) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === "string").slice(0, MAX_RECENTES) : [];
  } catch {
    return [];
  }
}
function guardar(chave: string, valor: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // Sem armazenamento: só não lembra.
  }
}

/** Os do painel: na caixa de escrever, nas reações e no editor de imagem. */
export const lerRecentes = () => ler(CHAVE_RECENTES);
export const guardarRecente = (emoji: string) => guardar(CHAVE_RECENTES, comRecente(lerRecentes(), emoji));

/** A fileira de reações: as minhas últimas na frente, completada com as do WhatsApp (o mesmo emoji em dois tons, só o último). */
export const fileiraDeReacoes = (usadas: readonly string[]) =>
  [...usadas, ...REACOES].filter((e, i, l) => l.findIndex((x) => semTom(x) === semTom(e)) === i).slice(0, REACOES.length);
export const lerReacoes = () => fileiraDeReacoes(ler(CHAVE_REACOES));
export function guardarReacao(emoji: string) {
  guardar(CHAVE_REACOES, comRecente(ler(CHAVE_REACOES), emoji, REACOES.length));
  guardarRecente(emoji);
}

export function lerTom(): string {
  const [tom = ""] = ler(CHAVE_TOM);
  return TONS.includes(tom) ? tom : "";
}
export const guardarTom = (tom: string) => guardar(CHAVE_TOM, [tom]);
