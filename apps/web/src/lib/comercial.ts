/**
 * Ferramentas do WhatsApp Business no Omni (30/11/2026): as cores das etiquetas (as 20 do WhatsApp,
 * pelo número que a conta guarda) e o "/" das respostas rápidas na caixa de escrever.
 */

export const CORES_ETIQUETA = [
  "#ff9485", "#64c4ff", "#ffd429", "#dfaef0", "#99b6c1", "#55ccb3", "#ff9dff", "#d3a91d", "#6d7cce", "#d7e752",
  "#00d0e2", "#ffc5c7", "#93ceac", "#f74848", "#00a0f2", "#83e422", "#ffaf04", "#b5ebff", "#9ba6ff", "#9368cf",
] as const;

export const corDaEtiqueta = (cor: number) => CORES_ETIQUETA[Number.isInteger(cor) && cor >= 0 && cor < CORES_ETIQUETA.length ? cor : 0]!;

export type RespostaRapida = { id: string; atalho: string; mensagem: string };

/** O atalho que está sendo escrito depois de "/" (no começo ou depois de espaço), ou null. */
export function consultaDeResposta(antesDoCursor: string): string | null {
  const m = /(?:^|\s)\/([\p{L}\p{N}_-]{0,25})$/u.exec(antesDoCursor);
  return m ? m[1]! : null;
}

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Respostas cujo atalho começa (ou, depois, contém) a consulta; as do começo primeiro. */
export function filtrarRespostas(lista: RespostaRapida[], consulta: string, max = 8): RespostaRapida[] {
  const q = semAcento(consulta);
  return lista
    .map((r) => ({ r, a: semAcento(r.atalho) }))
    .filter((x) => !q || x.a.includes(q) || semAcento(x.r.mensagem).includes(q))
    .sort((a, b) => Number(b.a.startsWith(q)) - Number(a.a.startsWith(q)) || a.a.localeCompare(b.a))
    .slice(0, max)
    .map((x) => x.r);
}

/** Troca o "/atalho" antes do cursor pela mensagem da resposta e diz onde fica o cursor. */
export function inserirResposta(texto: string, cursor: number, mensagem: string): { texto: string; cursor: number } {
  const antes = texto.slice(0, cursor);
  const m = /(?:^|\s)\/([\p{L}\p{N}_-]{0,25})$/u.exec(antes);
  const inicio = m ? cursor - m[1]!.length - 1 : cursor;
  return { texto: texto.slice(0, inicio) + mensagem + texto.slice(cursor), cursor: inicio + mensagem.length };
}
