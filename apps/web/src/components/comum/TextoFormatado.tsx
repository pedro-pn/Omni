import { lerFormatacao, type BlocoFormatado, type Faixa, type LinguagemDeCodigo, type MarcaDeTexto, type TrechoFormatado } from "@omni/core";
import { Check, Copy, Square, SquareCheckBig } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { PedacoDeCodigo } from "../../lib/colorir-codigo.ts";
import { EVENTO_CONTEUDO_ABRIU } from "./RolagemDoChat.tsx";

/**
 * Texto de mensagem com a formatação do WhatsApp e do markdown (15/12/2026; regras em
 * packages/core/src/formatacao.ts): negrito, itálico, sublinhado, riscado, código, listas, tarefas,
 * citações, títulos, tabelas, links e o bloco de código com a linguagem. Sem HTML pronto: cada pedaço
 * vira um elemento do React.
 */

/** Trecho com toque (link, telefone, marcação): a posição no texto e como desenhar. */
export type TrechoComToque = Faixa & { desenhar: () => ReactNode };

const MARCA: Record<MarcaDeTexto, (filhos: ReactNode) => ReactNode> = {
  negrito: (f) => <strong className="font-semibold">{f}</strong>,
  italico: (f) => <em>{f}</em>,
  sublinhado: (f) => <u className="underline-offset-2">{f}</u>,
  riscado: (f) => <s>{f}</s>,
};
const ALINHA = { esquerda: "text-left", centro: "text-center", direita: "text-right" } as const;

