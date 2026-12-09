/**
 * Marcar pessoas ao escrever no grupo, como no WhatsApp Web (30/11/2026): "@" abre a lista dos
 * participantes, a escolhida entra como "@Nome" na caixa e, ao enviar, vira "@<número>" com a lista
 * de quem foi marcado (é assim que o WhatsApp mostra o nome de cada um para quem recebe).
 *
 * Nome completo (09/12/2026): a lista continua aberta com espaço no que se digita ("@Ana Pa"), como no
 * WhatsApp; antes fechava no primeiro espaço. E "@Nome" escrito à mão, igual ao nome de um só
 * participante, também marca ao enviar: antes saía como texto e ninguém era marcado.
 */

export type ParaMarcar = { jid: string; nome: string; perfil?: string | null; telefone?: string | null };

/** "@todos": marca todo o grupo (o WhatsApp avisa cada participante). */
export const TODOS: ParaMarcar = { jid: "todos", nome: "todos", perfil: "marcar todo o grupo" };
export type MencaoEscrita = { rotulo: string; jid: string };

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * O "@" que está sendo escrito até o cursor: até 4 palavras separadas por um espaço (nomes compostos),
 * sem "@" nem quebra de linha. Dois espaços seguidos encerram.
 */
const CONSULTA = /(?:^|\s)@((?:[^\s@]+(?: [^\s@]+){0,3} ?)?)$/;
const MAX_CONSULTA = 40;

/**
 * O que vem depois do "@" que está sendo escrito (até o cursor), ou null. `marcados`: os rótulos já
 * escolhidos ("@Ana Paula"); o que vem depois de um deles é o resto da frase, não uma nova consulta.
 */
export function consultaDeMencao(antesDoCursor: string, marcados: string[] = []): string | null {
  const m = CONSULTA.exec(antesDoCursor);
  if (!m || m[1]!.length > MAX_CONSULTA) return null;
  const escrito = `@${m[1]!}`;
  if (marcados.some((r) => escrito === r || escrito.startsWith(`${r} `))) return null;
  return m[1]!;
}

/** Participantes que combinam com a consulta (nome, nome de perfil ou número), os do começo primeiro. */
export function filtrarParaMarcar(lista: ParaMarcar[], consulta: string, max = 8): ParaMarcar[] {
  // O espaço do fim ("@Ana Paula ") não tira da lista quem já foi escrito por inteiro.
  const q = semAcento(consulta).trimEnd();
  const digitos = consulta.replace(/\D/g, "");
  const nota = (p: ParaMarcar) => {
    const nomes = [p.nome, p.perfil ?? ""].map(semAcento);
    if (!q) return 1;
    if (nomes.some((n) => n.startsWith(q) || n.split(/\s+/).some((x) => x.startsWith(q)))) return 2;
    if (nomes.some((n) => n.includes(q)) || (digitos.length >= 3 && (p.telefone ?? "").includes(digitos))) return 1;
    return 0;
  };
  return lista
    .map((p) => ({ p, n: nota(p) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.p.nome.localeCompare(b.p.nome, "pt-BR"))
    .slice(0, max)
    .map((x) => x.p);
}

/** Troca o "@consulta" antes do cursor por "@Nome " e diz onde fica o cursor. */
export function inserirMencao(texto: string, cursor: number, nome: string): { texto: string; cursor: number; rotulo: string } {
  const antes = texto.slice(0, cursor);
  const m = CONSULTA.exec(antes);
  const inicio = m && m[1]!.length <= MAX_CONSULTA ? cursor - m[1]!.length - 1 : cursor;
  const rotulo = `@${nome.replace(/\s+/g, " ").trim()}`;
  const novo = `${texto.slice(0, inicio)}${rotulo} ${texto.slice(cursor)}`;
  return { texto: novo, cursor: inicio + rotulo.length + 1, rotulo };
}

/**
 * O texto que vai ao WhatsApp ("@Nome" → "@<número>"), os JIDs de quem continua marcado e se marca todos.
 * `participantes`: quem está no grupo; "@Nome" escrito à mão (sem escolher na lista) também marca
 * quando o nome é de um participante só (ver marcarEscritos).
 */
export function textoParaEnviar(texto: string, mencoes: MencaoEscrita[], participantes: ParaMarcar[] = []): { texto: string; jids: string[]; todos: boolean } {
  let final = texto;
  const jids: string[] = [];
  const todos = mencoes.some((m) => m.jid === TODOS.jid && /(^|\s)@todos(?![\p{L}\d])/u.test(texto));
  // Os rótulos mais longos antes ("@Ana Paula" antes de "@Ana").
  for (const m of [...mencoes].sort((a, b) => b.rotulo.length - a.rotulo.length)) {
    if (m.jid === TODOS.jid || !final.includes(m.rotulo)) continue;
    final = final.split(m.rotulo).join(`@${m.jid.split("@")[0]}`);
    if (!jids.includes(m.jid)) jids.push(m.jid);
  }
  const escritos = marcarEscritos(final, participantes);
  for (const j of escritos.jids) if (!jids.includes(j)) jids.push(j);
  return { texto: escritos.texto, jids, todos };
}

const JID_DE_PESSOA = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;
const SO_NUMERO = /^[+\d\s()-]+$/;

/**
 * "@Nome" escrito à mão vira marcação quando o nome (o da agenda ou o de perfil, sem diferença de
 * maiúsculas e acentos) é de um participante só e termina ali ("@Ana," marca; "@Anabela" não é "@Ana").
 * Vale o nome mais longo que combina ("@Ana Paula" antes de "@Ana"); nome de dois participantes fica
 * como texto, sem adivinhar.
 */
function marcarEscritos(texto: string, participantes: ParaMarcar[]): { texto: string; jids: string[] } {
  const porNome = new Map<string, Set<string>>();
  for (const p of participantes) {
    if (!JID_DE_PESSOA.test(p.jid)) continue;
    for (const nome of [p.nome, p.perfil ?? ""]) {
      const n = nome.replace(/\s+/g, " ").trim();
      if (!n || SO_NUMERO.test(n)) continue;
      const chave = semAcento(n);
      const jids = porNome.get(chave) ?? new Set<string>();
      jids.add(p.jid);
      porNome.set(chave, jids);
    }
  }
  if (!porNome.size || !texto.includes("@")) return { texto, jids: [] };
  const nomes = [...porNome.keys()].sort((a, b) => b.length - a.length);
  const jids: string[] = [];
  let saida = "";
  let i = 0;
  for (let at = texto.indexOf("@"); at >= 0; at = texto.indexOf("@", i)) {
    const inicio = at === 0 || /\s/.test(texto[at - 1]!);
    const nome = inicio
      ? nomes.find((n) => semAcento(texto.slice(at + 1, at + 1 + n.length)) === n && !/[\p{L}\p{N}]/u.test(texto.charAt(at + 1 + n.length)))
      : undefined;
    const donos = nome ? porNome.get(nome)! : null;
    if (!nome || donos!.size !== 1) {
      saida += texto.slice(i, at + 1);
      i = at + 1;
      continue;
    }
    const jid = [...donos!][0]!;
    saida += `${texto.slice(i, at)}@${jid.split("@")[0]}`;
    if (!jids.includes(jid)) jids.push(jid);
    i = at + 1 + nome.length;
  }
  return { texto: saida + texto.slice(i), jids };
}
