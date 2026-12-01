import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Faixa de abas que rola para o lado (01/12/2026): com o dedo, como antes; com o mouse, pela roda
 * (a roda vertical vira rolagem para o lado) e pelas setas que aparecem nas pontas quando há mais
 * abas daquele lado. A aba escolhida (aria-selected/aria-current) fica sempre à vista.
 */
export function FaixaRolavel({
  children,
  className = "",
  classeFaixa = "",
  role,
  rotulo,
  ativa,
}: {
  children: ReactNode;
  /** Classes do contorno (borda, fundo). */
  className?: string;
  /** Classes da fileira de abas (espaço entre elas, margens). */
  classeFaixa?: string;
  role?: "tablist";
  rotulo?: string;
  /** Muda quando a aba escolhida muda: a faixa rola até ela. */
  ativa?: string;
}) {
  const rolagem = useRef<HTMLDivElement>(null);
  const fileira = useRef<HTMLDivElement>(null);
  const [lados, setLados] = useState({ esquerda: false, direita: false });

  const medir = useCallback(() => {
    const el = rolagem.current;
    if (!el) return;
    const esquerda = el.scrollLeft > 1;
    const direita = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setLados((l) => (l.esquerda === esquerda && l.direita === direita ? l : { esquerda, direita }));
  }, []);

  useEffect(() => {
    const el = rolagem.current;
    if (!el) return;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (fileira.current) ro.observe(fileira.current);
    el.addEventListener("scroll", medir, { passive: true });
    // Roda do mouse: a vertical rola para o lado enquanto houver para onde ir (senão, a página rola).
    const roda = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const passo = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if ((passo < 0 && el.scrollLeft <= 0) || (passo > 0 && el.scrollLeft >= max - 1)) return;
      e.preventDefault();
      el.scrollLeft += passo;
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", medir);
      el.removeEventListener("wheel", roda);
    };
  }, [medir]);

  // A aba escolhida fica à vista (também quando a lista de abas muda).
  useEffect(() => {
    const el = rolagem.current;
    const aba = el?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
    if (!el || !aba) return;
    // A faixa é "relative": offsetLeft já é a posição dentro dela, sem a rolagem.
    const inicio = aba.offsetLeft;
    if (inicio < el.scrollLeft) el.scrollTo({ left: Math.max(0, inicio - 32), behavior: "smooth" });
    else if (inicio + aba.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollTo({ left: inicio + aba.offsetWidth - el.clientWidth + 32, behavior: "smooth" });
  }, [ativa]);

  const rolar = (sentido: -1 | 1) => {
    const el = rolagem.current;
    if (el) el.scrollBy({ left: sentido * Math.max(120, el.clientWidth * 0.7), behavior: "smooth" });
  };
  const seta = "absolute inset-y-0 z-10 flex w-9 items-center text-muted hover:text-ink";
  return (
    <div className={`relative min-w-0 ${className}`}>
      <div ref={rolagem} className="relative overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div ref={fileira} role={role} aria-label={rotulo} className={`flex w-max ${classeFaixa}`}>
          {children}
        </div>
      </div>
      {/* As setas são para o mouse: com o teclado, as abas se alcançam pelo Tab e a faixa acompanha o foco. */}
      {lados.esquerda && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => rolar(-1)} className={`${seta} left-0 justify-start bg-linear-to-r from-superficie from-55% to-transparent pl-1`}>
          <ChevronLeft size={18} />
        </button>
      )}
      {lados.direita && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => rolar(1)} className={`${seta} right-0 justify-end bg-linear-to-l from-superficie from-55% to-transparent pr-1`}>
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
