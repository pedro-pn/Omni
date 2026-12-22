import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Botão que abre um painel por cima de tudo (popover do navegador: fecha ao tocar fora e no Esc, e não
 * é cortado por área com rolagem). O painel fica embaixo do botão, ou em cima quando não cabe, sempre
 * dentro da tela. Tocar no botão não tira a seleção do texto de um editor.
 */
export function MenuFlutuante({
  rotulo,
  botao,
  children,
  className = "",
  classePainel = "",
  desativado = false,
  comSeta = true,
}: {
  rotulo: string;
  /** O que aparece no botão. */
  botao: ReactNode;
  children: (fechar: () => void) => ReactNode;
  className?: string;
  classePainel?: string;
  desativado?: boolean;
  comSeta?: boolean;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const fechar = useCallback(() => {
    if (painel.current?.matches(":popover-open")) painel.current.hidePopover();
  }, []);
  const posicionar = useCallback(() => {
    const g = gatilho.current?.getBoundingClientRect();
    const p = painel.current;
    if (!g || !p) return;
    const { offsetWidth: largura, offsetHeight: altura } = p;
    const margem = 8;
    const abaixo = g.bottom + 4;
    const topo = abaixo + altura <= innerHeight - margem ? abaixo : Math.max(margem, g.top - 4 - altura);
    p.style.top = `${topo}px`;
    p.style.left = `${Math.max(margem, Math.min(g.left, innerWidth - margem - largura))}px`;
  }, []);
  useEffect(() => {
    if (!aberto) return;
    posicionar();
    // Rolou a página por baixo ou mudou o tamanho: acompanha o botão.
    const ro = new ResizeObserver(posicionar);
    if (painel.current) ro.observe(painel.current);
    const rolou = (e: Event) => !painel.current?.contains(e.target as Node) && posicionar();
    addEventListener("scroll", rolou, true);
    addEventListener("resize", posicionar);
    return () => {
      ro.disconnect();
      removeEventListener("scroll", rolou, true);
      removeEventListener("resize", posicionar);
    };
  }, [aberto, posicionar]);
  return (
    <>
      <button
        ref={gatilho}
        type="button"
        popoverTarget={id}
        disabled={desativado}
        aria-label={rotulo}
        aria-expanded={aberto}
        title={rotulo}
        onMouseDown={(e) => e.preventDefault()}
        className={className}
      >
        {botao}
        {comSeta && <ChevronDown size={12} aria-hidden className="shrink-0 opacity-60" />}
      </button>
      <div
        ref={painel}
        id={id}
        popover="auto"
        role="group"
        aria-label={rotulo}
        onToggle={(e) => setAberto(e.newState === "open")}
        // As teclas do painel não são da barra nem do formulário em volta.
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const itens = [...(painel.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
          const i = itens.indexOf(document.activeElement as HTMLElement);
          if (!itens.length || (i < 0 && document.activeElement?.tagName === "INPUT" && (document.activeElement as HTMLInputElement).type !== "text")) return;
          e.preventDefault();
          itens[(i + (e.key === "ArrowDown" ? 1 : itens.length - 1) + (i < 0 && e.key === "ArrowUp" ? 1 : 0)) % itens.length]?.focus();
        }}
        className={`fixed inset-auto m-0 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-auto rounded-md border border-linha bg-superficie p-1 text-sm text-ink shadow-lg ${classePainel}`}
      >
        {aberto && children(fechar)}
      </div>
    </>
  );
}

/** Uma opção do painel. */
export function OpcaoDoMenu({ children, aoEscolher, ativa, perigo = false, desativada = false }: { children: ReactNode; aoEscolher: () => void; ativa?: boolean; perigo?: boolean; desativada?: boolean }) {
  return (
    <button
      type="button"
      disabled={desativada}
      aria-pressed={ativa}
      onMouseDown={(e) => e.preventDefault()}
      onClick={aoEscolher}
      className={`flex w-full items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 text-left disabled:opacity-40 ${ativa ? "bg-floresta-clara text-floresta-texto" : "hover:bg-superficie-2"} ${perigo ? "text-vermelho" : ""}`}
    >
      {children}
    </button>
  );
}
