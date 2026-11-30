/**
 * Pesquisar na conversa (30/11/2026): os mesmos filtros do servidor (busca-conversa-fns.ts) para o
 * histórico baixado no aparelho — texto da mensagem ou nome do arquivo (sem diferença de acento e
 * maiúscula), dias de Brasília (de/até) e quem mandou ("eu" ou o JID).
 */

export type FiltroDaBusca = { termo: string; de?: string; ate?: string; autor?: string };

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const DIA_SP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
/** Dia em Brasília (AAAA-MM-DD) de um instante. */
export const diaSP = (iso: string) => DIA_SP.format(new Date(iso));

export const temFiltro = (f: FiltroDaBusca) => f.termo.trim().length >= 2 || Boolean(f.de || f.ate || f.autor);

export function filtrarMensagens<T extends { texto: string | null; arquivo: string | null; em: string; deMim: boolean; autorId?: string | null }>(
  mensagens: T[],
  f: FiltroDaBusca,
): T[] {
  if (!temFiltro(f)) return [];
  const termo = semAcento(f.termo.trim());
  return mensagens.filter((m) => {
    if (termo.length >= 2 && !semAcento(`${m.texto ?? ""} ${m.arquivo ?? ""}`).includes(termo)) return false;
    const dia = diaSP(m.em);
    if (f.de && dia < f.de) return false;
    if (f.ate && dia > f.ate) return false;
    if (f.autor === "eu" && !m.deMim) return false;
    if (f.autor && f.autor !== "eu" && (m.deMim || m.autorId !== f.autor)) return false;
    return true;
  });
}

/** Trechos do texto com o termo marcado (para destacar no resultado). */
export function trechos(texto: string, termo: string): Array<{ t: string; achado: boolean }> {
  const alvo = semAcento(termo.trim());
  if (alvo.length < 2) return [{ t: texto, achado: false }];
  const base = semAcento(texto);
  const r: Array<{ t: string; achado: boolean }> = [];
  let i = 0;
  for (let j = base.indexOf(alvo); j >= 0; j = base.indexOf(alvo, j + alvo.length)) {
    if (j > i) r.push({ t: texto.slice(i, j), achado: false });
    r.push({ t: texto.slice(j, j + alvo.length), achado: true });
    i = j + alvo.length;
  }
  if (i < texto.length) r.push({ t: texto.slice(i), achado: false });
  return r;
}
