import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { AtSign } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { blobDoDataUrl, prepararImagem } from "../../lib/imagem-email.ts";
import { bytesDoDataUrl, MAX_IMAGENS_DO_CORPO } from "../../lib/corpo-email.ts";
import { PreviaDaImagem } from "../comum/ImagemComPrevia.tsx";
import { BarraDoEditor } from "./BarraDoEditor.tsx";
import { extensoes } from "./editor-extensoes.ts";

/**
 * A caixa da mensagem do e-mail (22/12/2026): folha branca com a formatação como ela vai sair, a barra
 * em cima, imagens no meio do texto (botão da barra ou colar; dois cliques abrem maior) e @menção.
 * Carregado só ao escrever um e-mail (lazy em Escrever.tsx): o TipTap não pesa na abertura do Omni.
 */

export type EstadoDaMensagem = { vazia: boolean; bytesDasImagens: number };
export type ControleDoEditor = { html: () => string; inserirImagens: (arquivos: File[]) => void };
export type PessoaParaMencionar = { nome: string; email: string };

function estadoDe(editor: Editor): EstadoDaMensagem {
  const imagens = new Set<string>();
  let texto = false;
  editor.state.doc.descendants((no) => {
    if (no.type.name === "image") imagens.add(String(no.attrs.src));
    else if (no.isText && no.text?.trim()) texto = true;
  });
  return { vazia: !texto && !imagens.size, bytesDasImagens: [...imagens].reduce((t, s) => t + bytesDoDataUrl(s), 0) };
}

