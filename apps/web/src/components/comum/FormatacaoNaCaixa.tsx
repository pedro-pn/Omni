import type { EstiloNaCaixa, PedacoNaCaixa } from "@omni/core";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A formatação na caixa de escrever (22/12/2026; regras em packages/core/src/formatacao.ts,
 * `pedacosNaCaixa`): o texto da caixa desenhado já formatado, por cima dela, enquanto a pessoa
 * escreve. A caixa continua a mesma textarea (cursor, seleção, desfazer, atalhos, corretor, colar); só
 * as letras dela ficam transparentes enquanto o texto tem formatação (`campo-realcado` em styles.css),
 * e esta camada, sem toque, desenha as mesmas letras no mesmo lugar.
 *
 * Para cada letra cair onde está a da caixa, nada aqui muda a largura do texto: negrito por contorno
 * (não pelo peso da fonte), itálico inclinado pelo navegador (a Poppins carregada não tem itálico; se
 * um dia o itálico dela entrar em styles.css, isto desalinha), código só com fundo (sem a fonte
 * monoespaçada). O tamanho, a posição e a fonte vêm da própria caixa, medidos a cada desenho, a cada
 * mudança de tamanho e acompanhando a rolagem dela.
 */
export function FormatacaoNaCaixa({ campo, texto, pedacos }: { campo: RefObject<HTMLTextAreaElement | null>; texto: string; pedacos: PedacoNaCaixa[] }) {
  const camada = useRef<HTMLDivElement>(null);

  // A cada desenho (o texto mudou, ou algo em volta mudou a caixa de lugar).
  useLayoutEffect(() => {
    if (campo.current && camada.current) alinhar(campo.current, camada.current);
  });
  useEffect(() => {
    const t = campo.current;
    const c = camada.current;
    if (!t || !c) return;
    const rolar = () => {
      c.scrollTop = t.scrollTop;
      c.scrollLeft = t.scrollLeft;
    };
    // Mudou de tamanho: puxada pela pessoa, a janela, a barra de rolagem que apareceu.
    const tamanho = new ResizeObserver(() => alinhar(t, c));
    tamanho.observe(t);
    t.addEventListener("scroll", rolar, { passive: true });
    return () => {
      tamanho.disconnect();
      t.removeEventListener("scroll", rolar);
    };
  }, [campo]);

  return (
    <div ref={camada} aria-hidden className="campo-formatado">
      {pedacos.map((p) =>
        p.estilos.length ? (
          <span key={p.inicio} className={classes(p.estilos)}>
            {texto.slice(p.inicio, p.fim)}
          </span>
        ) : (
          texto.slice(p.inicio, p.fim)
        ),
      )}
      {/* A caixa mostra a linha vazia depois da última quebra; um bloco de texto, não. */}
      {texto.endsWith("\n") && "\u200b"}
    </div>
  );
}

const CLASSE: Record<EstiloNaCaixa, string> = {
  negrito: "fmt-negrito",
  titulo: "fmt-negrito",
  italico: "fmt-italico",
  sublinhado: "fmt-sublinhado",
  riscado: "fmt-riscado",
  codigo: "fmt-codigo",
  link: "fmt-link",
  citacao: "fmt-citacao",
  marca: "fmt-marca",
};
function classes(estilos: EstiloNaCaixa[]): string {
  const r = new Set(estilos.map((e) => CLASSE[e]));
  // Sublinhado e riscado juntos: as duas linhas (uma classe só não soma a outra).
  if (r.has("fmt-sublinhado") && r.has("fmt-riscado")) r.add("fmt-sublinhado-riscado");
  return [...r].join(" ");
}

/** O que muda onde cada letra cai: copiado da caixa como ela está agora (a fonte muda no celular). */
const DA_CAIXA = [
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant",
  "font-feature-settings",
  "font-variation-settings",
  "font-kerning",
  "font-optical-sizing",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-indent",
  "text-transform",
  "text-align",
  "text-rendering",
  "direction",
  "tab-size",
  "white-space",
  "overflow-wrap",
  "word-break",
  "line-break",
  "hyphens",
] as const;

/**
 * No iPhone e no iPad (todo navegador lá é o WebKit), a textarea põe 3 px a mais dos dois lados do
 * texto, por dentro do padding, que o CSS não mostra nem tira.
 */
const RECUO_DO_IOS = 3;
const ios = () => /iP(?:hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function alinhar(t: HTMLTextAreaElement, c: HTMLDivElement) {
  const estilo = getComputedStyle(t);
  for (const p of DA_CAIXA) c.style.setProperty(p, estilo.getPropertyValue(p));
  if (ios()) {
    c.style.paddingLeft = `${parseFloat(estilo.paddingLeft) + RECUO_DO_IOS}px`;
    c.style.paddingRight = `${parseFloat(estilo.paddingRight) + RECUO_DO_IOS}px`;
  }
  // A área de dentro da borda, sem a barra de rolagem: a mesma largura em que o texto da caixa quebra.
  c.style.left = `${t.offsetLeft + t.clientLeft}px`;
  c.style.top = `${t.offsetTop + t.clientTop}px`;
  c.style.width = `${t.clientWidth}px`;
  c.style.height = `${t.clientHeight}px`;
  c.scrollTop = t.scrollTop;
  c.scrollLeft = t.scrollLeft;
}
