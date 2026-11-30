/**
 * Marcar pessoas ao escrever no grupo, como no WhatsApp Web (30/11/2026): "@" abre a lista dos
 * participantes, a escolhida entra como "@Nome" na caixa e, ao enviar, vira "@<número>" com a lista
 * de quem foi marcado (é assim que o WhatsApp mostra o nome de cada um para quem recebe).
 */

export type ParaMarcar = { jid: string; nome: string; perfil?: string | null; telefone?: string | null };

/** "@todos": marca todo o grupo (o WhatsApp avisa cada participante). */
export const TODOS: ParaMarcar = { jid: "todos", nome: "todos", perfil: "marcar todo o grupo" };
export type MencaoEscrita = { rotulo: string; jid: string };

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** O que vem depois do "@" que está sendo escrito (até o cursor), ou null. */
export function consultaDeMencao(antesDoCursor: string): string | null {
  const m = /(?:^|\s)@([^\s@]{0,30})$/.exec(antesDoCursor);
  return m ? m[1]! : null;
}

/** Participantes que combinam com a consulta (nome, nome de perfil ou número), os do começo primeiro. */
export function filtrarParaMarcar(lista: ParaMarcar[], consulta: string, max = 8): ParaMarcar[] {
  const q = semAcento(consulta);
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
  const m = /(?:^|\s)@([^\s@]{0,30})$/.exec(antes);
  const inicio = m ? cursor - m[1]!.length - 1 : cursor;
  const rotulo = `@${nome.replace(/\s+/g, " ").trim()}`;
  const novo = `${texto.slice(0, inicio)}${rotulo} ${texto.slice(cursor)}`;
  return { texto: novo, cursor: inicio + rotulo.length + 1, rotulo };
}

/** O texto que vai ao WhatsApp ("@Nome" → "@<número>"), os JIDs de quem continua marcado e se marca todos. */
export function textoParaEnviar(texto: string, mencoes: MencaoEscrita[]): { texto: string; jids: string[]; todos: boolean } {
  let final = texto;
  const jids: string[] = [];
  const todos = mencoes.some((m) => m.jid === TODOS.jid && /(^|\s)@todos(?![\p{L}\d])/u.test(texto));
  // Os rótulos mais longos antes ("@Ana Paula" antes de "@Ana").
  for (const m of [...mencoes].sort((a, b) => b.rotulo.length - a.rotulo.length)) {
    if (m.jid === TODOS.jid || !final.includes(m.rotulo)) continue;
    final = final.split(m.rotulo).join(`@${m.jid.split("@")[0]}`);
    if (!jids.includes(m.jid)) jids.push(m.jid);
  }
  return { texto: final, jids, todos };
}
