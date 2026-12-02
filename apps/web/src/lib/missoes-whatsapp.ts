import type { ConversaResumo } from "./conversas-fns.ts";

/**
 * Missões dentro do WhatsApp (30/11/2026): o grupo do WhatsApp ligado à missão (0093: "Missão XXXX")
 * é a missão na lista — com a última mensagem, a hora e as não lidas do grupo. O mesmo grupo aparece
 * uma vez por número de quem está nele: vale o meu (posso responder) e, entre iguais, o mais recente.
 */
export function grupoDeCadaMissao(conversas: ConversaResumo[]): Map<string, ConversaResumo> {
  const r = new Map<string, ConversaResumo>();
  for (const c of conversas) {
    for (const m of c.missoes) {
      const ja = r.get(m.id);
      const melhor = !ja || (c.podeResponder && !ja.podeResponder) || (c.podeResponder === ja.podeResponder && (c.ultimaEm ?? "") > (ja.ultimaEm ?? ""));
      if (melhor) r.set(m.id, c);
    }
  }
  return r;
}

/** Conversa com pessoa ou grupo sem missão (na caixa "Tudo", o grupo da missão aparece como a missão). */
export const eConversaPrivada = (c: ConversaResumo) => c.missoes.length === 0;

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
