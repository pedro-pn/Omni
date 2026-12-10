import { dddValido } from "./contatos.ts";

/**
 * Telefones escritos de qualquer jeito numa mensagem (09/12/2026), para virarem um toque que abre a
 * conversa no WhatsApp: com DDI ("+55 47 99999-0000", "55 47 9 9999-0000", "0055…", "+1 (555)
 * 123-4567"), só com DDD ("(47) 99999-0000", "047 99999-0000", "0xx47 9999-0000", com o código da
 * operadora "0 21 47 99999-0000"), sem DDD ("99999-0000": o DDD de quem escreveu) e corrido
 * ("47999990000"). Sem DDI, é do Brasil. Separadores: espaço, ponto, hífen, travessão, parênteses e
 * os caracteres invisíveis que o celular põe ao copiar um número.
 *
 * Fica de fora o que só parece telefone: CPF, CNPJ, CEP, datas, valores e números de pedido (o
 * último bloco de um telefone brasileiro formatado tem 4 dígitos; nada logo depois de "CPF",
 * "pedido", "NF"…; corrido, só celular com DDD); fixo e número sem DDD só formatados.
 */

/** Invisíveis que o WhatsApp e o celular põem em volta de um número copiado (direção do texto, largura zero). */
const INVISIVEL = "\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069\\ufeff";
const ESPACO = `[ \\t\\u00a0\\u2007\\u202f${INVISIVEL}]`;
const SEP = `[ \\t\\u00a0\\u2007\\u202f${INVISIVEL}.\\-\\u2010-\\u2015\\u2212()]`;

/**
 * Trecho com cara de número: "+", "(" ou "(+" opcionais, dígitos e até 4 separadores entre eles, e o
 * "xx" do "0xx" (discagem com a operadora a escolher). Sempre termina num dígito.
 */
