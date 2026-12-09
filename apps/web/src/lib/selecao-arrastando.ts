/**
 * Selecionar mensagens arrastando (09/12/2026): clicar numa mensagem e arrastar até outra seleciona
 * todas do caminho e abre a barra da seleção (encaminhar, copiar, favoritar, apagar), como num
 * gerenciador de arquivos. Dentro de uma mensagem só, o arrastar continua selecionando o texto; o
 * gesto vira seleção de mensagens quando o mouse chega a outra.
 *
 * Com a seleção já aberta, começar numa mensagem marcada desmarca o caminho; numa desmarcada, marca.
 * Regras puras aqui; o gesto em components/conversas/ArrastarParaSelecionar.ts.
 */

export type ModoDoArraste = "marcar" | "desmarcar";

/** O modo do gesto pela mensagem onde ele começou e o que já estava selecionado. */
export function modoDoArraste(inicio: string, selecionadas: ReadonlySet<string> | null): ModoDoArraste {
  return selecionadas?.has(inicio) ? "desmarcar" : "marcar";
}

/**
 * A seleção durante o arraste: a de antes do gesto mais (ou menos) as mensagens entre a do começo e
 * a de agora, inclusive, na ordem da conversa. Volta a mesma de antes se alguma das duas sumiu.
 */
export function selecaoArrastando(ordem: readonly string[], inicio: string, atual: string, antes: ReadonlySet<string>, modo: ModoDoArraste): Set<string> {
  const a = ordem.indexOf(inicio);
  const b = ordem.indexOf(atual);
  const nova = new Set(antes);
  if (a < 0 || b < 0) return nova;
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
    if (modo === "marcar") nova.add(ordem[i]!);
    else nova.delete(ordem[i]!);
  }
  return nova;
}

/**
 * A mensagem na altura do mouse, pelas caixas delas na tela (em ordem, de cima para baixo): a que
 * tem `y` dentro; no vão entre duas (o espaço entre mensagens, a data, um e-mail), a mais perto.
 * -1 sem mensagens.
 */
export function itemNaAltura(caixas: ReadonlyArray<{ top: number; bottom: number }>, y: number): number {
  let melhor = -1;
  let distancia = Infinity;
  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i]!;
    if (y >= c.top && y <= c.bottom) return i;
    const d = y < c.top ? c.top - y : y - c.bottom;
    if (d < distancia) {
      distancia = d;
      melhor = i;
    }
  }
  return melhor;
}

/** Faixa junto das bordas da lista em que o arraste rola a conversa, e o passo máximo por quadro. */
export const BORDA_DA_ROLAGEM = 48;
export const PASSO_MAXIMO = 18;

/**
 * Quanto rolar a lista neste quadro (negativo: para cima) com o mouse em `y`, entre `topo` e `base`
 * da lista: mais rápido quanto mais perto da borda (ou além dela); 0 longe das bordas.
 */
export function passoDaRolagem(y: number, topo: number, base: number): number {
  if (y < topo + BORDA_DA_ROLAGEM) return -Math.ceil(PASSO_MAXIMO * Math.min(1, (topo + BORDA_DA_ROLAGEM - y) / BORDA_DA_ROLAGEM));
  if (y > base - BORDA_DA_ROLAGEM) return Math.ceil(PASSO_MAXIMO * Math.min(1, (y - (base - BORDA_DA_ROLAGEM)) / BORDA_DA_ROLAGEM));
  return 0;
}
