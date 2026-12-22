/**
 * Formatação de texto das mensagens (15/12/2026): a do WhatsApp — *negrito*, _itálico_, ~riscado~,
 * `código`, ```código```, "> citação", "- lista" e "1. lista" — e a do markdown comum na internet:
 * **negrito**, ***negrito e itálico***, ~~riscado~~, [link](https://…), # títulos, - [x] tarefas,
 * tabelas, --- e o bloco ```linguagem. Sublinhado (que o WhatsApp não tem): __assim__ ou <u>assim</u>.
 *
 * O texto guardado não muda: daqui sai só a árvore que a tela desenha. Regras do WhatsApp: a marca
 * abre depois de espaço ou pontuação e fecha antes de um deles, colada no texto e na mesma linha — por
 * isso "3*4*5", "foto_da_bomba_1.jpg" e "2 * 3 * 4" ficam como estão. Um asterisco só é negrito, como
 * no WhatsApp (no markdown seria itálico). Marca sem fechar fica escrita.
 */

export type MarcaDeTexto = "negrito" | "italico" | "sublinhado" | "riscado";

/** Um pedaço da linha. O texto vem pela posição no original: quem desenha põe os links e telefones nele. */
export type TrechoFormatado =
  | { tipo: "texto"; inicio: number; fim: number }
  | { tipo: "codigo"; codigo: string }
  | { tipo: "link"; url: string; filhos: TrechoFormatado[] }
  | { tipo: MarcaDeTexto; filhos: TrechoFormatado[] };

export type ItemDeLista = {
  /** Recuo: 0, 1, 2… */
  nivel: number;
  /** O número como foi escrito ("3."); null nos marcadores. */
  numero: string | null;
  /** Só em lista de tarefas. */
  feito?: boolean;
  filhos: TrechoFormatado[];
};

export type BlocoFormatado =
  | { tipo: "paragrafo"; linhas: TrechoFormatado[][] }
  | { tipo: "titulo"; nivel: number; filhos: TrechoFormatado[] }
  | { tipo: "lista"; itens: ItemDeLista[] }
  | { tipo: "citacao"; blocos: BlocoFormatado[] }
  | { tipo: "codigo"; linguagem: LinguagemDeCodigo | null; codigo: string }
  | { tipo: "tabela"; alinhamento: Array<"esquerda" | "centro" | "direita">; cabecalho: TrechoFormatado[][]; linhas: TrechoFormatado[][][] }
  | { tipo: "divisor" };

/** Trecho que a formatação não abre (link, telefone, marcação): posição no texto. */
export type Faixa = { inicio: number; fim: number };

/** Linguagem do bloco de código: o nome que aparece e o `id` para colorir (highlight.js). */
export type LinguagemDeCodigo = { id: string; nome: string };

const LINGUAGENS: Array<[id: string, nome: string, apelidos: string]> = [
  ["arduino", "Arduino", "arduino ino"],
  ["bash", "Shell", "bash sh shell zsh console"],
  ["c", "C", "c h"],
  ["cpp", "C++", "cpp c++ cc hpp cxx"],
  ["csharp", "C#", "csharp cs c#"],
  ["css", "CSS", "css scss"],
  ["dart", "Dart", "dart"],
  ["delphi", "Delphi", "delphi pascal pas"],
  ["diff", "Diff", "diff patch"],
  ["dockerfile", "Dockerfile", "dockerfile docker"],
  ["dos", "Prompt", "dos bat cmd"],
  ["excel", "Excel", "excel xls xlsx"],
  ["go", "Go", "go golang"],
  ["http", "HTTP", "http"],
  ["ini", "INI", "ini toml conf env"],
  ["java", "Java", "java"],
  ["javascript", "JavaScript", "javascript js jsx mjs node"],
  ["json", "JSON", "json jsonc"],
  ["kotlin", "Kotlin", "kotlin kt"],
  ["lua", "Lua", "lua"],
  ["markdown", "Markdown", "markdown md"],
  ["matlab", "MATLAB", "matlab octave"],
  ["nginx", "Nginx", "nginx"],
  ["php", "PHP", "php"],
  ["plaintext", "Texto", "text txt plaintext texto"],
  ["powershell", "PowerShell", "powershell ps1 pwsh"],
  ["python", "Python", "python py python3"],
  ["r", "R", "r"],
  ["ruby", "Ruby", "ruby rb"],
  ["rust", "Rust", "rust rs"],
  ["sql", "SQL", "sql pgsql postgres postgresql mysql tsql plsql"],
  ["swift", "Swift", "swift"],
  ["typescript", "TypeScript", "typescript ts tsx"],
  ["vbnet", "VB.NET", "vbnet vb"],
  ["vbscript", "VBA", "vba vbscript vbs"],
  ["xml", "HTML", "html xhtml svg vue"],
  ["xml", "XML", "xml"],
  ["yaml", "YAML", "yaml yml"],
];
const POR_APELIDO = new Map(LINGUAGENS.flatMap(([id, nome, apelidos]) => apelidos.split(" ").map((a) => [a, { id, nome }] as const)));
/** Os `id` de linguagem que a tela precisa saber colorir. */
export const LINGUAGENS_DE_CODIGO: readonly string[] = [...new Set(LINGUAGENS.map(([id]) => id))];