const CANDIDATO = new RegExp(
  `(?:\\+${ESPACO}?|\\(${ESPACO}?\\+?${ESPACO}?)?\\d(?:\\d|${SEP}{1,4}(?=\\d)|(?<=0)${ESPACO}?[xX]{2}(?=${SEP}{0,3}\\d))*`,
  "gu",
);
const INVISIVEIS = new RegExp(`[${INVISIVEL}]`, "gu");
const UM_ESPACO = new RegExp(`^${ESPACO}$`, "u");
/** Espaço de verdade entre dois blocos: lá o trecho pode ter dois números ("47 3333-4444 99999-0000"). */
const ESPACO_VISIVEL = /[ \t   ]/u;
/** Antes do número: nada de letra, dígito, @ (e-mail, marcação), # (pedido) ou moeda. */
const ANTES_PROIBIDO = /[\p{L}\p{N}@#$€£&=%\\]/u;
/** Depois: nada de letra, dígito, @, % ou unidade; nem ".5" (decimal, versão). A vírgula separa números: "47 3333-4444,47 99999-0000". */
const DEPOIS_PROIBIDO = /^(?:[\p{L}\p{N}@%$€°º]|\.\d)/u;
/** Número logo depois disto não é telefone. */
const ROTULO_DE_OUTRO_NUMERO =
  /(?:^|[^\p{L}])(?:cpf|cnpj|rg|protocolo|pedido|nf-?e?|nota(?:\s+fiscal)?|boleto|c[oó]d(?:igo)?|matr[ií]cula|conta|ag[eê]ncia|chamado|ticket|s[eé]rie|lote|ordem)\.?(?:\s*n[º°o]\.?)?[\s:#=-]*$/iu;
/** Mais blocos que isto não é um telefone ("+55 (47) 9 9999-0000" tem 5). */
const MAX_BLOCOS = 6;

export type TelefoneEscrito = {
  /** Onde o número começa e termina no texto (o que vira o toque). */
  inicio: number;
  fim: number;
  /** Só dígitos, com o DDI (55 para o Brasil). */
  telefone: string;
};

/** DDD + número brasileiro (10 ou 11 dígitos): celular com o 9, fixo (2–5) ou celular antigo sem o 9 (6–9). */
function nacional(n: string): string | null {
  if (n.length !== 10 && n.length !== 11) return null;
  if (!dddValido(n.slice(0, 2))) return null;
  return (n.length === 11 ? n[2] === "9" : /[2-9]/.test(n[2]!)) ? n : null;
}

/** Celular (com o 9, ou o antigo sem ele). */
const celular = (n: string) => n.length === 11 || /[6-9]/.test(n[2]!);

/** Com DDI (depois do "+" ou do "00"): Brasil pelas regras daqui; EUA/Canadá pelo plano deles; o resto, 8 a 15 dígitos. */
function internacional(n: string): string | null {
  if (n.startsWith("55")) {
    const br = n.slice(2).replace(/^0/, "");
    return nacional(br) ? `55${br}` : null;
  }
  if (n.startsWith("1")) return /^1[2-9]\d{2}[2-9]\d{6}$/.test(n) ? n : null;
  return /^[2-9]\d{7,14}$/.test(n) ? n : null;
}

function avaliar(trecho: string, blocos: string[], mais: boolean, dddPadrao: string | null): string | null {
  const d = blocos.join("");
  const zeroXX = /0\s*x\s*x/i.test(trecho);
  if (mais) return internacional(d);
  if (d.startsWith("00") && !zeroXX) return internacional(d.slice(2));
  const corrido = blocos.length === 1;
  // Formatado, o número brasileiro termina em 4 dígitos ("-0000"): CPF, CEP, valores e datas não.
  if (!corrido && blocos.at(-1)!.length < 4) return null;
  if (d.startsWith("0")) {
    // 0 + DDD, ou 0 + operadora + DDD.
    let r = d.slice(1);
    if (r.length === 12 || r.length === 13) r = r.slice(2);
    const n = nacional(r);
    return n && (!corrido || celular(n)) ? `55${n}` : null;
  }
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) {
    const n = nacional(d.slice(2));
    return n && (!corrido || celular(n)) ? `55${n}` : null;
  }
  if (d.length === 10 || d.length === 11) {
    const n = nacional(d);
    // Corrido, só celular: 10 dígitos soltos são quase sempre outra coisa.
    return n && (!corrido || n.length === 11) ? `55${n}` : null;
  }
  // Sem DDD: só celular formatado ("99999-0000", "9 9999-0000"), com o DDD de quem escreveu.
  const forma = blocos.map((b) => b.length).join(",");
  if (d.length === 9 && d[0] === "9" && dddPadrao && (forma === "5,4" || forma === "1,4,4")) return `55${dddPadrao}${d}`;
  return null;
}

/**
 * Os telefones escritos no texto, na ordem, com o número completo (DDI + DDD + número).
 * `dddPadrao`: o DDD de quem escreveu, para o número escrito sem DDD (sem ele, esse fica de fora).
 */
export function telefonesEscritos(texto: string, opcoes: { dddPadrao?: string | null } = {}): TelefoneEscrito[] {
  const dddPadrao = opcoes.dddPadrao && dddValido(opcoes.dddPadrao) ? opcoes.dddPadrao : null;
  const achados: TelefoneEscrito[] = [];
  for (const m of texto.matchAll(CANDIDATO)) {
    const inicioDoTrecho = m.index;
    const fimDoTrecho = inicioDoTrecho + m[0].length;
    const blocos = [...m[0].matchAll(/\d+/g)].map((b) => ({ inicio: inicioDoTrecho + b.index, fim: inicioDoTrecho + b.index + b[0].length, d: b[0] }));
    const prefixo = texto.slice(inicioDoTrecho, blocos[0]!.inicio);
    // Antes e depois do trecho: grudado em outra coisa, o primeiro (ou o último) bloco não entra.
    const antes = texto.slice(0, inicioDoTrecho);
    const ultimo = antes.at(-1) ?? "";
    const inicioLivre = !ANTES_PROIBIDO.test(ultimo) && !(/[.\-‐-―]/.test(ultimo) && /[\p{L}\p{N}]/u.test(antes.at(-2) ?? ""));
    const fimLivre = !DEPOIS_PROIBIDO.test(texto.slice(fimDoTrecho, fimDoTrecho + 2));
    // Pode cortar o trecho entre dois blocos separados por espaço (dois números lado a lado).
    const corte = blocos.slice(0, -1).map((b, k) => ESPACO_VISIVEL.test(texto.slice(b.fim, blocos[k + 1]!.inicio)));
    const n = blocos.length;
    let i = 0;
    while (i < n) {
      if (i === 0 ? !inicioLivre : !corte[i - 1]) {
        i++;
        continue;
      }
      let achou = false;
      // O mais comprido primeiro.
      for (let j = Math.min(n, i + MAX_BLOCOS) - 1; j >= i; j--) {
        if (j === n - 1 ? !fimLivre : !corte[j]) continue;
        let inicio = i === 0 ? inicioDoTrecho : blocos[i]!.inicio;
        const fim = blocos[j]!.fim;
        const trecho = texto.slice(inicio, fim);
        const doBloco = blocos.slice(i, j + 1).map((b) => b.d);
        if (ROTULO_DE_OUTRO_NUMERO.test(texto.slice(Math.max(0, inicio - 30), inicio))) continue;
        const telefone = avaliar(trecho, doBloco, i === 0 && prefixo.includes("+"), dddPadrao);
        if (!telefone) continue;
        // "(" que abre e não fecha no número é do texto em volta: "(ligue 47 99999-0000)".
        if (trecho.startsWith("(") && (trecho.match(/\(/g) ?? []).length > (trecho.match(/\)/g) ?? []).length) {
          inicio += 1;
          while (inicio < fim && UM_ESPACO.test(texto[inicio]!)) inicio++;
        }
        achados.push({ inicio, fim, telefone });
        i = j + 1;
        achou = true;
        break;
      }
      if (!achou) i++;
    }
  }
  return achados;
}

/**
 * Telefone digitado num campo (ou guardado) → só dígitos com DDI; null se não der para usar.
 * Sem DDI, é do Brasil (DDD + número); "+" ou "00" na frente, de qualquer país; "0" na frente,
 * discagem nacional (com ou sem a operadora). Mais solto que o do texto: o campo é para telefone.
 */
export function telefoneDigitado(bruto: string | null | undefined): string | null {
  const t = (bruto ?? "").replace(INVISIVEIS, "").trim();
  let d = t.replace(/\D/g, "");
  let mais = /^\(?\s*\+/.test(t);
  if (!mais && d.startsWith("00")) {
    d = d.slice(2);
    mais = true;
  }
  if (mais) return /^[1-9]\d{7,14}$/.test(d) ? d : null;
  if (/^0[1-9]/.test(d)) {
    let r = d.slice(1);
    if (r.length === 12 || r.length === 13) r = r.slice(2);
    return r.length === 10 || r.length === 11 ? `55${r}` : null;
  }
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return /^\d{12,15}$/.test(d) ? d : null;
}

/** DDD de um telefone brasileiro com DDI (para o número escrito sem DDD); null se não for do Brasil. */
export function dddDoTelefone(telefone: string | null | undefined): string | null {
  const m = /^55(\d{2})\d{8,9}$/.exec(telefone ?? "");
  return m && dddValido(m[1]!) ? m[1]! : null;
}
