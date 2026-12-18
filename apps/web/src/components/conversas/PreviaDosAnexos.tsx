import { FileText, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";

import { tamanhoLegivel } from "../../lib/anexos.ts";
import { vaiEmPartes } from "../../lib/arquivo-grande.ts";
import { CampoFormatado } from "../comum/CampoFormatado.tsx";
import { BotaoEmojis } from "./Emojis.tsx";

/**
 * Arquivos para enviar, como no WhatsApp Web (02/12/2026): colar, escolher ou arrastar abre esta prévia
 * sobre a conversa — o arquivo à vista em tamanho grande, a legenda dele, as miniaturas embaixo com
 * "+" para escolher mais e o enviar. Colar de novo (Ctrl+V) acrescenta, sem precisar do "+" (a caixa
 * de escrever ouve o colar). Editar abre o editor de imagem. Fechar descarta os arquivos; o texto que
 * estava na caixa continua lá.
 */

/** Endereços locais das prévias (foto, vídeo, áudio), criados e liberados junto com a lista. */
function useEnderecos(arquivos: File[]): Map<File, string> {
  const [mapa, setMapa] = useState<Map<File, string>>(() => new Map());
  useEffect(() => {
    const m = new Map<File, string>();
    for (const f of arquivos) if (/^(image|video|audio)\//.test(f.type)) m.set(f, URL.createObjectURL(f));
    setMapa(m);
    return () => {
      for (const u of m.values()) URL.revokeObjectURL(u);
    };
  }, [arquivos]);
  return mapa;
}

function Documento({ arquivo }: { arquivo: File }) {
  return (
    <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-linha bg-superficie px-8 py-10 text-center shadow-sm">
      <FileText size={48} className="text-muted" aria-hidden />
      <p className="break-all font-medium">{arquivo.name}</p>
      <p className="text-sm text-muted">
        {tamanhoLegivel(arquivo.size)}
        {vaiEmPartes(arquivo.size) ? " · sai como documento" : ""}
      </p>
    </div>
  );
}

export function PreviaDosAnexos({
  raiz,
  refLegenda,
  arquivos,
  selecionado,
  aoSelecionar,
  legenda,
  aoMudarLegenda,
  aoTirar,
  aoFechar,
  aoAdicionar,
  aoEditar,
  aoEnviar,
  enviando,
  erro,
  aviso,
  maximo,
}: {
  raiz: RefObject<HTMLElement | null>;
  refLegenda: RefObject<HTMLTextAreaElement | null>;
  arquivos: File[];
  selecionado: number;
  aoSelecionar: (i: number) => void;
  legenda: string;
  aoMudarLegenda: (v: string) => void;
  aoTirar: (i: number) => void;
  aoFechar: () => void;
  aoAdicionar: () => void;
  /** Só para foto que o editor abre. */
  aoEditar: ((i: number) => void) | null;
  aoEnviar: () => void;
  enviando: boolean;
  erro: string | null;
  aviso: string | null;
  maximo: number;
}) {
  const enderecos = useEnderecos(arquivos);
  const atual = arquivos[Math.min(selecionado, arquivos.length - 1)];
  const url = atual ? enderecos.get(atual) : undefined;
  const teclas = (e: KeyboardEvent<HTMLElement>) => {
    // Esc com o painel de emojis aberto fecha só o painel (os arquivos ficam).
    if (e.key === "Escape" && !e.currentTarget.querySelector("[role='dialog']")) {
      e.preventDefault();
      aoFechar();
    }
  };
  if (!atual) return null;
  return (
    <section
      ref={raiz}
      role="dialog"
      aria-label="Arquivos para enviar"
      onKeyDown={teclas}
      className="absolute inset-0 z-30 flex flex-col bg-fundo"
    >
      <header className="flex items-center gap-2 border-b border-linha bg-superficie px-3 py-2">
        <button type="button" onClick={aoFechar} aria-label="Fechar e descartar os arquivos" title="Fechar (Esc)" className="flex size-9 items-center justify-center rounded-full hover:bg-superficie-2">
          <X size={20} />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={atual.name}>
          {atual.name}
        </p>
        {aoEditar && (
          <button type="button" onClick={() => aoEditar(selecionado)} className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm hover:bg-superficie-2">
            <Pencil size={16} aria-hidden /> Editar
          </button>
        )}
        <button type="button" onClick={() => aoTirar(selecionado)} aria-label={`Tirar ${atual.name}`} title="Tirar este arquivo" className="flex size-9 items-center justify-center rounded-full text-vermelho hover:bg-superficie-2">
          <Trash2 size={18} />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {url && atual.type.startsWith("image/") ? (
          <img src={url} alt={atual.name} className="max-h-full max-w-full rounded-md object-contain shadow-sm" />
        ) : url && atual.type.startsWith("video/") ? (
          <video src={url} controls className="max-h-full max-w-full rounded-md" />
        ) : url && atual.type.startsWith("audio/") ? (
          <div className="flex flex-col items-center gap-3">
            <Documento arquivo={atual} />
            <audio src={url} controls />
          </div>
        ) : (
          <Documento arquivo={atual} />
        )}
      </div>

      <div className="mx-auto w-full max-w-2xl px-4 pb-2">
        {erro && (
          <p role="alert" className="mb-1 text-sm text-vermelho">
            {erro}
          </p>
        )}
        <div className="relative flex items-end gap-2 rounded-lg border border-linha bg-superficie px-2 py-1.5">
          <BotaoEmojis aoEscolher={(e) => aoMudarLegenda(legenda + e)} />
          <CampoFormatado
            campo={refLegenda}
            emojis
            value={legenda}
            onChange={(e) => aoMudarLegenda(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!enviando) aoEnviar();
              }
            }}
            rows={1}
            maxLength={4096}
            placeholder="Legenda (opcional)"
            aria-label={`Legenda de ${atual.name}`}
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 outline-none"
          />
        </div>
      </div>

      <footer className="flex items-center gap-3 border-t border-linha bg-superficie px-4 py-3">
        <div className="min-w-0 flex-1">
          <ul aria-label="Arquivos" className="flex gap-2 overflow-x-auto pb-1">
            {arquivos.map((f, i) => {
              const u = enderecos.get(f);
              const escolhido = i === selecionado;
              return (
                <li key={`${f.name}-${f.size}-${f.lastModified}-${i}`} className="group relative shrink-0">
                  <button
                    type="button"
                    onClick={() => aoSelecionar(i)}
                    aria-label={`Ver ${f.name}`}
                    aria-current={escolhido ? "true" : undefined}
                    title={f.name}
                    className={`flex size-14 items-center justify-center overflow-hidden rounded-md border-2 bg-superficie-2 ${escolhido ? "border-floresta" : "border-transparent hover:border-linha"}`}
                  >
                    {u && f.type.startsWith("image/") ? (
                      <img src={u} alt="" className="size-full object-cover" />
                    ) : (
                      <span className="flex flex-col items-center px-1 text-center text-[10px] leading-tight text-muted">
                        <FileText size={16} aria-hidden />
                        <span className="line-clamp-2 break-all">{f.name}</span>
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => aoTirar(i)}
                    aria-label={`Tirar ${f.name}`}
                    className="absolute -right-1 -top-1 rounded-full bg-superficie p-0.5 shadow sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                  >
                    <X size={12} />
                  </button>
                </li>
              );
            })}
            {arquivos.length < maximo && (
              <li className="shrink-0">
                <button
                  type="button"
                  onClick={aoAdicionar}
                  aria-label="Adicionar arquivos"
                  title="Adicionar arquivos (ou cole com Ctrl+V)"
                  className="flex size-14 items-center justify-center rounded-md border-2 border-dashed border-linha text-muted hover:border-floresta hover:text-floresta-texto"
                >
                  <Plus size={22} />
                </button>
              </li>
            )}
          </ul>
          <p className="truncate text-xs text-muted">
            {arquivos.length === 1 ? "1 arquivo" : `${arquivos.length} arquivos`}
            <span className="hidden sm:inline"> · cole (Ctrl+V) ou arraste para adicionar mais</span>
            {aviso ? ` · ${aviso}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={aoEnviar}
          disabled={enviando}
          aria-label={`Enviar ${arquivos.length === 1 ? "1 arquivo" : `${arquivos.length} arquivos`}`}
          className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-floresta text-white shadow disabled:opacity-60"
        >
          <Send size={20} />
          {arquivos.length > 1 && (
            <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-superficie text-[11px] font-semibold text-ink shadow" aria-hidden>
              {arquivos.length}
            </span>
          )}
        </button>
      </footer>
    </section>
  );
}
