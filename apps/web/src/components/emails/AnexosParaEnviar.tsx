import { ImagePlus, Paperclip, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { temMiniatura } from "../../lib/imagem-email.ts";
import { ImagemComPrevia } from "../comum/ImagemComPrevia.tsx";

/**
 * Anexos do e-mail que está sendo escrito (22/12/2026): a imagem aparece em miniatura e um toque a abre
 * grande; os outros arquivos, pelo nome. "Pôr na mensagem" leva a imagem para o meio do texto.
 */
const kb = (b: number) => (b < 1024 ** 2 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);

export function AnexosParaEnviar({ anexos, aoTirar, aoPorNaMensagem }: { anexos: File[]; aoTirar: (f: File) => void; aoPorNaMensagem: (f: File) => void }) {
  const imagens = anexos.filter(temMiniatura);
  const outros = anexos.filter((a) => !temMiniatura(a));
  return (
    <>
      {imagens.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Imagens anexadas">
          {imagens.map((a, i) => (
            <Miniatura key={`${a.name}-${a.lastModified}-${i}`} arquivo={a} aoTirar={() => aoTirar(a)} aoPorNaMensagem={() => aoPorNaMensagem(a)} />
          ))}
        </ul>
      )}
      {outros.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Anexos">
          {outros.map((a, i) => (
            <li key={`${a.name}-${i}`} className="flex items-center gap-1.5 rounded-md border border-linha bg-superficie-2 px-2 py-1 text-xs">
              <Paperclip size={12} aria-hidden /> <span className="max-w-48 truncate">{a.name}</span> <span className="text-muted">{kb(a.size)}</span>
              <button type="button" aria-label={`Tirar ${a.name}`} onClick={() => aoTirar(a)} className="text-muted hover:text-vermelho">
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Miniatura({ arquivo, aoTirar, aoPorNaMensagem }: { arquivo: File; aoTirar: () => void; aoPorNaMensagem: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(arquivo);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [arquivo]);
  const detalhe = useMemo(() => `${arquivo.name} · ${kb(arquivo.size)}`, [arquivo]);
  const botao = "flex size-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80";
  return (
    <li className="group relative w-32 overflow-hidden rounded-md border border-linha bg-superficie-2">
      {src ? (
        <ImagemComPrevia src={src} alt={arquivo.name} nome={arquivo.name} className="h-24 w-32 bg-white object-cover transition-opacity group-hover:opacity-90" />
      ) : (
        <div className="h-24" />
      )}
      <p className="px-1.5 pb-1 text-xs" title={detalhe}>
        <span className="block truncate">{arquivo.name}</span>
        <span className="text-muted">{kb(arquivo.size)}</span>
      </p>
      <span className="absolute right-1 top-1 flex gap-1">
        <button type="button" onClick={aoPorNaMensagem} aria-label={`Pôr ${arquivo.name} na mensagem`} title="Pôr na mensagem" className={botao}>
          <ImagePlus size={14} aria-hidden />
        </button>
        <button type="button" onClick={aoTirar} aria-label={`Tirar ${arquivo.name}`} title="Tirar" className={botao}>
          <X size={14} aria-hidden />
        </button>
      </span>
    </li>
  );
}