export function TextoFormatado({ texto, deMim = false, comToque = [] }: { texto: string; /** No balão verde (texto branco). */ deMim?: boolean; comToque?: TrechoComToque[] }) {
  const blocos = lerFormatacao(texto, comToque);

  /** O texto da linha, com os trechos de toque que caem inteiros nele. */
  const comLigacoes = (inicio: number, fim: number): ReactNode => {
    const r: ReactNode[] = [];
    let pos = inicio;
    for (const l of comToque) {
      if (l.inicio < pos || l.fim > fim) continue;
      if (l.inicio > pos) r.push(texto.slice(pos, l.inicio));
      r.push(<Fragment key={l.inicio}>{l.desenhar()}</Fragment>);
      pos = l.fim;
    }
    if (pos < fim) r.push(texto.slice(pos, fim));
    return r;
  };
  const trechos = (lista: TrechoFormatado[], emLink = false): ReactNode =>
    lista.map((t, i) => {
      const chave = i;
      if (t.tipo === "texto") return <Fragment key={chave}>{emLink ? texto.slice(t.inicio, t.fim) : comLigacoes(t.inicio, t.fim)}</Fragment>;
      if (t.tipo === "codigo") {
        return (
          <code key={chave} className={`rounded px-1 py-px font-mono text-[0.92em] ${deMim ? "bg-black/20" : "bg-ink/10"}`}>
            {t.codigo}
          </code>
        );
      }
      if (t.tipo === "link") return <LinkEscrito key={chave} url={t.url} deMim={deMim} filhos={trechos(t.filhos, true)} texto={t.filhos.map((f) => (f.tipo === "texto" ? texto.slice(f.inicio, f.fim) : "")).join("")} />;
      return <Fragment key={chave}>{MARCA[t.tipo](trechos(t.filhos, emLink))}</Fragment>;
    });
  const desenhar = (b: BlocoFormatado, i: number): ReactNode => {
    switch (b.tipo) {
      case "paragrafo":
        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            {b.linhas.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && "\n"}
                {trechos(l)}
              </Fragment>
            ))}
            {/* A última quebra de um bloco não abre linha: sem esta, a linha em branco do fim sumia. */}
            {b.linhas.at(-1)!.length === 0 && "\n"}
          </p>
        );
      case "titulo":
        return (
          <p key={i} className={`whitespace-pre-wrap break-words font-bold ${b.nivel === 1 ? "text-[1.3em] leading-snug" : b.nivel === 2 ? "text-[1.15em] leading-snug" : ""}`}>
            {trechos(b.filhos)}
          </p>
        );
      case "lista":
        return (
          <ul key={i}>
            {b.itens.map((x, j) => (
              <li key={j} className="flex gap-1.5" style={x.nivel ? { paddingInlineStart: `${x.nivel * 1.25}em` } : undefined}>
                {x.feito === undefined ? (
                  <span className="shrink-0">{x.numero ?? "•"}</span>
                ) : (
                  <span className="mt-[0.2em] shrink-0">{x.feito ? <SquareCheckBig size={15} aria-label="Feito" /> : <Square size={15} aria-label="A fazer" />}</span>
                )}
                <span className={`min-w-0 whitespace-pre-wrap break-words ${x.feito ? "opacity-70" : ""}`}>{trechos(x.filhos)}</span>
              </li>
            ))}
          </ul>
        );
      case "citacao":
        return (
          <blockquote key={i} className={`my-0.5 border-l-[3px] pl-2 ${deMim ? "border-white/50 text-white/85" : "border-muted/60 text-muted"}`}>
            {b.blocos.map(desenhar)}
          </blockquote>
        );
      case "codigo":
        return <BlocoDeCodigo key={i} codigo={b.codigo} linguagem={b.linguagem} />;
      case "tabela":
        return (
          <div key={i} className="my-1 max-w-full overflow-x-auto">
            <table className="border-collapse">
              <thead>
                <tr>
                  {b.cabecalho.map((c, j) => (
                    <th key={j} scope="col" className={`border px-2 py-1 font-semibold ${deMim ? "border-white/30 bg-black/15" : "border-linha bg-superficie-2"} ${ALINHA[b.alinhamento[j]!]}`}>
                      {trechos(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.linhas.map((l, j) => (
                  <tr key={j}>
                    {l.map((c, k) => (
                      <td key={k} className={`border px-2 py-1 align-top ${deMim ? "border-white/30" : "border-linha"} ${ALINHA[b.alinhamento[k]!]}`}>
                        {trechos(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "divisor":
        return <hr key={i} className={`my-2 ${deMim ? "border-white/30" : "border-linha"}`} />;
    }
  };
  return <>{blocos.map(desenhar)}</>;
}

/**
 * Link escrito como [texto](endereço): o texto pode dizer uma coisa e o endereço ser outro, então o
 * site aparece sempre ao lado (a não ser que já esteja no texto).
 */
function LinkEscrito({ url, filhos, texto, deMim }: { url: string; filhos: ReactNode; texto: string; deMim: boolean }) {
  let site: string;
  try {
    site = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return <>{filhos}</>;
  }
  return (
    <>
      <a href={url} target="_blank" rel="noopener noreferrer nofollow" title={url} className={`underline underline-offset-2 ${deMim ? "text-white" : "text-azul"}`}>
        {filhos}
      </a>
      {texto.trim().toLowerCase() !== site.toLowerCase() && <span className={deMim ? "text-white/70" : "text-muted"}> ({site})</span>}
    </>
  );
}

/** Acima disto o código aparece sem cores (colorir travaria a tela). */
const MAX_PARA_COLORIR = 20_000;

/** Bloco de código com a linguagem, Copiar e as cores; a linha comprida rola de lado, sem quebrar. */
function BlocoDeCodigo({ codigo, linguagem }: { codigo: string; linguagem: LinguagemDeCodigo | null }) {
  const [cores, setCores] = useState<PedacoDeCodigo[] | null>(null);
  const [copiado, setCopiado] = useState<"sim" | "erro" | null>(null);
  const id = linguagem?.id;
  useEffect(() => {
    setCores(null);
    if (!id || id === "plaintext" || codigo.length > MAX_PARA_COLORIR) return;
    let vivo = true;
    // Sem o módulo (rede, versão nova no ar), o código fica sem cores.
    import("../../lib/colorir-codigo.ts").then((m) => vivo && setCores(m.colorirCodigo(codigo, id))).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [codigo, id]);
  useEffect(() => {
    if (!copiado) return;
    const t = setTimeout(() => setCopiado(null), 2000);
    return () => clearTimeout(t);
  }, [copiado]);
  return (
    <div className="my-1 max-w-full overflow-hidden rounded-md border border-linha bg-superficie-2 text-ink">
      <div className="flex items-center justify-between gap-3 border-b border-linha px-2.5 py-1 text-xs text-muted">
        <span>{linguagem?.nome ?? "Código"}</span>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(codigo).then(
              () => setCopiado("sim"),
              () => setCopiado("erro"),
            )
          }
          aria-label="Copiar o código"
          className="flex min-h-6 items-center gap-1 rounded px-1 hover:text-ink"
        >
          {copiado === "sim" ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          <span role="status">{copiado === "sim" ? "Copiado" : copiado === "erro" ? "Não copiou" : "Copiar"}</span>
        </button>
      </div>
      <pre tabIndex={0} aria-label={linguagem ? `Código em ${linguagem.nome}` : "Código"} className="omni-codigo overflow-x-auto px-2.5 py-2 font-mono text-[0.92em] leading-relaxed">
        <code>{cores ? <Colorido pedacos={cores} /> : codigo}</code>
      </pre>
    </div>
  );
}

function Colorido({ pedacos }: { pedacos: PedacoDeCodigo[] }) {
  return (
    <>
      {pedacos.map((p, i) =>
        typeof p === "string" ? (
          <Fragment key={i}>{p}</Fragment>
        ) : (
          <span key={i} className={p.classe}>
            <Colorido pedacos={p.filhos} />
          </span>
        ),
      )}
    </>
  );
}

/** Daqui para cima o texto pode passar das 20 linhas à vista: mede e, se passar, corta com "Ler mais". */
const COMPRIDO = { caracteres: 700, linhas: 20 };

/** Texto comprido cortado em 20 linhas, com "Ler mais", como no WhatsApp. */
export function TextoLongo({ texto, deMim = false, children }: { texto: string; deMim?: boolean; children: ReactNode }) {
  const comprido = useMemo(() => texto.length > COMPRIDO.caracteres || texto.split("\n").length > COMPRIDO.linhas, [texto]);
  const caixa = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const [passa, setPassa] = useState(false);
  useLayoutEffect(() => {
    const c = caixa.current;
    if (!comprido || aberto || !c) return;
    const medir = () => setPassa(c.scrollHeight > c.clientHeight + 4);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(c);
    return () => ro.disconnect();
  }, [comprido, aberto, texto]);
  // O chat fica preso ao fim quando a altura cresce: avisa antes, para a leitura seguir deste ponto.
  useLayoutEffect(() => {
    if (aberto) caixa.current?.dispatchEvent(new Event(EVENTO_CONTEUDO_ABRIU, { bubbles: true }));
  }, [aberto]);
  if (!comprido) return <>{children}</>;
  const cortado = !aberto && passa;
  return (
    <>
      <div
        ref={caixa}
        // Rolou sozinho: o navegador achou a palavra buscada (Ctrl+F) ou o foco foi para um link da parte escondida.
        onScroll={aberto ? undefined : () => setAberto(true)}
        className={aberto ? undefined : `max-h-[20lh] overflow-hidden ${cortado ? "[mask-image:linear-gradient(to_top,transparent,black_3lh)]" : ""}`}
      >
        {children}
      </div>
      {cortado && (
        <button type="button" onClick={() => setAberto(true)} className={`mt-0.5 font-medium hover:underline ${deMim ? "text-white" : "text-azul"}`}>
          Ler mais
        </button>
      )}
    </>
  );
}
