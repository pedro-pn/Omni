import { Paperclip } from "lucide-react";
import type { ComponentProps, DragEvent } from "react";

import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { anexarDepoisDeAbrir } from "../../lib/whatsapp-tela.ts";
import { useSoltarArquivos } from "./CaixaDeEscrever.tsx";

/** Recebe arquivos soltos: só a conversa que a pessoa responde (o próprio número), sem bloqueio. */
export const recebeArquivos = (c: ConversaResumo | null | undefined): c is ConversaResumo => Boolean(c?.podeResponder && !c.bloqueada);

const temArquivos = (e: DragEvent) => [...e.dataTransfer.types].includes("Files");

/**
 * Linha da lista (conversa, contato em Tudo ou missão com o grupo) que recebe arquivos arrastados
 * (04/12/2026): passando por cima, a linha avisa "Solte para enviar"; soltando, a conversa abre já
 * com a prévia do envio (legenda por arquivo, editar a foto), como ao soltar na conversa aberta.
 * A linha precisa de `relative`.
 */
export function LinhaQueRecebeArquivos({
  conversa,
  onAbrir,
  children,
  ...li
}: ComponentProps<"li"> & { conversa: ConversaResumo | null | undefined; onAbrir: () => void }) {
  const soltar = useSoltarArquivos(recebeArquivos(conversa), (arquivos) => {
    if (!conversa || !arquivos.length) return;
    anexarDepoisDeAbrir(conversa.id, arquivos);
    onAbrir();
  });
  return (
    <li {...li} {...soltar.props}>
      {children}
      {soltar.sobre && conversa && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 border-2 border-dashed border-floresta bg-superficie/95 px-4 text-floresta-texto"
        >
          <Paperclip size={18} className="shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-semibold">Solte para enviar</span>
            <span className="truncate text-xs">{conversa.nome}</span>
          </span>
        </div>
      )}
    </li>
  );
}

/**
 * Para a lista toda: arquivo solto fora de uma linha que recebe não faz nada (o navegador abriria o
 * arquivo no lugar do Omni) e o cursor mostra que ali não dá para soltar.
 */
export const soltarSoNasLinhas = {
  onDragOver: (e: DragEvent) => {
    if (e.defaultPrevented || !temArquivos(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  },
  onDrop: (e: DragEvent) => {
    if (temArquivos(e)) e.preventDefault();
  },
};