export default function EditorDeEmail({
  inicial,
  pessoas,
  aoMencionar,
  aoMudar,
  aoReceberArquivos,
  aoPronto,
  assinatura,
}: {
  /** HTML com que a mensagem abre. */
  inicial: string;
  pessoas: PessoaParaMencionar[];
  aoMencionar: (p: PessoaParaMencionar) => void;
  /** `mexeu`: false só ao abrir. */
  aoMudar: (e: EstadoDaMensagem, mexeu: boolean) => void;
  /** Arquivos colados que não são imagem, ou arrastados para a mensagem: viram anexos. */
  aoReceberArquivos: (arquivos: File[]) => void;
  aoPronto: (c: ControleDoEditor) => void;
  /** Mostrada no fim da folha, abaixo do texto; não faz parte da mensagem. */
  assinatura?: ReactNode;
}) {
  const [mencao, setMencao] = useState<{ termo: string; de: number; ate: number; top: number; left: number } | null>(null);
  const [destaque, setDestaque] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [ampliada, setAmpliada] = useState<string | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const seletor = useRef<HTMLInputElement>(null);

  const sugeridas = mencao
    ? pessoas
        .filter((p) => {
          const t = mencao.termo.toLowerCase();
          const nome = p.nome.toLowerCase();
          return !t || nome.split(/\s+/).some((parte) => parte.startsWith(t)) || p.email.toLowerCase().startsWith(t);
        })
        .slice(0, 6)
    : [];

  const verMencao = (editor: Editor) => {
    const { $from, empty, from } = editor.state.selection;
    const m = empty && $from.parent.isTextblock ? /(?:^|\s)@([\p{L}.-]{0,30})$/u.exec($from.parent.textBetween(0, $from.parentOffset, " ", " ")) : null;
    const area = caixa.current?.getBoundingClientRect();
    if (!m || !area) return setMencao(null);
    const cursor = editor.view.coordsAtPos(from);
    setDestaque(0);
    setMencao({ termo: m[1] ?? "", de: from - (m[1]?.length ?? 0) - 1, ate: from, top: cursor.bottom - area.top + 4, left: Math.max(4, Math.min(cursor.left - area.left, area.width - 296)) });
  };

  const inserirImagens = async (editor: Editor, arquivos: File[]) => {
    setErro(null);
    for (const arquivo of arquivos) {
      try {
        let n = 0;
        editor.state.doc.descendants((no) => void (no.type.name === "image" && n++));
        if (n >= MAX_IMAGENS_DO_CORPO) throw new Error(`Até ${MAX_IMAGENS_DO_CORPO} imagens na mensagem. As outras vão como anexo.`);
        const img = await prepararImagem(arquivo);
        if (editor.isDestroyed) return;
        editor
          .chain()
          .focus()
          .insertContent([{ type: "image", attrs: { ...img, alt: arquivo.name.replace(/\.[^.]+$/, "") } }, { type: "text", text: " " }])
          .run();
      } catch (e) {
        setErro(e instanceof Error ? e.message : "Não foi possível pôr a imagem na mensagem.");
      }
    }
  };

  // O TipTap guarda as funções da criação: o que muda a cada letra vai por aqui.
  const atual = useRef({ sugeridas, destaque, mencao, aoReceberArquivos, aoMudar });
  atual.current = { sugeridas, destaque, mencao, aoReceberArquivos, aoMudar };

  const editor = useEditor({
    extensions: extensoes("Escreva a mensagem"),
    content: inicial,
    immediatelyRender: false,
    editorProps: {
      attributes: { role: "textbox", "aria-label": "Mensagem", "aria-multiline": "true", spellcheck: "true", lang: "pt-BR" },
      handleKeyDown: (_v, ev) => {
        const { sugeridas: s, destaque: d, mencao: m } = atual.current;
        if (!m || !s.length) return false;
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") setDestaque((d + (ev.key === "ArrowDown" ? 1 : s.length - 1)) % s.length);
        else if (ev.key === "Enter" || ev.key === "Tab") mencionar(s[d] ?? s[0]!);
        else if (ev.key === "Escape") setMencao(null);
        else return false;
        ev.preventDefault();
        return true;
      },
      handlePaste: (_v, ev) => {
        const arquivos = [...(ev.clipboardData?.files ?? [])];
        if (!arquivos.length || !ref.current) return false;
        // Word e Excel copiam o texto e, junto, uma foto dele: vale o texto.
        const html = ev.clipboardData!.getData("text/html");
        if (html && new DOMParser().parseFromString(html, "text/html").body.textContent?.trim()) return false;
        const imagens = arquivos.filter((a) => a.type.startsWith("image/"));
        const outros = arquivos.filter((a) => !a.type.startsWith("image/"));
        if (outros.length) atual.current.aoReceberArquivos(outros);
        if (imagens.length) void inserirImagens(ref.current, imagens);
        return true;
      },
      handleDrop: (_v, ev, _fatia, moveu) => {
        const arquivos = [...(ev.dataTransfer?.files ?? [])];
        if (moveu || !arquivos.length) return false;
        ev.preventDefault();
        atual.current.aoReceberArquivos(arquivos);
        return true;
      },
    },
    onCreate: ({ editor: ed }) => atual.current.aoMudar(estadoDe(ed), false),
    onUpdate: ({ editor: ed }) => {
      atual.current.aoMudar(estadoDe(ed), true);
      verMencao(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => verMencao(ed),
    onBlur: () => setMencao(null),
  });
  const ref = useRef<Editor | null>(null);
  ref.current = editor;

  function mencionar(p: PessoaParaMencionar) {
    const m = atual.current.mencao;
    if (!m || !ref.current) return;
    ref.current.chain().focus().insertContentAt({ from: m.de, to: m.ate }, [{ type: "text", text: `@${p.nome} ` }]).run();
    setMencao(null);
    aoMencionar(p);
  }

  const pronto = useRef(aoPronto);
  pronto.current = aoPronto;
  useEffect(() => {
    if (editor) pronto.current({ html: () => editor.getHTML(), inserirImagens: (a) => void inserirImagens(editor, a) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  return (
    <div>
      <div ref={caixa} className="relative rounded-md border border-linha focus-within:border-floresta">
        <div className="overflow-hidden rounded-md">
          <BarraDoEditor editor={editor} aoInserirImagem={() => seletor.current?.click()} aoAmpliar={(src) => setAmpliada(blobDoDataUrl(src))} />
          <div
            className={`editor-email ${assinatura ? "com-assinatura h-80" : "h-72"} max-h-[70dvh] min-h-40 resize-y overflow-auto bg-white`}
            onDoubleClick={(e) => {
              const alvo = e.target as HTMLElement;
              const img = alvo instanceof HTMLImageElement ? alvo : null;
              if (img) setAmpliada(blobDoDataUrl(img.src));
            }}
          >
            <EditorContent editor={editor} />
            {assinatura}
          </div>
        </div>
        {mencao && sugeridas.length > 0 && (
          <ul role="listbox" aria-label="Mencionar" style={{ top: mencao.top, left: mencao.left }} className="absolute z-20 w-72 overflow-hidden rounded-md border border-linha bg-superficie text-sm shadow-lg">
            {sugeridas.map((p, i) => (
              <li key={p.email} role="option" aria-selected={i === destaque}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    mencionar(p);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${i === destaque ? "bg-floresta-clara" : "hover:bg-superficie-2"}`}
                >
                  <AtSign size={14} aria-hidden className="shrink-0 text-floresta-texto" />
                  <span className="min-w-0">
                    <span className="block truncate">{p.nome}</span>
                    <span className="block truncate text-xs text-muted">{p.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        ref={seletor}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Imagem na mensagem"
        onChange={(e) => {
          void inserirImagens(editor, [...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {erro && <p role="alert" className="mt-1 text-sm text-vermelho">{erro}</p>}
      {ampliada && (
        <PreviaDaImagem
          src={ampliada}
          alt="Imagem da mensagem"
          nome={null}
          baixar={ampliada}
          fechar={() => {
            URL.revokeObjectURL(ampliada);
            setAmpliada(null);
          }}
        />
      )}
    </div>
  );
}
