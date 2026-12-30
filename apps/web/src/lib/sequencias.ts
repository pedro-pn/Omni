/**
 * Sequências nos grupos (08/12/2026): as mensagens seguidas de uma mesma pessoa (de outra pessoa, no
 * mesmo dia, sem o aviso de não lidas no meio) ficam num bloco só, e a foto dela fica ao lado do
 * bloco acompanhando a rolagem até a última mensagem da sequência. O nome sai só na primeira.
 * Fora dos grupos, e nas minhas mensagens, cada item é um bloco.
 */

type Mensagem = { deMim: boolean; chamada?: unknown; tipo?: string; autorId?: string | null; autor?: string | null };

export type ItemNoBloco<T> = { item: T; /** Primeiro item do dia (leva o separador). */ novoDia: boolean; dia: string };

export type Bloco<T> = {
  /** Quem escreveu a sequência (grupo, mensagem de outra pessoa); `null`: item solto. */
  autor: { id: string | null; nome: string | null } | null;
  itens: Array<ItemNoBloco<T>>;
};

const chaveDoAutor = (m: Mensagem) => m.autorId ?? m.autor ?? null;

export function blocosDaConversa<T extends { id: string; em: string; m?: Mensagem }>(
  itens: readonly T[],
  opcoes: { grupo: boolean; /** Item que leva o aviso de não lidas (abre um bloco novo). */ divisor: string | null; diaDe: (em: Date) => string },
): Array<Bloco<T>> {
  const blocos: Array<Bloco<T>> = [];
  let dia = "";
  let atual: (Bloco<T> & { chave: string | null }) | null = null;
  for (const item of itens) {
    const d = opcoes.diaDe(new Date(item.em));
    const novoDia = d !== dia;
    dia = d;
    const m = item.m;
    const deOutro = Boolean(opcoes.grupo && m && !m.deMim && !m.chamada && m.tipo !== "aviso");
    const chave = deOutro ? chaveDoAutor(m!) : null;
    if (atual?.autor && deOutro && !novoDia && item.id !== opcoes.divisor && atual.chave === chave) {
      atual.itens.push({ item, novoDia, dia: d });
      continue;
    }
    atual = { autor: deOutro ? { id: m!.autorId ?? null, nome: m!.autor ?? null } : null, chave, itens: [{ item, novoDia, dia: d }] };
    blocos.push(atual);
  }
  return blocos.map(({ autor, itens: i }) => ({ autor, itens: i }));
}
