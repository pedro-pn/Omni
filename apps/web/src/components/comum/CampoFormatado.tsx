import { Bold, Code, Italic, List, ListOrdered, Strikethrough, TextQuote, Underline, type LucideIcon } from "lucide-react";
import { useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from "react";

import { aplicarFormato, formatoDoAtalho, type Formato } from "../../lib/formatar-texto.ts";

const BOTOES: Array<{ formato: Formato; rotulo: string; teclas?: string; icone: LucideIcon }> = [
  { formato: "negrito", rotulo: "Negrito", teclas: "Ctrl+B", icone: Bold },
  { formato: "italico", rotulo: "Itálico", teclas: "Ctrl+I", icone: Italic },
  { formato: "sublinhado", rotulo: "Sublinhado", teclas: "Ctrl+U", icone: Underline },
  { formato: "riscado", rotulo: "Riscado", teclas: "Ctrl+Shift+X", icone: Strikethrough },
  { formato: "codigo", rotulo: "Código", teclas: "Ctrl+E", icone: Code },
  { formato: "lista", rotulo: "Lista", icone: List },
  { formato: "numerada", rotulo: "Lista numerada", icone: ListOrdered },
  { formato: "citacao", rotulo: "Citação", icone: TextQuote },
];

/**
 * Caixa de texto com a formatação do WhatsApp (15/12/2026): selecionar um trecho mostra a barra em cima
 * da caixa, e os atalhos valem sempre. A barra fica presa ao elemento `relative` em volta.
 * `sublinhado`: só onde quem lê está no Omni — o WhatsApp não tem, e no celular sairia "__assim__".
 */
export function CampoFormatado({
  campo,
  sublinhado = false,
  onSelect,
  onBlur,
  onKeyDown,
  ...resto
}: ComponentProps<"textarea"> & { campo?: RefObject<HTMLTextAreaElement | null>; sublinhado?: boolean }) {
  const proprio = useRef<HTMLTextAreaElement>(null);
  const caixa = campo ?? proprio;
  const barra = useRef<HTMLDivElement>(null);
  const [aberta, setAberta] = useState(false);
  /** O botão que recebe o Tab; as setas andam entre eles. */
  const [parada, setParada] = useState(0);
  const botoes = BOTOES.filter((b) => sublinhado || b.formato !== "sublinhado");

  const formatar = (formato: Formato) => {
    const t = caixa.current;
    if (!t) return;
    const r = aplicarFormato(t.value, t.selectionStart, t.selectionEnd, formato);
    if (t.maxLength > 0 && t.value.length - (r.fim - r.inicio) + r.novo.length > t.maxLength) return;
    t.focus();
    t.setSelectionRange(r.inicio, r.fim);
    // execCommand é o único jeito de a troca entrar no desfazer (Ctrl+Z) da caixa; e avisa o React (input).
    const feito = r.novo ? document.execCommand("insertText", false, r.novo) : document.execCommand("delete");
    if (!feito) {
      t.setRangeText(r.novo, r.inicio, r.fim, "end");
      t.dispatchEvent(new Event("input", { bubbles: true }));
    }
    t.setSelectionRange(r.selInicio, r.selFim);
  };
  const andar = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      caixa.current?.focus();
      return;
    }
    const n = botoes.length;
    const i = e.key === "ArrowRight" ? (parada + 1) % n : e.key === "ArrowLeft" ? (parada + n - 1) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (i < 0) return;
    e.preventDefault();
    setParada(i);
    barra.current?.querySelectorAll("button")[i]?.focus();
  };

  return (
    <>
      {aberta && (
        <div
          ref={barra}
          role="toolbar"
          aria-label="Formatar o texto"
          onKeyDown={andar}
          onBlur={(e) => {
            if (e.relatedTarget !== caixa.current && !e.currentTarget.contains(e.relatedTarget)) setAberta(false);
          }}
          className="absolute bottom-full left-0 z-20 mb-1 flex max-w-full gap-0.5 rounded-lg border border-linha bg-superficie p-1 shadow-lg"
        >
          {botoes.map((b, i) => (
            <button
              key={b.formato}
              type="button"
              tabIndex={i === Math.min(parada, botoes.length - 1) ? 0 : -1}
              // O foco fica na caixa: sem isto, o toque desfaz a seleção.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatar(b.formato)}
              onFocus={() => setParada(i)}
              aria-label={b.rotulo}
              title={b.teclas ? `${b.rotulo} (${b.teclas})` : b.rotulo}
              className="flex size-8 items-center justify-center rounded text-muted hover:bg-superficie-2 hover:text-ink"
            >
              <b.icone size={17} aria-hidden />
            </button>
          ))}
        </div>
      )}
      <textarea
        {...resto}
        ref={caixa}
        onSelect={(e) => {
          const t = e.currentTarget;
          setAberta(Boolean(t.value.slice(t.selectionStart, t.selectionEnd).trim()));
          onSelect?.(e);
        }}
        onBlur={(e) => {
          if (!barra.current?.contains(e.relatedTarget)) setAberta(false);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          const formato = formatoDoAtalho(e, sublinhado, /Mac|iPhone|iPad/.test(navigator.platform));
          if (formato) {
            e.preventDefault();
            return formatar(formato);
          }
          onKeyDown?.(e);
        }}
      />
    </>
  );
}
