import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, Ellipsis, Highlighter, ImagePlus, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered,
  Maximize2, Minus, PaintBucket, Quote, Redo2, RemoveFormatting, Smile, Strikethrough, Subscript, Superscript, Table2, Trash2, Underline, Undo2, UnfoldVertical, Unlink,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { CORES, enderecoDoLink, ENTRELINHAS, FONTES, larguraNaMensagem, nomeDaFonte, TAMANHO_PADRAO, TAMANHOS } from "../../lib/corpo-email.ts";
import { MenuFlutuante, OpcaoDoMenu } from "../comum/MenuFlutuante.tsx";
import { PainelDeEmojis } from "../conversas/Emojis.tsx";
import { PASSO_DO_RECUO } from "./editor-extensoes.ts";

/**
 * Barra do editor de e-mail (22/12/2026): o que os aplicativos de e-mail têm de mais usado. Uma parada
 * de Tab só, setas entre os botões. Com o cursor numa tabela ou uma imagem escolhida, uma segunda
 * linha traz as ações dela.
 */

const CLASSE = "flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded px-1.5 hover:bg-superficie-2 disabled:opacity-35 aria-pressed:bg-floresta-clara aria-pressed:text-floresta-texto aria-expanded:bg-superficie-2";

function Botao({ rotulo, children, onClick, ativo, desativado }: { rotulo: string; children: ReactNode; onClick: () => void; ativo?: boolean; desativado?: boolean }) {
  return (
    <button type="button" aria-label={rotulo} title={rotulo} aria-pressed={ativo} disabled={desativado} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className={CLASSE}>
      {children}
    </button>
  );
}
const Grupo = ({ rotulo, children }: { rotulo: string; children: ReactNode }) => (
  <div role="group" aria-label={rotulo} className="flex items-center gap-0.5 border-r border-linha pr-1 last:border-r-0">
    {children}
  </div>
);

/** Paleta, mais "Outra cor" e "sem cor". */
function Cores({ atual, semCor, aoEscolher }: { atual: string | null; semCor: string; aoEscolher: (cor: string | null) => void }) {
  return (
    <div className="w-60 space-y-1.5 p-1">
      <OpcaoDoMenu ativa={!atual} aoEscolher={() => aoEscolher(null)}>
        {semCor}
      </OpcaoDoMenu>
      <div className="grid grid-cols-8 gap-1">
        {CORES.map(([cor, nome]) => (
          <button
            key={cor}
            type="button"
            title={nome}
            aria-label={nome}
            aria-pressed={atual === cor}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => aoEscolher(cor)}
            style={{ backgroundColor: cor }}
            className="aspect-square rounded-sm border border-black/20 hover:scale-110 aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-floresta"
          />
        ))}
      </div>
      <label className="flex items-center gap-2 px-1.5 py-1 text-xs text-muted">
        <input type="color" defaultValue={/^#[0-9a-f]{6}$/i.test(atual ?? "") ? atual! : "#30503a"} onChange={(e) => aoEscolher(e.target.value)} className="h-7 w-10 cursor-pointer rounded border border-linha bg-superficie" />
        Outra cor
      </label>
    </div>
  );
}

const MAX_LINHAS = 8;
const MAX_COLUNAS = 8;
function EscolherTabela({ aoEscolher }: { aoEscolher: (linhas: number, colunas: number) => void }) {
  const [t, setT] = useState({ l: 0, c: 0 });
  return (
    <div className="p-1.5">
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${MAX_COLUNAS}, 1.35rem)` }} onMouseLeave={() => setT({ l: 0, c: 0 })}>
        {Array.from({ length: MAX_LINHAS * MAX_COLUNAS }, (_, i) => {
          const l = Math.floor(i / MAX_COLUNAS) + 1;
          const c = (i % MAX_COLUNAS) + 1;
          return (
            <button
              key={i}
              type="button"
              aria-label={`${c} ${c > 1 ? "colunas" : "coluna"} por ${l} ${l > 1 ? "linhas" : "linha"}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setT({ l, c })}
              onFocus={() => setT({ l, c })}
              onClick={() => aoEscolher(l, c)}
              className={`aspect-square rounded-sm border ${l <= t.l && c <= t.c ? "border-floresta bg-floresta-clara" : "border-linha bg-superficie-2"}`}
            />
          );
        })}
      </div>
      <p className="mt-1.5 text-center text-xs text-muted" aria-hidden>
        {t.l ? `${t.c} × ${t.l}` : "Colunas × linhas"}
      </p>
    </div>
  );
}

