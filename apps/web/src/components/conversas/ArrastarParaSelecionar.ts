import { useCallback, useEffect, useRef, type PointerEvent as EventoDePonteiro } from "react";

import { itemNaAltura, modoDoArraste, passoDaRolagem, selecaoArrastando } from "../../lib/selecao-arrastando.ts";

/**
 * Selecionar mensagens arrastando com o mouse (09/12/2026): clicar numa mensagem e arrastar até outra
 * abre a seleção com todas do caminho (regras em lib/selecao-arrastando.ts). Dentro de uma mensagem
 * só, o navegador segue selecionando o texto; ao chegar a outra, o texto selecionado sai e o gesto
 * passa a marcar mensagens. Junto das bordas da lista, a conversa rola sozinha.
 *
 * Cada mensagem que pode ser selecionada leva o atributo `data-selecionavel` com o id dela no
 * WhatsApp; a lista da conversa recebe o `onPointerDown`. Só o mouse: no toque, arrastar rola.
 */
export const ATRIBUTO_SELECIONAVEL = "data-selecionavel";

/** Onde o gesto não começa: o que tem clique ou arraste próprio (links, botões, mídia, campos). */
const NAO_COMECA =
  "a[href], button, input, textarea, select, label, audio, video, img, canvas, iframe, summary, [role='button'], [role='slider'], [role='menu'], [role='menuitem'], [contenteditable='true'], [contenteditable=''], [draggable='true']";

export function useArrastarParaSelecionar(p: { ativo: boolean; selecionadas: Set<string> | null; definir: (s: Set<string>) => void }) {
  const atual = useRef(p);
  atual.current = p;
  const parar = useRef<(() => void) | null>(null);
  // Saiu da conversa no meio do gesto: solta tudo.
  useEffect(() => () => parar.current?.(), []);

  const onPointerDown = useCallback((e: EventoDePonteiro<HTMLElement>) => {
    if (!atual.current.ativo || e.pointerType !== "mouse" || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const caixa = e.currentTarget;
    if ((e.target as HTMLElement).closest(NAO_COMECA)) return;
    // Na barra de rolagem o clique cai na própria lista, à direita do conteúdo.
    const r = caixa.getBoundingClientRect();
    if (e.clientX >= r.left + caixa.clientLeft + caixa.clientWidth) return;
    const naAltura = (y: number) => {
      const linhas = [...caixa.querySelectorAll<HTMLElement>(`[${ATRIBUTO_SELECIONAVEL}]`)];
      const i = itemNaAltura(
        linhas.map((l) => l.getBoundingClientRect()),
        y,
      );
      return { ordem: linhas.map((l) => l.getAttribute(ATRIBUTO_SELECIONAVEL)!), id: i >= 0 ? linhas[i]!.getAttribute(ATRIBUTO_SELECIONAVEL) : null };
    };
    const inicio = naAltura(e.clientY).id;
    if (!inicio) return;
    parar.current?.();
    const antes = new Set(atual.current.selecionadas ?? []);
    const modo = modoDoArraste(inicio, atual.current.selecionadas);
    const ponteiro = e.pointerId;
    let y = e.clientY;
    let ligado = false;
    let ultima: string | null = null;
    let quadro = 0;
    let topo = r.top;
    // A barra da seleção aparece em cima da lista e a empurra para baixo: a conversa rola o mesmo
    // tanto, para a mensagem embaixo do mouse continuar a mesma (antes de a tela ser pintada).
    const compensar = () => {
      const t = caixa.getBoundingClientRect().top;
      if (t !== topo) caixa.scrollTop += t - topo;
      topo = t;
    };
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(compensar);
    observador?.observe(caixa);
    const tirarTexto = () => {
      const s = document.getSelection();
      if (s?.rangeCount) s.removeAllRanges();
    };
    const passo = () => {
      quadro = 0;
      compensar();
      let rc = caixa.getBoundingClientRect();
      const rolar = ligado ? passoDaRolagem(y, rc.top, rc.bottom) : 0;
      if (rolar) {
        caixa.scrollTop += rolar;
        rc = caixa.getBoundingClientRect();
      }
      // Fora da lista (acima ou abaixo), vale a mensagem da borda.
      const { ordem, id } = naAltura(Math.min(Math.max(y, rc.top + 1), rc.bottom - 1));
      if (id && !ligado && id !== inicio) {
        ligado = true;
        caixa.style.userSelect = "none";
      }
      if (!ligado) return;
      tirarTexto();
      if (id && id !== ultima) {
        ultima = id;
        atual.current.definir(selecaoArrastando(ordem, inicio, id, antes, modo));
      }
      // Parado junto da borda, a rolagem continua.
      if (rolar) quadro = requestAnimationFrame(passo);
    };
    const mover = (ev: PointerEvent) => {
      if (ev.pointerId !== ponteiro) return;
      y = ev.clientY;
      if (!quadro) quadro = requestAnimationFrame(passo);
    };
    const semTexto = (ev: Event) => {
      if (ligado) ev.preventDefault();
    };
    const soltar = (ev: PointerEvent) => {
      if (ev.pointerId !== ponteiro) return;
      const arrastou = ligado;
      encerrar();
      if (!arrastou) return;
      // O clique que vem com o soltar não alterna a mensagem em que o gesto terminou; e o navegador,
      // ao soltar, ainda refaz a seleção de texto da mensagem onde o gesto começou: sai também.
      const engolir = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
        tirarTexto();
      };
      window.addEventListener("click", engolir, { capture: true, once: true });
      setTimeout(() => {
        window.removeEventListener("click", engolir, { capture: true });
        tirarTexto();
      }, 0);
    };
    const encerrar = () => {
      cancelAnimationFrame(quadro);
      quadro = 0;
      observador?.disconnect();
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      document.removeEventListener("selectstart", semTexto);
      caixa.style.userSelect = "";
      parar.current = null;
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
    document.addEventListener("selectstart", semTexto);
    parar.current = encerrar;
  }, []);

  return { onPointerDown };
}
