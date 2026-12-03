import { useEffect, useState, type RefObject } from "react";

/**
 * true quando o elemento aparece (ou chega perto) na tela, e continua true depois (03/12/2026). Para
 * buscar só o que alguém vai ver: numa conversa longa, as mensagens lá de cima não pedem nada ao abrir.
 */
export function useJaApareceu(ref: RefObject<Element | null>, margem = "200px"): boolean {
  const [apareceu, setApareceu] = useState(false);
  useEffect(() => {
    if (apareceu) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setApareceu(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        setApareceu(true);
        obs.disconnect();
      },
      { rootMargin: margem },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, margem, apareceu]);
  return apareceu;
}