/** Tabela com cabeçalho e as colunas do mesmo tamanho, na largura do e-mail. */
function inserirTabela(editor: Editor, linhas: number, colunas: number) {
  editor
    .chain()
    .focus()
    .insertTable({ rows: linhas, cols: colunas, withHeaderRow: linhas > 1 })
    .command(({ tr }) => {
      const { $from } = tr.selection;
      for (let d = $from.depth; d > 0; d--) {
        const no = $from.node(d);
        if (no.type.name !== "table") continue;
        const inicio = $from.start(d);
        no.descendants((filho, pos) => {
          if (filho.type.name === "table" || filho.type.name === "tableRow") return true;
          if (filho.type.name === "tableCell" || filho.type.name === "tableHeader") tr.setNodeAttribute(inicio + pos, "colwidth", [Math.floor(600 / colunas)]);
          return false;
        });
        break;
      }
      return true;
    })
    .run();
}

function EditarLink({ editor, fechar }: { editor: Editor; fechar: () => void }) {
  const atual = (editor.getAttributes("link").href as string | undefined) ?? "";
  const semTexto = editor.state.selection.empty && !atual;
  const [endereco, setEndereco] = useState(atual);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState(false);
  const aplicar = () => {
    const href = enderecoDoLink(endereco);
    if (!href) return setErro(true);
    const c = editor.chain().focus();
    if (semTexto) c.insertContent([{ type: "text", text: texto.trim() || endereco.trim(), marks: [{ type: "link", attrs: { href } }] }, { type: "text", text: " " }]).run();
    else c.extendMarkRange("link").setLink({ href }).run();
    fechar();
  };
  const campo = "w-full rounded-md border border-linha bg-superficie px-2 py-1.5 text-sm";
  return (
    <div
      className="w-72 space-y-2 p-2"
      // Enter aplica o link; sem isto, enviaria o e-mail (o painel fica dentro do formulário).
      onKeyDown={(e) => {
        if (e.key !== "Enter" || (e.target as HTMLElement).tagName !== "INPUT") return;
        e.preventDefault();
        aplicar();
      }}
    >
      <label className="block text-xs text-muted">
        Endereço
        <input autoFocus type="text" inputMode="url" value={endereco} onChange={(e) => (setEndereco(e.target.value), setErro(false))} placeholder="exemplo.com.br" aria-invalid={erro} className={campo} />
      </label>
      {semTexto && (
        <label className="block text-xs text-muted">
          Texto (opcional)
          <input type="text" value={texto} onChange={(e) => setTexto(e.target.value)} className={campo} />
        </label>
      )}
      {erro && <p role="alert" className="text-xs text-vermelho">Digite o endereço de um site ou um e-mail.</p>}
      <div className="flex gap-2">
        <button type="button" onClick={aplicar} className="rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura">
          Aplicar
        </button>
        {atual && (
          <button
            type="button"
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              fechar();
            }}
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-superficie-2"
          >
            <Unlink size={14} aria-hidden /> Tirar o link
          </button>
        )}
      </div>
    </div>
  );
}

