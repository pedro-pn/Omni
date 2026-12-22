import type { ConversaResumo } from "./conversas-fns.ts";

/**
 * Entre duas cópias do mesmo grupo (uma por número de quem está nele), qual vale: a que posso responder;
 * entre iguais, a de um número que não foi removido (14/12/2026: quem pareou de novo tem o grupo no
 * número antigo também, com o histórico parado); e, por fim, a mais recente.
 */
export function copiaMelhor(c: ConversaResumo, ja: ConversaResumo | undefined): boolean {
  if (!ja) return true;
  if (c.podeResponder !== ja.podeResponder) return c.podeResponder;
  if (Boolean(c.numeroRemovido) !== Boolean(ja.numeroRemovido)) return !c.numeroRemovido;
  return (c.ultimaEm ?? "") > (ja.ultimaEm ?? "");
}

/**
 * Missões dentro do WhatsApp (30/11/2026): o grupo do WhatsApp ligado à missão (0093: "Missão XXXX")
 * é a missão na lista — com a última mensagem, a hora e as não lidas do grupo. O mesmo grupo aparece
 * uma vez por número de quem está nele: vale a cópia de `copiaMelhor`.
 */
export function grupoDeCadaMissao(conversas: ConversaResumo[]): Map<string, ConversaResumo> {
  const r = new Map<string, ConversaResumo>();
  for (const c of conversas) {
    for (const m of c.missoes) {
      if (copiaMelhor(c, r.get(m.id))) r.set(m.id, c);
    }
  }
  return r;
}

/**
 * Conversa com pessoa ou grupo sem missão na lista (na caixa "Tudo", o grupo da missão aparece como a
 * missão). `listadas`: as missões que a lista mostra (as ativas); `null` enquanto ainda carregam, e aí
 * todo grupo de missão espera por ela, para não aparecer como conversa e pular para a missão em seguida.
 * O grupo de uma missão que saiu da lista (encerrada no filtroAPP) fica como conversa: antes sumia de
 * "Tudo" — não era conversa nem missão (22/12/2026).
 */
export const eConversaPrivada = (c: ConversaResumo, listadas: ReadonlySet<string> | null) =>
  listadas ? !c.missoes.some((m) => listadas.has(m.id)) : c.missoes.length === 0;

/**
 * Missões pela última mensagem do grupo (a mais recente em cima); sem grupo, depois, na ordem de antes.
 * O grupo com rascunho ou com mensagem saindo pelo Omni vale pela hora dele (`horas`, de rascunhos.ts).
 */
export function porAtividade<T extends { id: string }>(missoes: T[], grupos: Map<string, ConversaResumo>, horas: Readonly<Record<string, string>> = {}): T[] {
  const hora = (g: ConversaResumo | undefined) => (g ? [g.ultimaEm ?? "", horas[g.id] ?? ""].reduce((a, b) => (b > a ? b : a)) : "");
  return missoes
    .map((m, i) => ({ m, i, em: hora(grupos.get(m.id)) }))
    .sort((a, b) => (a.em === b.em ? a.i - b.i : a.em ? (b.em ? b.em.localeCompare(a.em) : -1) : 1))
    .map((x) => x.m);
}
