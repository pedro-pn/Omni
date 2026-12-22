import { Extension } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { BackgroundColor, Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";
import { StarterKit } from "@tiptap/starter-kit";

/**
 * O que o editor de e-mail entende (22/12/2026), em cima do TipTap. O que não está aqui some ao colar
 * (o esquema do editor é a primeira limpeza; a do servidor, em server/corpo-email.ts, é a que vale).
 */

const BLOCOS = ["paragraph", "heading"];
export const PASSO_DO_RECUO = 30;
const MAX_RECUO = PASSO_DO_RECUO * 8;

const estilo = (nome: string, css: string) => ({
  default: null as string | null,
  parseHTML: (el: HTMLElement) => el.style.getPropertyValue(css) || null,
  renderHTML: (a: Record<string, unknown>) => (a[nome] ? { style: `${css}: ${String(a[nome])}` } : {}),
});

/** Entrelinha, espaço depois do parágrafo e recuo, no próprio parágrafo ou título. */
const Espacamento = Extension.create({
  name: "espacamento",
  addGlobalAttributes() {
    return [
      {
        types: BLOCOS,
        attributes: {
          entrelinha: estilo("entrelinha", "line-height"),
          espacoAntes: estilo("espacoAntes", "margin-top"),
          espacoDepois: estilo("espacoDepois", "margin-bottom"),
          recuo: {
            default: 0,
            parseHTML: (el: HTMLElement) => {
              // Só px e pt (o que o editor e o Outlook escrevem); margem negativa ou enorme, não.
              const m = /^([\d.]+)(px|pt)$/.exec(el.style.marginLeft);
              return m ? Math.min(MAX_RECUO, Math.round(Number(m[1]) * (m[2] === "pt" ? 4 / 3 : 1))) : 0;
            },
            renderHTML: (a: Record<string, unknown>) => (a.recuo ? { style: `margin-left: ${String(a.recuo)}px` } : {}),
          },
        },
      },
    ];
  },
});

const corDaCelula = {
  corDeFundo: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => el.style.backgroundColor || el.getAttribute("bgcolor") || null,
    renderHTML: (a: Record<string, unknown>) => (a.corDeFundo ? { style: `background-color: ${String(a.corDeFundo)}` } : {}),
  },
  vertical: estilo("vertical", "vertical-align"),
};
const Celula = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...corDaCelula };
  },
});
const CelulaDeTitulo = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...corDaCelula };
  },
});

const Tabela = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      semBordas: {
        default: false,
        parseHTML: (el: HTMLElement) => el.hasAttribute("data-sem-bordas"),
        renderHTML: (a: Record<string, unknown>) => (a.semBordas ? { "data-sem-bordas": "sim" } : {}),
      },
    };
  },
});

/** Só imagem que vem junto (data:): a da internet não sai no e-mail nem passa pela política da página. */
const Imagem = Image.extend({
  parseHTML() {
    return [{ tag: 'img[src^="data:image/png;base64,"], img[src^="data:image/jpeg;base64,"], img[src^="data:image/gif;base64,"]' }];
  },
  addInputRules() {
    return [];
  },
  // A tela da imagem só acompanha as alças: o tamanho escolhido na barra (ou desfeito) vai para ela aqui.
  addNodeView() {
    const criar = this.parent?.();
    if (!criar) return null;
    return (props) => {
      const tela = criar(props);
      const atualizar = tela.update?.bind(tela);
      tela.update = (no, ...resto) => {
        const ok = atualizar?.(no, ...resto) ?? false;
        const img = (tela.dom as HTMLElement).querySelector("img");
        if (ok && img && no.attrs.width) {
          img.style.width = `${String(no.attrs.width)}px`;
          img.style.height = no.attrs.height ? `${String(no.attrs.height)}px` : "";
        }
        return ok;
      };
      return tela;
    };
  },
});

export const extensoes = (dica: string) => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["mailto", "tel"], HTMLAttributes: { target: null, rel: null } },
  }),
  TextStyle,
  Color,
  BackgroundColor,
  FontFamily,
  FontSize,
  Subscript,
  Superscript,
  TextAlign.configure({ types: BLOCOS, alignments: ["left", "center", "right", "justify"] }),
  Espacamento,
  Tabela.configure({ resizable: true, cellMinWidth: 40 }),
  TableRow,
  Celula,
  CelulaDeTitulo,
  Imagem.configure({ inline: true, allowBase64: true, resize: { enabled: true, directions: ["bottom-right", "bottom-left", "top-right", "top-left"], minWidth: 24, minHeight: 24, alwaysPreserveAspectRatio: true } }),
  Placeholder.configure({ placeholder: dica }),
];