const ALINHAMENTOS = [
  { valor: "left", nome: "À esquerda", Icone: AlignLeft },
  { valor: "center", nome: "Centralizar", Icone: AlignCenter },
  { valor: "right", nome: "À direita", Icone: AlignRight },
  { valor: "justify", nome: "Justificar", Icone: AlignJustify },
];
const ESTILOS = [
  { nivel: 0, nome: "Normal", classe: "" },
  { nivel: 1, nome: "Título 1", classe: "text-xl font-semibold" },
  { nivel: 2, nome: "Título 2", classe: "text-lg font-semibold" },
  { nivel: 3, nome: "Título 3", classe: "text-base font-semibold" },
] as const;

export function BarraDoEditor({ editor, aoInserirImagem, aoAmpliar }: { editor: Editor; aoInserirImagem: () => void; aoAmpliar: (src: string) => void }) {
  const barra = useRef<HTMLDivElement>(null);
  const e = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const texto = ed.getAttributes("textStyle");
      const bloco = ed.getAttributes(ed.isActive("heading") ? "heading" : "paragraph");
      return {
        desfazer: ed.can().undo(),
        refazer: ed.can().redo(),
        nivel: ed.isActive("heading") ? (ed.getAttributes("heading").level as number) : 0,
        fonte: (texto.fontFamily as string | null) ?? null,
        tamanho: (texto.fontSize as string | null) ?? null,
        cor: (texto.color as string | null) ?? null,
        realce: (texto.backgroundColor as string | null) ?? null,
        negrito: ed.isActive("bold"),
        italico: ed.isActive("italic"),
        sublinhado: ed.isActive("underline"),
        riscado: ed.isActive("strike"),
        sub: ed.isActive("subscript"),
        sup: ed.isActive("superscript"),
        link: ed.isActive("link"),
        citacao: ed.isActive("blockquote"),
        marcadores: ed.isActive("bulletList"),
        numeros: ed.isActive("orderedList"),
        naLista: ed.isActive("listItem"),
        alinhamento: (bloco.textAlign as string | null) ?? "left",
        entrelinha: (bloco.entrelinha as string | null) ?? null,
        espacoAntes: Boolean(bloco.espacoAntes),
        espacoDepois: Boolean(bloco.espacoDepois),
        recuo: (bloco.recuo as number | undefined) ?? 0,
        tabela: ed.isActive("table"),
        semBordas: Boolean(ed.getAttributes("table").semBordas),
        corDaCelula: ((ed.isActive("tableHeader") ? ed.getAttributes("tableHeader") : ed.getAttributes("tableCell")).corDeFundo as string | null) ?? null,
        mesclar: ed.can().mergeCells(),
        dividir: ed.can().splitCell(),
        imagem: ed.isActive("image") ? (ed.getAttributes("image") as { src: string; alt: string | null; width: number | null }) : null,
      };
    },
  });

  // Uma parada de Tab: as setas andam entre os botões (padrão de barra de ferramentas).
  const botoes = () => [...(barra.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])].filter((b) => !b.closest("[popover]"));
  useEffect(() => {
    const l = botoes();
    const atual = l.find((b) => b.tabIndex === 0 && !b.disabled && b.dataset.parada) ?? l.find((b) => !b.disabled);
    for (const b of l) {
      b.tabIndex = b === atual ? 0 : -1;
      if (b === atual) b.dataset.parada = "1";
      else delete b.dataset.parada;
    }
  });
  const teclas = (ev: KeyboardEvent) => {
    if ((ev.target as HTMLElement).closest("[popover]")) return;
    const l = botoes().filter((b) => !b.disabled);
    const i = l.indexOf(ev.target as HTMLButtonElement);
    const j = ev.key === "ArrowRight" ? (i + 1) % l.length : ev.key === "ArrowLeft" ? (i + l.length - 1) % l.length : ev.key === "Home" ? 0 : ev.key === "End" ? l.length - 1 : -1;
    if (i < 0 || j < 0) return;
    ev.preventDefault();
    for (const b of botoes()) {
      b.tabIndex = -1;
      delete b.dataset.parada;
    }
    l[j]!.tabIndex = 0;
    l[j]!.dataset.parada = "1";
    l[j]!.focus();
  };

  const c = () => editor.chain().focus();
  const noBloco = (attrs: Record<string, unknown>) => c().updateAttributes("paragraph", attrs).updateAttributes("heading", attrs).run();
  const recuar = (sentido: 1 | -1) => {
    if (e.naLista) return void (sentido > 0 ? c().sinkListItem("listItem").run() : c().liftListItem("listItem").run());
    noBloco({ recuo: Math.max(0, Math.min(PASSO_DO_RECUO * 8, e.recuo + sentido * PASSO_DO_RECUO)) });
  };
  const tamanho = e.tamanho ? e.tamanho.replace(/pt$/, "") : e.nivel ? "" : String(TAMANHO_PADRAO);
  const Alinhar = ALINHAMENTOS.find((a) => a.valor === e.alinhamento)?.Icone ?? AlignLeft;
  const dimensionar = (parte: number | "original") => {
    if (!e.imagem) return;
    const img = new Image();
    const pos = editor.state.selection.from;
    img.onload = () => {
      const width = larguraNaMensagem(img.naturalWidth, parte);
      c().updateAttributes("image", { width, height: Math.round((width * img.naturalHeight) / img.naturalWidth) }).setNodeSelection(pos).run();
    };
    img.src = e.imagem.src;
  };

  return (
    <div ref={barra} role="toolbar" aria-label="Formatação da mensagem" onKeyDown={teclas} className="border-b border-linha bg-superficie text-sm">
      {/* No celular, uma linha que rola para o lado; na tela larga, quebra. */}
      <div className="flex items-center gap-1 overflow-x-auto p-1 [scrollbar-width:thin] md:flex-wrap">
        <Grupo rotulo="Desfazer">
          <Botao rotulo="Desfazer (Ctrl+Z)" desativado={!e.desfazer} onClick={() => c().undo().run()}><Undo2 size={16} aria-hidden /></Botao>
          <Botao rotulo="Refazer (Ctrl+Y)" desativado={!e.refazer} onClick={() => c().redo().run()}><Redo2 size={16} aria-hidden /></Botao>
        </Grupo>
        <Grupo rotulo="Fonte">
          <MenuFlutuante rotulo="Estilo do parágrafo" className={CLASSE} botao={<span className="w-14 truncate text-left">{ESTILOS.find((x) => x.nivel === e.nivel)?.nome}</span>}>
            {(fechar) =>
              ESTILOS.map((x) => (
                <OpcaoDoMenu key={x.nivel} ativa={x.nivel === e.nivel} aoEscolher={() => ((x.nivel ? c().setHeading({ level: x.nivel }) : c().setParagraph()).run(), fechar())}>
                  <span className={x.classe}>{x.nome}</span>
                </OpcaoDoMenu>
              ))
            }
          </MenuFlutuante>
          <MenuFlutuante rotulo="Fonte" className={CLASSE} botao={<span className="w-20 truncate text-left">{nomeDaFonte(e.fonte)}</span>}>
            {(fechar) =>
              FONTES.map((f, i) => (
                <OpcaoDoMenu key={f.nome} ativa={f.nome === nomeDaFonte(e.fonte)} aoEscolher={() => ((i ? c().setFontFamily(f.css) : c().unsetFontFamily()).run(), fechar())}>
                  <span style={{ fontFamily: f.css }}>{f.nome}</span>
                </OpcaoDoMenu>
              ))
            }
          </MenuFlutuante>
          <MenuFlutuante rotulo="Tamanho da fonte" className={CLASSE} botao={<span className="w-6 text-left tabular-nums">{tamanho || "–"}</span>}>
            {(fechar) =>
              TAMANHOS.map((t) => (
                <OpcaoDoMenu key={t} ativa={String(t) === tamanho} aoEscolher={() => (c().setFontSize(`${t}pt`).run(), fechar())}>
                  <span className="tabular-nums">{t}</span>
                </OpcaoDoMenu>
              ))
            }
          </MenuFlutuante>
        </Grupo>
        <Grupo rotulo="Texto">
          <Botao rotulo="Negrito (Ctrl+B)" ativo={e.negrito} onClick={() => c().toggleBold().run()}><Bold size={16} aria-hidden /></Botao>
          <Botao rotulo="Itálico (Ctrl+I)" ativo={e.italico} onClick={() => c().toggleItalic().run()}><Italic size={16} aria-hidden /></Botao>
          <Botao rotulo="Sublinhado (Ctrl+U)" ativo={e.sublinhado} onClick={() => c().toggleUnderline().run()}><Underline size={16} aria-hidden /></Botao>
          <Botao rotulo="Riscado (Ctrl+Shift+S)" ativo={e.riscado} onClick={() => c().toggleStrike().run()}><Strikethrough size={16} aria-hidden /></Botao>
          <MenuFlutuante rotulo="Cor do texto" className={CLASSE} botao={<span className="flex flex-col items-center"><Baseline size={16} aria-hidden /><span className="h-0.5 w-4" style={{ backgroundColor: e.cor ?? "currentColor" }} /></span>}>
            {(fechar) => <Cores atual={e.cor} semCor="Automática" aoEscolher={(cor) => ((cor ? c().setColor(cor) : c().unsetColor()).run(), fechar())} />}
          </MenuFlutuante>
          <MenuFlutuante rotulo="Cor de realce" className={CLASSE} botao={<span className="flex flex-col items-center"><Highlighter size={16} aria-hidden /><span className="h-0.5 w-4" style={{ backgroundColor: e.realce ?? "transparent" }} /></span>}>
            {(fechar) => <Cores atual={e.realce} semCor="Sem realce" aoEscolher={(cor) => ((cor ? c().setBackgroundColor(cor) : c().unsetBackgroundColor()).run(), fechar())} />}
          </MenuFlutuante>
        </Grupo>
        <Grupo rotulo="Parágrafo">
          <MenuFlutuante rotulo="Alinhamento" className={CLASSE} botao={<Alinhar size={16} aria-hidden />}>
            {(fechar) =>
              ALINHAMENTOS.map(({ valor, nome, Icone }) => (
                <OpcaoDoMenu key={valor} ativa={valor === e.alinhamento} aoEscolher={() => (c().setTextAlign(valor).run(), fechar())}>
                  <Icone size={16} aria-hidden /> {nome}
                </OpcaoDoMenu>
              ))
            }
          </MenuFlutuante>
          <Botao rotulo="Lista com marcadores" ativo={e.marcadores} onClick={() => c().toggleBulletList().run()}><List size={16} aria-hidden /></Botao>
          <Botao rotulo="Lista numerada" ativo={e.numeros} onClick={() => c().toggleOrderedList().run()}><ListOrdered size={16} aria-hidden /></Botao>
          <Botao rotulo="Diminuir recuo" desativado={!e.naLista && !e.recuo} onClick={() => recuar(-1)}><IndentDecrease size={16} aria-hidden /></Botao>
          <Botao rotulo="Aumentar recuo" onClick={() => recuar(1)}><IndentIncrease size={16} aria-hidden /></Botao>
          <MenuFlutuante rotulo="Espaçamento" className={CLASSE} botao={<UnfoldVertical size={16} aria-hidden />}>
            {(fechar) => (
              <>
                <p className="px-2.5 pb-0.5 pt-1 text-xs text-muted">Entre linhas</p>
                {ENTRELINHAS.map((x) => (
                  <OpcaoDoMenu key={x.valor} ativa={e.entrelinha === x.valor} aoEscolher={() => (noBloco({ entrelinha: x.valor }), fechar())}>
                    {x.nome}
                  </OpcaoDoMenu>
                ))}
                <p className="mt-1 border-t border-linha px-2.5 pb-0.5 pt-1.5 text-xs text-muted">Entre parágrafos</p>
                <OpcaoDoMenu ativa={e.espacoAntes} aoEscolher={() => (noBloco({ espacoAntes: e.espacoAntes ? null : "10pt" }), fechar())}>Espaço antes</OpcaoDoMenu>
                <OpcaoDoMenu ativa={e.espacoDepois} aoEscolher={() => (noBloco({ espacoDepois: e.espacoDepois ? null : "10pt" }), fechar())}>Espaço depois</OpcaoDoMenu>
              </>
            )}
          </MenuFlutuante>
        </Grupo>
        <Grupo rotulo="Inserir">
          <MenuFlutuante rotulo="Link" className={`${CLASSE} ${e.link ? "bg-floresta-clara text-floresta-texto" : ""}`} comSeta={false} botao={<Link2 size={16} aria-hidden />}>
            {(fechar) => <EditarLink editor={editor} fechar={fechar} />}
          </MenuFlutuante>
          <Botao rotulo="Imagem na mensagem" onClick={aoInserirImagem}><ImagePlus size={16} aria-hidden /></Botao>
          <MenuFlutuante rotulo="Inserir tabela" className={CLASSE} botao={<Table2 size={16} aria-hidden />}>
            {(fechar) => <EscolherTabela aoEscolher={(l, col) => (inserirTabela(editor, l, col), fechar())} />}
          </MenuFlutuante>
          <MenuFlutuante rotulo="Emoji" className={CLASSE} comSeta={false} botao={<Smile size={16} aria-hidden />}>
            {(fechar) => <PainelDeEmojis aoEscolher={(emoji) => (c().insertContent(emoji).run(), fechar())} className="w-80 max-w-[calc(100vw-2rem)]" />}
          </MenuFlutuante>
        </Grupo>
        <Grupo rotulo="Mais">
          <Botao rotulo="Limpar formatação" onClick={() => c().unsetAllMarks().setParagraph().resetAttributes("paragraph", ["textAlign", "entrelinha", "espacoAntes", "espacoDepois", "recuo"]).run()}>
            <RemoveFormatting size={16} aria-hidden />
          </Botao>
          <MenuFlutuante rotulo="Mais formatação" className={CLASSE} comSeta={false} botao={<Ellipsis size={16} aria-hidden />}>
            {(fechar) => (
              <>
                <OpcaoDoMenu ativa={e.citacao} aoEscolher={() => (c().toggleBlockquote().run(), fechar())}><Quote size={16} aria-hidden /> Citação</OpcaoDoMenu>
                <OpcaoDoMenu aoEscolher={() => (c().setHorizontalRule().run(), fechar())}><Minus size={16} aria-hidden /> Linha divisória</OpcaoDoMenu>
                <OpcaoDoMenu ativa={e.sub} aoEscolher={() => (c().unsetSuperscript().toggleSubscript().run(), fechar())}><Subscript size={16} aria-hidden /> Subscrito</OpcaoDoMenu>
                <OpcaoDoMenu ativa={e.sup} aoEscolher={() => (c().unsetSubscript().toggleSuperscript().run(), fechar())}><Superscript size={16} aria-hidden /> Sobrescrito</OpcaoDoMenu>
              </>
            )}
          </MenuFlutuante>
        </Grupo>
      </div>
      {e.imagem ? (
        <div role="group" aria-label="Imagem" className="flex items-center gap-1 overflow-x-auto border-t border-linha bg-superficie-2 p-1">
          <span className="px-1.5 text-xs text-muted">Imagem</span>
          <Botao rotulo="Tamanho pequeno" onClick={() => dimensionar(0.25)}>Pequena</Botao>
          <Botao rotulo="Tamanho médio" onClick={() => dimensionar(0.5)}>Média</Botao>
          <Botao rotulo="Tamanho grande" onClick={() => dimensionar("original")}>Grande</Botao>
          <Botao rotulo="Ver maior" onClick={() => aoAmpliar(e.imagem!.src)}><Maximize2 size={15} aria-hidden /> Ver maior</Botao>
          <Botao rotulo="Tirar a imagem" onClick={() => c().deleteSelection().run()}><Trash2 size={15} aria-hidden /> Tirar</Botao>
        </div>
      ) : e.tabela ? (
        <div role="group" aria-label="Tabela" className="flex items-center gap-1 overflow-x-auto border-t border-linha bg-superficie-2 p-1">
          <span className="px-1.5 text-xs text-muted">Tabela</span>
          <MenuFlutuante rotulo="Linhas" className={CLASSE} botao="Linhas">
            {(fechar) => (
              <>
                <OpcaoDoMenu aoEscolher={() => (c().addRowBefore().run(), fechar())}>Inserir acima</OpcaoDoMenu>
                <OpcaoDoMenu aoEscolher={() => (c().addRowAfter().run(), fechar())}>Inserir abaixo</OpcaoDoMenu>
                <OpcaoDoMenu perigo aoEscolher={() => (c().deleteRow().run(), fechar())}>Excluir linha</OpcaoDoMenu>
              </>
            )}
          </MenuFlutuante>
          <MenuFlutuante rotulo="Colunas" className={CLASSE} botao="Colunas">
            {(fechar) => (
              <>
                <OpcaoDoMenu aoEscolher={() => (c().addColumnBefore().run(), fechar())}>Inserir à esquerda</OpcaoDoMenu>
                <OpcaoDoMenu aoEscolher={() => (c().addColumnAfter().run(), fechar())}>Inserir à direita</OpcaoDoMenu>
                <OpcaoDoMenu perigo aoEscolher={() => (c().deleteColumn().run(), fechar())}>Excluir coluna</OpcaoDoMenu>
              </>
            )}
          </MenuFlutuante>
          <MenuFlutuante rotulo="Células" className={CLASSE} botao="Células">
            {(fechar) => (
              <>
                <OpcaoDoMenu desativada={!e.mesclar} aoEscolher={() => (c().mergeCells().run(), fechar())}>Mesclar as escolhidas</OpcaoDoMenu>
                <OpcaoDoMenu desativada={!e.dividir} aoEscolher={() => (c().splitCell().run(), fechar())}>Dividir</OpcaoDoMenu>
                {([["top", "Alinhar em cima"], ["middle", "Alinhar no meio"], ["bottom", "Alinhar embaixo"]] as const).map(([v, nome]) => (
                  <OpcaoDoMenu key={v} aoEscolher={() => (c().setCellAttribute("vertical", v).run(), fechar())}>{nome}</OpcaoDoMenu>
                ))}
              </>
            )}
          </MenuFlutuante>
          <MenuFlutuante rotulo="Cor da célula" className={CLASSE} botao={<><PaintBucket size={15} aria-hidden /> Cor</>}>
            {(fechar) => <Cores atual={e.corDaCelula} semCor="Sem cor" aoEscolher={(cor) => (c().setCellAttribute("corDeFundo", cor).run(), fechar())} />}
          </MenuFlutuante>
          <Botao rotulo="Linha de título" onClick={() => c().toggleHeaderRow().run()}>Título</Botao>
          <Botao rotulo="Bordas" ativo={!e.semBordas} onClick={() => c().updateAttributes("table", { semBordas: !e.semBordas }).run()}>Bordas</Botao>
          <Botao rotulo="Excluir tabela" onClick={() => c().deleteTable().run()}><Trash2 size={15} aria-hidden /> Excluir</Botao>
        </div>
      ) : null}
    </div>
  );
}
