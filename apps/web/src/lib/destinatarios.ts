/**
 * Sugestões de destinatários ao escrever um e-mail (Para, Cc e Cco), como o Outlook: quem a pessoa
 * já pôs nos e-mails que enviou vem primeiro (do mais frequente para o menos), depois os contatos da
 * missão (quando há) e a lista de endereços da empresa. Regras puras; os dados vêm de
 * `destinatariosSugeridos` (emails-fns.ts).
 */

export type Destinatario = {
  email: string;
  nome: string | null;
  /** De onde veio a sugestão mais forte: já enviou > da missão > lista da empresa. */
  origem: "enviado" | "missao" | "empresa";
  grupo: boolean;
  cargo: string | null;
  /** Conta desativada na empresa (caixa compartilhada ou quem saiu): fica depois das ativas. */
  ativa: boolean;
  /** Quantas vezes a pessoa já mandou e-mail para este endereço (Para ou Cc). */
  vezes: number;
};

type Fontes = {
  enviados: { email: string; nome: string | null; vezes: number }[];
  empresa: { email: string; nome: string | null; grupo: boolean; cargo: string | null; ativa: boolean }[];
};

const EMAIL = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;
const ORDEM: Record<Destinatario["origem"], number> = { enviado: 0, missao: 1, empresa: 2 };

/** Minúsculas e sem acento, para comparar o que foi digitado. */
export const normalizar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Um registro por endereço. O nome da lista da empresa vale mais que o que veio nos e-mails (o do
 * e-mail é o que o remetente escreveu); a origem é a mais forte.
 */
export function juntarDestinatarios(fontes: Fontes, daMissao: string[] = []): Destinatario[] {
  const porEmail = new Map<string, Destinatario>();
  const juntar = (d: Destinatario) => {
    const email = d.email.trim().toLowerCase();
    if (!EMAIL.test(email)) return;
    const ja = porEmail.get(email);
    if (!ja) {
      porEmail.set(email, { ...d, email });
      return;
    }
    if (ORDEM[d.origem] < ORDEM[ja.origem]) ja.origem = d.origem;
    if (d.origem === "empresa") {
      ja.nome = d.nome ?? ja.nome;
      ja.grupo = d.grupo;
      ja.cargo = d.cargo;
      ja.ativa = d.ativa;
    } else ja.nome ??= d.nome;
    ja.vezes = Math.max(ja.vezes, d.vezes);
  };
  for (const e of fontes.enviados) juntar({ email: e.email, nome: e.nome, origem: "enviado", grupo: false, cargo: null, ativa: true, vezes: e.vezes });
  for (const email of daMissao) juntar({ email, nome: null, origem: "missao", grupo: false, cargo: null, ativa: true, vezes: 0 });
  for (const e of fontes.empresa) juntar({ ...e, origem: "empresa", vezes: 0 });
  return [...porEmail.values()];
}

/**
 * O endereço que está sendo digitado: o trecho entre a vírgula (ou ponto e vírgula) antes do cursor
 * e a próxima. `termo` é o que vai até o cursor, sem os espaços da ponta.
 */
export function trechoNoCursor(valor: string, cursor: number): { inicio: number; fim: number; termo: string } {
  const antes = valor.slice(0, cursor);
  const inicio = Math.max(antes.lastIndexOf(","), antes.lastIndexOf(";")) + 1;
  const depois = valor.slice(cursor).search(/[,;]/);
  const fim = depois < 0 ? valor.length : cursor + depois;
  return { inicio, fim, termo: valor.slice(inicio, cursor).trim() };
}

/** Os endereços já escritos no campo, fora o trecho que está sendo digitado. */
export function enderecosNoCampo(valor: string, trecho: { inicio: number; fim: number }): Set<string> {
  const resto = `${valor.slice(0, trecho.inicio)},${valor.slice(trecho.fim)}`;
  return new Set(
    resto
      .split(/[,;\s]+/)
      .map((x) => (x.match(/<([^>]+)>/)?.[1] ?? x).trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Põe o endereço escolhido no lugar do trecho e deixa ", " para o próximo; devolve onde fica o cursor. */
export function escolherNoCampo(valor: string, trecho: { inicio: number; fim: number }, email: string): { valor: string; cursor: number } {
  const antes = valor.slice(0, trecho.inicio).replace(/\s+$/, "");
  const depois = valor.slice(trecho.fim).replace(/^[,;\s]+/, "");
  const prefixo = antes ? `${antes} ` : "";
  const novo = `${prefixo}${email}, `;
  return { valor: `${novo}${depois}`, cursor: novo.length };
}

/** Quão bem o termo bate com o destinatário (0 = melhor); null quando não bate. */
function encaixe(d: Destinatario, termo: string): number | null {
  const email = d.email;
  const nome = d.nome ? normalizar(d.nome) : "";
  if (termo.includes("@")) return email.startsWith(termo) ? 0 : null;
  if (nome.startsWith(termo) || email.startsWith(termo)) return 0;
  // Cada palavra digitada começa uma palavra do nome ou do endereço (antes do @): "ana li" acha "Ana Lima".
  const palavras = [...nome.split(/[\s.\-_()]+/), ...(email.split("@")[0] ?? "").split(/[.\-_+]+/)].filter(Boolean);
  const digitadas = termo.split(/\s+/).filter(Boolean);
  return digitadas.length && digitadas.every((p) => palavras.some((w) => w.startsWith(p))) ? 1 : null;
}

/**
 * As sugestões para o que foi digitado (a partir de 1 letra), sem os endereços que já estão no campo:
 * já enviou (mais vezes primeiro), da missão, lista da empresa (ativas antes, por nome); dentro de
 * cada uma, quem começa pelo termo vem antes de quem só tem uma palavra que começa por ele.
 */
export function sugerirDestinatarios(todos: Destinatario[], digitado: string, jaNoCampo: Set<string> = new Set(), max = 8): Destinatario[] {
  const termo = normalizar(digitado.trim()).replace(/\s+/g, " ");
  if (!termo) return [];
  const achados: { d: Destinatario; e: number }[] = [];
  for (const d of todos) {
    if (jaNoCampo.has(d.email)) continue;
    const e = encaixe(d, termo);
    if (e !== null) achados.push({ d, e });
  }
  achados.sort(
    (a, b) =>
      ORDEM[a.d.origem] - ORDEM[b.d.origem] ||
      a.e - b.e ||
      b.d.vezes - a.d.vezes ||
      Number(b.d.ativa) - Number(a.d.ativa) ||
      (a.d.nome ?? a.d.email).localeCompare(b.d.nome ?? b.d.email, "pt-BR"),
  );
  return achados.slice(0, max).map((x) => x.d);
}
