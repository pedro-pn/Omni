import { pedacosNaCaixa } from "@omni/core";
import { Bold, Code, Italic, List, ListOrdered, Strikethrough, TextQuote, Underline, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from "react";

import { comTom, FAMILIA_EMOJI, guardarRecente, lerRecentes, lerTom, type Emoji } from "../../lib/emojis.ts";
import { aplicarFormato, formatoDoAtalho, type Formato } from "../../lib/formatar-texto.ts";
import { carregarIndice, sugerirEmojis, type IndiceDeSugestoes, type SugestaoDeEmoji } from "../../lib/sugestao-emoji.ts";
import { FormatacaoNaCaixa } from "./FormatacaoNaCaixa.tsx";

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

/** Palavra digitada: o balão espera a pessoa parar de digitar (sem piscar a cada palavra de uma frase corrida). */
const ESPERA_PALAVRA_MS = 400;
const chaveDa = (s: SugestaoDeEmoji) => `${s.inicio}:${s.termo}`;

/**
 * Caixa de texto com a formatação do WhatsApp (15/12/2026): selecionar um trecho mostra a barra em cima
 * da caixa, e os atalhos valem sempre. A barra fica presa ao elemento `relative` em volta.
 * `sublinhado`: só onde quem lê está no Omni — o WhatsApp não tem, e no celular sairia "__assim__".
 * `emojis` (18/12/2026): a sugestão de emoji ao digitar (lib/sugestao-emoji.ts), no mesmo lugar da
 * barra: a palavra que tem emoji mostra o balão depois de uma pausa, e tocar troca a palavra pelo
 * emoji (Tab pega o primeiro; Enter continua enviando); ":" e duas letras pesquisam na hora, com as
 * setas, Enter e Tab, como no WhatsApp Web. Esc fecha o balão daquela palavra. A lista de emojis só
 * carrega na primeira tecla. Quem tem outra lista aberta no mesmo lugar (marcar alguém) desliga.
 * A formatação aparece na própria caixa enquanto a pessoa escreve (22/12/2026; FormatacaoNaCaixa.tsx):
 * só com `value` (caixa controlada), e a camada fica presa ao mesmo elemento `relative` da barra.
 */
export function CampoFormatado({
  campo,
  sublinhado = false,
  emojis = false,
  onSelect,
  onBlur,
  onKeyDown,
  onChange,
  ...resto
}: ComponentProps<"textarea"> & { campo?: RefObject<HTMLTextAreaElement | null>; sublinhado?: boolean; emojis?: boolean }) {
  const proprio = useRef<HTMLTextAreaElement>(null);
  const caixa = campo ?? proprio;
  const barra = useRef<HTMLDivElement>(null);
  const [aberta, setAberta] = useState(false);
  /** O botão que recebe o Tab; as setas andam entre eles. */
  const [parada, setParada] = useState(0);
  const botoes = BOTOES.filter((b) => sublinhado || b.formato !== "sublinhado");

  // ——— Sugestão de emoji ———
  /** `trecho`: o texto trocado, como estava; se a caixa mudou por fora (enviou, rascunho), o balão some. */
  const [sugestao, setSugestao] = useState<(SugestaoDeEmoji & { trecho: string }) | null>(null);
  const [destaque, setDestaque] = useState(0);
  const indice = useRef<IndiceDeSugestoes | null>(null);
  const carregando = useRef(false);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A palavra em que a pessoa apertou Esc: o balão dela não volta. */
  const dispensada = useRef<string | null>(null);
  /** A do balão à vista (o estado pode estar atrasado dentro dos eventos). */
  const mostrada = useRef<string | null>(null);
  useEffect(() => () => clearTimeout(espera.current), []);
  const esconder = () => {
    clearTimeout(espera.current);
    mostrada.current = null;
    setSugestao(null);
  };
  const conferir = (t: HTMLTextAreaElement) => {
    clearTimeout(espera.current);
    const ind = indice.current;
    const s = emojis && ind && t.selectionStart === t.selectionEnd && document.activeElement === t ? sugerirEmojis(ind, t.value, t.selectionStart, lerRecentes()) : null;
    if (!s || dispensada.current === chaveDa(s)) return esconder();
    const nova = { ...s, trecho: t.value.slice(s.inicio, s.fim) };
    const mostrar = () => {
      if (mostrada.current !== chaveDa(nova)) setDestaque(0);
      mostrada.current = chaveDa(nova);
      setSugestao(nova);
    };
    // ":" e a palavra que já tinha balão: na hora. A palavra nova: depois da pausa.
    if (s.modo === "dois-pontos" || mostrada.current) return mostrar();
    setSugestao(null);
    espera.current = setTimeout(mostrar, ESPERA_PALAVRA_MS);
  };
  /** A lista de emojis vem na primeira tecla (é grande) e não segura a digitação. */
  const carregar = () => {
    if (!emojis || indice.current || carregando.current) return;
    carregando.current = true;
    void carregarIndice()
      .then((i) => {
        indice.current = i;
        if (caixa.current) conferir(caixa.current);
      })
      .catch(() => {
        // Sem a lista (rede): só não sugere; tenta de novo na próxima tecla.
      })
      .finally(() => {
        carregando.current = false;
      });
  };
  const usar = (e: Emoji) => {
    const t = caixa.current;
    if (!t || !sugestao) return;
    const { inicio, fim } = sugestao;
    if (t.value.slice(inicio, fim) !== sugestao.trecho) return esconder();
    const emoji = comTom(e, lerTom());
    if (t.maxLength > 0 && t.value.length - (fim - inicio) + emoji.length > t.maxLength) return;
    esconder();
    t.focus();
    t.setSelectionRange(inicio, fim);
    // Como na formatação: execCommand para a troca entrar no desfazer (Ctrl+Z) e avisar o React.
    if (!document.execCommand("insertText", false, emoji)) {
      t.setRangeText(emoji, inicio, fim, "end");
      t.dispatchEvent(new Event("input", { bubbles: true }));
    }
    guardarRecente(emoji);
  };
  const atual = typeof resto.value === "string" ? resto.value : caixa.current?.value;
  const balao = emojis && sugestao && atual?.slice(sugestao.inicio, sugestao.fim) === sugestao.trecho ? sugestao : null;
  const teclaDoBalao = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!balao || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
    const n = balao.emojis.length;
    if (e.key === "Escape") {
      dispensada.current = chaveDa(balao);
      esconder();
      e.stopPropagation();
      return true;
    }
    if (balao.modo === "dois-pontos") {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && !e.shiftKey) {
        setDestaque((d) => (d + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : n - 1)) % n);
        return true;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
        usar(balao.emojis[Math.min(destaque, n - 1)]!);
        return true;
      }
      return false;
    }
    // Palavra: Enter continua enviando; Tab pega o primeiro.
    if (e.key === "Tab" && !e.shiftKey) {
      usar(balao.emojis[0]!);
      return true;
    }
    return false;
  };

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

  const tom = balao ? lerTom() : "";
  const valor = typeof resto.value === "string" ? resto.value : "";
  const pedacos = useMemo(() => pedacosNaCaixa(valor), [valor]);
  return (
    <>
      {balao && !aberta && (
        <ul
          role="listbox"
          aria-label="Sugestões de emoji"
          title={balao.modo === "dois-pontos" ? "Setas para escolher, Enter para usar" : "Tab usa o primeiro; Esc fecha"}
          className="absolute bottom-full left-0 z-20 mb-1 flex max-w-full gap-0.5 overflow-x-auto rounded-lg border border-linha bg-superficie p-1 shadow-lg"
          style={{ fontFamily: FAMILIA_EMOJI }}
        >
          {balao.emojis.map((e, i) => (
            <li key={e.emoji} role="option" aria-selected={i === (balao.modo === "dois-pontos" ? destaque : 0)}>
              <button
                type="button"
                tabIndex={-1}
                // O foco fica na caixa.
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => usar(e)}
                aria-label={e.nome}
                title={e.nome}
                className={`flex size-9 items-center justify-center rounded text-2xl leading-none hover:bg-superficie-2 ${i === (balao.modo === "dois-pontos" ? destaque : 0) ? "bg-superficie-2" : ""}`}
              >
                {comTom(e, tom)}
              </button>
            </li>
          ))}
        </ul>
      )}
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
        className={pedacos ? `${resto.className ?? ""} campo-realcado` : resto.className}
        onChange={(e) => {
          onChange?.(e);
          carregar();
          conferir(e.currentTarget);
        }}
        onSelect={(e) => {
          const t = e.currentTarget;
          setAberta(Boolean(t.value.slice(t.selectionStart, t.selectionEnd).trim()));
          // O cursor andou (clique, setas): o balão aberto acompanha ou some; balão novo, só digitando.
          if (mostrada.current) conferir(t);
          onSelect?.(e);
        }}
        onBlur={(e) => {
          if (!barra.current?.contains(e.relatedTarget)) setAberta(false);
          esconder();
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          const formato = formatoDoAtalho(e, sublinhado, /Mac|iPhone|iPad/.test(navigator.platform));
          if (formato) {
            e.preventDefault();
            return formatar(formato);
          }
          if (teclaDoBalao(e)) return e.preventDefault();
          onKeyDown?.(e);
        }}
      />
      {pedacos && <FormatacaoNaCaixa campo={caixa} texto={valor} pedacos={pedacos} />}
    </>
  );
}