/** A linguagem pelo nome escrito depois do ``` ("C", "js", "C++"); null quando não é uma conhecida. */
export function linguagemDeCodigo(nome: string): LinguagemDeCodigo | null {
  return POR_APELIDO.get(nome.trim().toLowerCase()) ?? null;
}

const CERCA = "```";
const PALAVRA = /[\p{L}\p{N}]/u;
const ENDERECO = /(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** Marcas aninhadas além disto ficam escritas (texto feito para travar a tela). */
const MAX_ANINHADAS = 8;
const MAX_CITACOES = 5;

/**
 * Onde o endereço acaba, sem a marca que fecha depois dele ("*veja https://exemplo.com*"). `*`, `~` e
 * `` ` `` no fim nunca são do endereço; `_` só sai quando a linha abriu um itálico antes.
 */
export function fimDoEndereco(texto: string, inicio: number, fim: number): number {
  const antes = texto.slice(texto.lastIndexOf("\n", inicio - 1) + 1, inicio);
  const comItalico = /(?:^|[^\p{L}\p{N}_])_{1,2}(?:[^\s_]|$)/u.test(antes);
  let f = fim;
  while (f > inicio && ("*~`".includes(texto[f - 1]!) || (texto[f - 1] === "_" && comItalico))) f -= 1;
  // O que sobrou pode terminar na pontuação da frase ("_veja https://exemplo.com._").
  if (f < fim) while (f > inicio && ".,;:!?)]}'".includes(texto[f - 1]!)) f -= 1;
  return f;
}

const MARCAS: Array<{ marca: string; tipos: MarcaDeTexto[] }> = [
  { marca: "***", tipos: ["negrito", "italico"] },
  { marca: "**", tipos: ["negrito"] },
  { marca: "*", tipos: ["negrito"] },
  { marca: "___", tipos: ["sublinhado", "italico"] },
  { marca: "__", tipos: ["sublinhado"] },
  { marca: "_", tipos: ["italico"] },
  { marca: "~~", tipos: ["riscado"] },
  { marca: "~", tipos: ["riscado"] },
];
const LINK_MD = /\[([^\]\n]{1,500})\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/iy;
const SUBLINHADO_HTML = /<u>([^\n]+?)<\/u>/iy;

/** Lê o texto inteiro; `faixas`: trechos que a formatação não abre (além dos endereços com https:// ou www.). */
export function lerFormatacao(texto: string, faixas: Faixa[] = []): BlocoFormatado[] {
  return ler(texto, faixas, null);
}

/**
 * A formatação na caixa de escrever (22/12/2026): o que a mensagem vai mostrar, já enquanto a pessoa
 * escreve. As marcas continuam no texto (a caixa não as esconde, só as apaga); o trecho entre elas
 * ganha o estilo. Pela mesma leitura da mensagem: o que não vira formatação no balão não muda na caixa.
 */
export type EstiloNaCaixa = MarcaDeTexto | "codigo" | "link" | "titulo" | "citacao" | "marca";
/** Um pedaço do texto cru e os estilos dele (vazio: texto comum). Os pedaços cobrem o texto inteiro. */
export type PedacoNaCaixa = Faixa & { estilos: EstiloNaCaixa[] };
type RealceNaCaixa = Faixa & { estilo: EstiloNaCaixa };
type Anotar = ((r: RealceNaCaixa) => void) | null;
const ESTILOS_NA_CAIXA: EstiloNaCaixa[] = ["negrito", "italico", "sublinhado", "riscado", "codigo", "link", "titulo", "citacao", "marca"];

/** O texto em pedaços para a caixa de escrever desenhar; null quando nada nele é formatação. */
export function pedacosNaCaixa(texto: string): PedacoNaCaixa[] | null {
  // Um bit por estilo em cada posição: as marcas aninham pouco (MAX_ANINHADAS), então é linear no texto.
  const bits = new Uint16Array(texto.length);
  let algum = false;
  ler(texto, [], ({ inicio, fim, estilo }) => {
    const bit = 1 << ESTILOS_NA_CAIXA.indexOf(estilo);
    for (let i = Math.max(0, inicio); i < Math.min(fim, texto.length); i += 1) bits[i]! |= bit;
    algum ||= fim > inicio;
  });
  if (!algum) return null;
  const r: PedacoNaCaixa[] = [];
  for (let i = 0; i < texto.length; ) {
    let fim = i + 1;
    while (fim < texto.length && bits[fim] === bits[i]) fim += 1;
    r.push({ inicio: i, fim, estilos: ESTILOS_NA_CAIXA.filter((_, k) => bits[i]! & (1 << k)) });
    i = fim;
  }
  return r;
}

function ler(texto: string, faixas: Faixa[], anotar: Anotar): BlocoFormatado[] {
  const enderecos = [...texto.matchAll(ENDERECO)].map((m) => ({ inicio: m.index, fim: fimDoEndereco(texto, m.index, m.index + m[0].length) }));
  /** Posição → fim da faixa que começa ali (a mais comprida). */
  const fechadas = new Map<number, number>();
  for (const f of [...enderecos, ...faixas]) if (f.fim > (fechadas.get(f.inicio) ?? f.inicio)) fechadas.set(f.inicio, f.fim);

  const linhas: Faixa[] = [];
  for (let i = 0; i <= texto.length; ) {
    const n = texto.indexOf("\n", i);
    const fim = n < 0 ? texto.length : n;
    linhas.push({ inicio: i, fim: texto[fim - 1] === "\r" && fim > i ? fim - 1 : fim });
    i = fim + 1;
  }
  return lerBlocos(texto, linhas, fechadas, 0, anotar);
}

function lerBlocos(t: string, entrada: Faixa[], fechadas: Map<number, number>, citacoes: number, anotar: Anotar): BlocoFormatado[] {
  const linhas = [...entrada];
  const blocos: BlocoFormatado[] = [];
  const naLinha = (inicio: number, fim: number) => lerTrechos(t, inicio, fim, fechadas, 0, anotar);
  const juntar = (filhos: TrechoFormatado[]) => {
    const ultimo = blocos.at(-1);
    if (ultimo?.tipo === "paragrafo") ultimo.linhas.push(filhos);
    else blocos.push({ tipo: "paragrafo", linhas: [filhos] });
  };
  for (let i = 0; i < linhas.length; i += 1) {
    const l = linhas[i]!;
    const linha = t.slice(l.inicio, l.fim);

    // Bloco de código: a linha abre ``` e outra, mais embaixo, fecha (o texto em volta continua fora).
    const cerca = cercaAberta(linha);
    if (cerca !== null) {
      const fecha = linhas.findIndex((x, j) => j > i && t.slice(x.inicio, x.fim).includes(CERCA));
      if (fecha > 0) {
        const f = linhas[fecha]!;
        const posFecha = t.indexOf(CERCA, f.inicio);
        if (linha.slice(0, cerca).trim()) juntar(naLinha(l.inicio, l.inicio + cerca));
        const dentro = linhas.slice(i + 1, fecha).map((x) => t.slice(x.inicio, x.fim));
        const ultima = t.slice(f.inicio, posFecha);
        const abertura = linha.slice(cerca + CERCA.length);
        const { linguagem, resto } = separarLinguagem(abertura, [...dentro, ultima].join("\n"));
        const codigo = [...(resto.trim() ? [resto] : []), ...dentro, ...(ultima.trim() ? [ultima] : [])].join("\n");
        blocos.push({ tipo: "codigo", linguagem, codigo });
        if (anotar) cercado(anotar, l.inicio + cerca, abertura.length - resto.length, posFecha);
        // O que vem depois do fechamento, na mesma linha, continua a mensagem.
        const depois = posFecha + CERCA.length;
        if (t.slice(depois, f.fim).trim()) {
          linhas[fecha] = { inicio: depois, fim: f.fim };
          i = fecha - 1;
        } else i = fecha;
        continue;
      }
    }
    // ```sql SELECT 1``` numa linha só, com a linguagem: bloco também.
    const umaLinha = /^\s*```(?!`)(.+?)```\s*$/.exec(linha);
    if (umaLinha && !umaLinha[1]!.includes(CERCA)) {
      const { linguagem, resto } = separarLinguagem(umaLinha[1]!, null);
      if (linguagem && resto.trim()) {
        blocos.push({ tipo: "codigo", linguagem, codigo: resto.trim() });
        if (anotar) cercado(anotar, l.inicio + linha.indexOf(CERCA), umaLinha[1]!.length - resto.length, l.inicio + linha.trimEnd().length - CERCA.length);
        continue;
      }
    }
    if (/^>(?: |$)/.test(linha) && citacoes < MAX_CITACOES) {
      const dentro: Faixa[] = [];
      for (; i < linhas.length && /^>(?: |$)/.test(t.slice(linhas[i]!.inicio, linhas[i]!.fim)); i += 1) {
        const x = linhas[i]!;
        dentro.push({ inicio: Math.min(x.inicio + 2, x.fim), fim: x.fim });
        anotar?.({ inicio: x.inicio, fim: x.inicio + 1, estilo: "marca" });
        anotar?.({ inicio: x.inicio + 1, fim: x.fim, estilo: "citacao" });
      }
      i -= 1;
      blocos.push({ tipo: "citacao", blocos: lerBlocos(t, dentro, fechadas, citacoes + 1, anotar) });
      continue;
    }
    const titulo = /^(#{1,6})[ \t]+(?=\S)/.exec(linha);
    if (titulo) {
      anotar?.({ inicio: l.inicio, fim: l.inicio + titulo[1]!.length, estilo: "marca" });
      anotar?.({ inicio: l.inicio + titulo[0].length, fim: l.fim, estilo: "titulo" });
      blocos.push({ tipo: "titulo", nivel: titulo[1]!.length, filhos: naLinha(l.inicio + titulo[0].length, l.fim) });
      continue;
    }
    if (/^\s{0,3}(?:-{3,}|_{3,})\s*$/.test(linha)) {
      anotar?.({ inicio: l.inicio, fim: l.fim, estilo: "marca" });
      blocos.push({ tipo: "divisor" });
      continue;
    }
    const item = lerItem(linha);
    if (item) {
      const novo: ItemDeLista = { nivel: item.nivel, numero: item.numero, ...(item.feito === undefined ? {} : { feito: item.feito }), filhos: naLinha(l.inicio + item.tamanho, l.fim) };
      const ultimo = blocos.at(-1);
      if (ultimo?.tipo === "lista") ultimo.itens.push(novo);
      else blocos.push({ tipo: "lista", itens: [novo] });
      continue;
    }
    const seguinte = linhas[i + 1];
    const alinhamento = linha.includes("|") && seguinte ? lerSeparador(t.slice(seguinte.inicio, seguinte.fim)) : null;
    const cabecalho = alinhamento ? celulas(t, l) : [];
    if (alinhamento && cabecalho.length === alinhamento.length) {
      const corpo: TrechoFormatado[][][] = [];
      let j = i + 2;
      for (; j < linhas.length && t.slice(linhas[j]!.inicio, linhas[j]!.fim).includes("|"); j += 1) {
        const c = celulas(t, linhas[j]!);
        corpo.push(alinhamento.map((_, k) => (c[k] ? naLinha(c[k].inicio, c[k].fim) : [])));
      }
      blocos.push({ tipo: "tabela", alinhamento, cabecalho: cabecalho.map((c) => naLinha(c.inicio, c.fim)), linhas: corpo });
      i = j - 1;
      continue;
    }
    juntar(naLinha(l.inicio, l.fim));
  }
  return blocos;
}

/** Bloco de código na caixa: as cercas e o nome da linguagem apagados, o que fica entre elas como código. */
function cercado(anotar: (r: RealceNaCaixa) => void, abre: number, linguagem: number, fecha: number) {
  anotar({ inicio: abre, fim: abre + CERCA.length + linguagem, estilo: "marca" });
  anotar({ inicio: abre + CERCA.length, fim: fecha, estilo: "codigo" });
  anotar({ inicio: fecha, fim: fecha + CERCA.length, estilo: "marca" });
}

/** A posição do ``` que fica aberto na linha (sem par nela); null quando não há. */
function cercaAberta(linha: string): number | null {
  let aberta: number | null = null;
  for (let p = linha.indexOf(CERCA); p >= 0; p = linha.indexOf(CERCA, p + CERCA.length)) aberta = aberta === null ? p : null;
  return aberta;
}

const PARECE_CODIGO = /[;{}()[\]=<>$*"'|\\/]|\s-/;
/**
 * O que vem colado no ```: a linguagem e o resto da linha. Só as conhecidas; e, com o código na mesma
 * linha, só quando ele parece código ("```go home```" e "```texto importante```" continuam inteiros).
 * `abaixo`: as outras linhas do bloco; null quando ele é de uma linha só.
 */
function separarLinguagem(abertura: string, abaixo: string | null): { linguagem: LinguagemDeCodigo | null; resto: string } {
  const m = /^\s*([A-Za-z][\w+#.-]{0,19})(?:\s+|$)/.exec(abertura);
  const linguagem = m ? linguagemDeCodigo(m[1]!) : null;
  const resto = m ? abertura.slice(m[0].length) : abertura;
  const vale = resto.trim() ? linguagem?.id !== "plaintext" && PARECE_CODIGO.test(`${resto}\n${abaixo ?? ""}`) : abaixo !== null;
  return linguagem && vale ? { linguagem, resto } : { linguagem: null, resto: abertura };
}

function lerItem(linha: string): { nivel: number; numero: string | null; feito?: boolean; tamanho: number } | null {
  const m = /^([ \t]*)(?:([-*•])|(\d{1,3}[.)]))[ \t]+(?:\[([ xX])\][ \t]+)?(?=\S)/.exec(linha);
  if (!m) return null;
  // "- [ ]" é tarefa; em "1. [x]" o colchete é texto.
  if (m[4] !== undefined && !m[2]) return { nivel: recuo(m[1]!), numero: m[3]!, tamanho: m[0].lastIndexOf("[") };
  return { nivel: recuo(m[1]!), numero: m[3] ?? null, ...(m[4] === undefined ? {} : { feito: m[4] !== " " }), tamanho: m[0].length };
}
const recuo = (espacos: string) => Math.min(4, Math.floor(espacos.replaceAll("\t", "    ").length / 2));

/** "| --- | :-: |" → o alinhamento de cada coluna; null quando a linha não é o separador de uma tabela. */
function lerSeparador(linha: string): Array<"esquerda" | "centro" | "direita"> | null {
  if (!linha.includes("|")) return null;
  const partes = linha.trim().replace(/^\||\|$/g, "").split("|").map((p) => p.trim());
  if (!partes.every((p) => /^:?-{2,}:?$/.test(p))) return null;
  return partes.map((p) => (p.startsWith(":") && p.endsWith(":") ? "centro" : p.endsWith(":") ? "direita" : "esquerda"));
}

/** As células de uma linha da tabela, sem os espaços em volta (posições no texto). */
function celulas(t: string, l: Faixa): Faixa[] {
  let { inicio, fim } = semEspacos(t, l.inicio, l.fim);
  if (t[inicio] === "|") inicio += 1;
  if (fim > inicio && t[fim - 1] === "|") fim -= 1;
  const r: Faixa[] = [];
  for (let i = inicio, de = inicio; i <= fim; i += 1) {
    if (i < fim && t[i] !== "|") continue;
    r.push(semEspacos(t, de, i));
    de = i + 1;
  }
  return r;
}
function semEspacos(t: string, inicio: number, fim: number): Faixa {
  while (inicio < fim && /\s/.test(t[inicio]!)) inicio += 1;
  while (fim > inicio && /\s/.test(t[fim - 1]!)) fim -= 1;
  return { inicio, fim };
}

function lerTrechos(t: string, inicio: number, fim: number, fechadas: Map<number, number>, profundidade: number, anotar: Anotar): TrechoFormatado[] {
  const r: TrechoFormatado[] = [];
  /** Na caixa: as duas marcas em volta e o estilo no meio. */
  const entre = (de: number, abre: number, fecha: number, ate: number, estilos: EstiloNaCaixa[]) => {
    if (!anotar) return;
    anotar({ inicio: de, fim: abre, estilo: "marca" });
    for (const estilo of estilos) anotar({ inicio: abre, fim: fecha, estilo });
    anotar({ inicio: fecha, fim: ate, estilo: "marca" });
  };
  const texto = (de: number, ate: number) => {
    const ultimo = r.at(-1);
    if (de >= ate) return;
    if (ultimo?.tipo === "texto" && ultimo.fim === de) ultimo.fim = ate;
    else r.push({ tipo: "texto", inicio: de, fim: ate });
  };
  // Marca que já não achou onde fechar daqui para a frente: não procura de novo (texto comprido cheio de "*").
  const semPar = new Set<string>();
  let i = inicio;
  while (i < fim) {
    const c = t[i]!;
    if (c === "[") {
      LINK_MD.lastIndex = i;
      const m = LINK_MD.exec(t);
      if (m && i + m[0].length <= fim && profundidade < MAX_ANINHADAS) {
        r.push({ tipo: "link", url: m[2]!, filhos: lerTrechos(t, i + 1, i + 1 + m[1]!.length, fechadas, profundidade + 1, anotar) });
        entre(i, i + 1, i + 1 + m[1]!.length, i + m[0].length, ["link"]);
        i += m[0].length;
        continue;
      }
    }
    const fechada = fechadas.get(i);
    if (fechada !== undefined && fechada <= fim) {
      texto(i, fechada);
      i = fechada;
      continue;
    }
    if (c === "`") {
      const marca = t.startsWith(CERCA, i) ? CERCA : "`";
      const par = semPar.has(marca) ? -1 : t.indexOf(marca, i + marca.length);
      if (par > 0 && par + marca.length <= fim && t.slice(i + marca.length, par).trim()) {
        r.push({ tipo: "codigo", codigo: t.slice(i + marca.length, par) });
        entre(i, i + marca.length, par, par + marca.length, ["codigo"]);
        i = par + marca.length;
        continue;
      }
      if (par < 0 || par >= fim) semPar.add(marca);
      texto(i, Math.min(fim, i + marca.length));
      i += marca.length;
      continue;
    }
    if (c === "<") {
      SUBLINHADO_HTML.lastIndex = i;
      const m = SUBLINHADO_HTML.exec(t);
      if (m && i + m[0].length <= fim && profundidade < MAX_ANINHADAS) {
        r.push({ tipo: "sublinhado", filhos: lerTrechos(t, i + 3, i + 3 + m[1]!.length, fechadas, profundidade + 1, anotar) });
        entre(i, i + 3, i + 3 + m[1]!.length, i + m[0].length, ["sublinhado"]);
        i += m[0].length;
        continue;
      }
    }
    if (c === "*" || c === "_" || c === "~") {
      let n = 1;
      while (i + n < fim && t[i + n] === c) n += 1;
      const marca = MARCAS.find((m) => m.marca === t.slice(i, i + n));
      const abre = marca && profundidade < MAX_ANINHADAS && !semPar.has(marca.marca) && !PALAVRA.test(letraAntes(t, i)) && t[i - 1] !== "\\" && i + n < fim && !/\s/.test(t[i + n]!);
      const par = abre ? ondeFecha(t, i + n, fim, c, n, fechadas) : -1;
      if (marca && par >= 0) {
        const dentro = lerTrechos(t, i + n, par, fechadas, profundidade + 1, anotar);
        r.push(marca.tipos.reduceRight<TrechoFormatado[]>((filhos, tipo) => [{ tipo, filhos }], dentro)[0]!);
        entre(i, i + n, par, par + n, marca.tipos);
        i = par + n;
        continue;
      }
      if (abre) semPar.add(marca!.marca);
      texto(i, i + n);
      i += n;
      continue;
    }
    texto(i, i + 1);
    i += 1;
  }
  return r;
}

/** O caractere antes de `i` (inteiro, se for um par do UTF-16). */
const letraAntes = (t: string, i: number) => (i <= 0 ? "" : /[\udc00-\udfff]/.test(t[i - 1]!) ? t.slice(i - 2, i) : t[i - 1]!);

/** Onde a marca (o caractere `c`, `n` vezes) fecha: colada no texto, antes de espaço ou pontuação. -1 sem par. */
function ondeFecha(t: string, de: number, fim: number, c: string, n: number, fechadas: Map<number, number>): number {
  for (let j = de; j < fim; ) {
    const fechada = fechadas.get(j);
    if (fechada !== undefined) {
      j = fechada;
      continue;
    }
    // Código no meio: o que está nele não fecha marca nenhuma.
    if (t[j] === "`") {
      const marca = t.startsWith(CERCA, j) ? CERCA : "`";
      const par = t.indexOf(marca, j + marca.length);
      j = par > 0 && par < fim ? par + marca.length : j + marca.length;
      continue;
    }
    if (t[j] !== c) {
      j += 1;
      continue;
    }
    let k = 1;
    while (j + k < fim && t[j + k] === c) k += 1;
    // "*a **b***": as duas primeiras fecham a de dentro, e a última, esta.
    const serve = k === n || (k === 3 && n < 3);
    const depois = t.codePointAt(j + k);
    if (serve && j > de && !/\s/.test(t[j - 1]!) && !(depois !== undefined && PALAVRA.test(String.fromCodePoint(depois)))) return j + k - n;
    j += k;
  }
  return -1;
}

/** O texto sem as marcas, para as prévias e as notificações (listas, citações e tabelas numa forma simples). */
export function semFormatacao(texto: string): string;
export function semFormatacao(texto: string | null | undefined): string | null;
export function semFormatacao(original: string | null | undefined): string | null {
  if (original === null || original === undefined) return null;
  // Sem nada que pareça marca, o texto sai como veio (quase todas as mensagens).
  if (!/[*_~`>#|<[\-•]|\d[.)]/.test(original)) return original;
  // A prévia guarda só o começo do texto: o bloco de código cortado fecha no fim dela.
  const texto = original.split(CERCA).length % 2 === 0 ? `${original}\n${CERCA}` : original;
  const daLinha = (filhos: TrechoFormatado[]): string =>
    filhos.map((f) => (f.tipo === "texto" ? texto.slice(f.inicio, f.fim) : f.tipo === "codigo" ? f.codigo : daLinha(f.filhos))).join("");
  const dosBlocos = (blocos: BlocoFormatado[]): string =>
    blocos
      .flatMap((b): string[] => {
        switch (b.tipo) {
          case "paragrafo":
            return b.linhas.map(daLinha);
          case "titulo":
            return [daLinha(b.filhos)];
          case "lista":
            return b.itens.map((x) => `${"  ".repeat(x.nivel)}${x.numero ?? (x.feito === undefined ? "•" : x.feito ? "☑" : "☐")} ${daLinha(x.filhos)}`);
          case "citacao":
            return [dosBlocos(b.blocos)];
          case "codigo":
            return [b.codigo];
          case "tabela":
            return [b.cabecalho, ...b.linhas].map((l) => l.map(daLinha).join(" | "));
          case "divisor":
            return [];
        }
      })
      .join("\n");
  // Só uma linha ("---"): fica como veio, para a prévia não sair vazia.
  const limpo = dosBlocos(lerFormatacao(texto));
  return limpo.trim() ? limpo : original;
}
