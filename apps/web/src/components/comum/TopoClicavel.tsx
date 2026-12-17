import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Foto e nome no alto da conversa, da missão e do contato (17/12/2026): tocar em qualquer ponto abre os
 * dados ao lado. Ao passar o mouse, o fundo acende, a foto cresce um pouco e a seta entra, para mostrar
 * que ali se toca (`.topo-clicavel` em styles.css; sem movimento para quem pede menos animação).
 *
 * O botão de verdade é só o nome (`BotaoDoTopo`), um ponto de parada do Tab; a área dele cobre o bloco
 * inteiro. Outro botão aqui dentro (ex.: o lápis) leva `relative z-10` para ficar por cima, e com o mouse
 * nele o bloco não acende: o destaque aparece só onde o toque abre os dados.
 */
export function TopoClicavel({ foto, children }: { foto: ReactNode; children: ReactNode }) {
  return (
    <div className="topo-clicavel relative -my-1 -ml-2 flex min-w-0 items-center gap-3 rounded-lg py-1 pl-2 pr-1">
      <span className="topo-clicavel__foto shrink-0 rounded-full">{foto}</span>
      <div className="min-w-0">{children}</div>
      <ChevronRight size={18} aria-hidden className="topo-clicavel__seta shrink-0 text-floresta-texto" />
    </div>
  );
}

/** O nome: abre os dados. Sem `onAbrir` (nada para abrir aqui), é só o texto, e o bloco não acende. */
export function BotaoDoTopo({ onAbrir, titulo, children }: { onAbrir?: () => void; titulo: string; children: ReactNode }) {
  if (!onAbrir) return <span className="block truncate">{children}</span>;
  return (
    <button type="button" onClick={onAbrir} title={titulo} className="topo-clicavel__botao block max-w-full cursor-pointer truncate text-left">
      {children}
    </button>
  );
}
