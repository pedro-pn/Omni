import { Search, Smile, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { buscarEmojis, carregarEmojis, comTom, FAMILIA_EMOJI, guardarRecente, guardarTom, lerRecentes, lerTom, NOMES_DOS_TONS, semTom, TONS, type CategoriaDeEmojis } from "../../lib/emojis.ts";
import { ouvirAtalho } from "../../lib/whatsapp-tela.ts";
import { Carregando } from "../comum/Carregando.tsx";

/**
 * Painel com todos os emojis (15/12/2026), o mesmo na caixa de escrever e nas reações: pesquisa em
 * português, categorias, tom de pele e os usados por último no começo. No Windows, Win + . também
 * abre os emojis do sistema. Fica dentro do formulário da caixa de escrever: nada de <form> aqui, e o
 * Enter da pesquisa escolhe o primeiro em vez de enviar a mensagem.
 */
export function PainelDeEmojis({ aoEscolher, className = "" }: { aoEscolher: (emoji: string) => void; className?: string }) {
  const [categorias, setCategorias] = useState<CategoriaDeEmojis[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  // Os de quando abriu: a ordem não muda embaixo do mouse de quem escolhe vários seguidos.
  const [recentes] = useState(lerRecentes);
  const [aba, setAba] = useState(0);
  const [termo, setTermo] = useState("");
  const [tom, setTom] = useState(lerTom);
  const [escolhendoTom, setEscolhendoTom] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const pesquisa = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    carregarEmojis().then(
      (c) => vivo && setCategorias(c),
      () => vivo && setFalhou(true),
    );
    return () => {
      vivo = false;
    };
  }, []);
  // Com mouse, já abre na pesquisa (no celular, o teclado cobriria o painel); ao fechar com o foco
  // ainda aqui, ele volta para onde estava.
  useLayoutEffect(() => {
    const painel = raiz.current;
    const antes = document.activeElement;
    if (window.matchMedia("(pointer: fine)").matches) pesquisa.current?.focus({ preventScroll: true });
    return () => {
      if (painel?.contains(document.activeElement) && antes instanceof HTMLElement && antes.isConnected) antes.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    lista.current?.scrollTo(0, 0);
  }, [aba, termo]);

  const nomes = useMemo(() => new Map(categorias?.flatMap((c) => c.emojis.map((e) => [e.emoji, e.nome] as const))), [categorias]);
  const achados = useMemo(() => (categorias && termo.trim() ? buscarEmojis(categorias, termo) : null), [categorias, termo]);
  const escolher = (emoji: string) => {
    guardarRecente(emoji);
    aoEscolher(emoji);
  };
  const atual = categorias?.[aba];
  const secoes = achados
    ? [{ nome: "Resultados", emojis: achados.map((e) => comTom(e, tom)) }]
    : atual
      ? [...(aba === 0 && recentes.length ? [{ nome: "Recentes", emojis: recentes }] : []), { nome: atual.nome, emojis: atual.emojis.map((e) => comTom(e, tom)) }]
      : [];
  return (
    <div ref={raiz} role="dialog" aria-label="Emojis" className={`w-[min(22rem,calc(100vw-2rem))] ${className}`}>
      <div className="flex h-11 items-center gap-1 px-2 pt-1.5">
        {escolhendoTom ? (
          <div role="radiogroup" aria-label="Tom de pele" className="flex flex-1 items-center justify-end gap-0.5">
            {TONS.map((t, i) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={t === tom}
                aria-label={NOMES_DOS_TONS[i]}
                title={NOMES_DOS_TONS[i]}
                onClick={() => {
                  setTom(t);
                  guardarTom(t);
                  setEscolhendoTom(false);
                }}
                className={`flex size-9 items-center justify-center rounded text-xl hover:bg-superficie-2 ${t === tom ? "bg-superficie-2" : ""}`}
              >
                {`✋${t}`}
              </button>
            ))}
          </div>
        ) : (
          <>
            <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-linha px-2 focus-within:border-floresta">
              <Search size={16} aria-hidden className="shrink-0 text-muted" />
              <input
                ref={pesquisa}
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const primeiro = achados?.[0];
                  if (primeiro && !e.nativeEvent.isComposing) escolher(comTom(primeiro, tom));
                }}
                placeholder="Pesquisar emoji"
                aria-label="Pesquisar emoji"
                maxLength={40}
                className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
              />
              {termo && (
                <button type="button" onClick={() => (setTermo(""), pesquisa.current?.focus())} aria-label="Limpar a pesquisa" className="shrink-0 rounded p-0.5 text-muted hover:text-ink">
                  <X size={15} aria-hidden />
                </button>
              )}
            </label>
            <button type="button" onClick={() => setEscolhendoTom(true)} aria-label="Tom de pele" title="Tom de pele" className="flex size-9 shrink-0 items-center justify-center rounded text-xl hover:bg-superficie-2">
              {`✋${tom}`}
            </button>
          </>
        )}
      </div>
      <div role="tablist" aria-label="Categorias" style={{ fontFamily: FAMILIA_EMOJI }} className="mt-1 flex border-b border-linha px-1 pb-1">
        {categorias?.map((c, i) => {
          const ativa = !achados && aba === i;
          return (
            <button
              key={c.nome}
              type="button"
              role="tab"
              aria-selected={ativa}
              aria-label={c.nome}
              title={c.nome}
              onClick={() => (setAba(i), setTermo(""))}
              className={`min-w-0 flex-1 rounded py-1 text-lg leading-6 hover:bg-superficie-2 ${ativa ? "bg-superficie-2" : ""}`}
            >
              {c.icone}
            </button>
          );
        })}
      </div>
      <div ref={lista} className="h-[min(16rem,40dvh)] overflow-y-auto overscroll-contain px-1.5 pb-1.5">
        {!categorias && !falhou && <Carregando rotulo="Carregando os emojis" className="pt-16" />}
        {falhou && <p className="px-2 py-6 text-center text-sm text-muted">Não foi possível carregar os emojis. Feche e abra de novo.</p>}
        {achados?.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted">Nenhum emoji encontrado.</p>}
        {secoes.map(
          (s) =>
            s.emojis.length > 0 && (
              <section key={s.nome} aria-label={s.nome}>
                <p className="rotulo px-1 pb-1 pt-2 text-muted">{s.nome}</p>
                <div style={{ fontFamily: FAMILIA_EMOJI }} className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                  {s.emojis.map((e) => {
                    const nome = nomes.get(e) ?? nomes.get(semTom(e)) ?? e;
                    return (
                      <button key={e} type="button" onClick={() => escolher(e)} aria-label={nome} title={nome} className="flex h-9 items-center justify-center rounded text-2xl leading-none hover:bg-superficie-2">
                        {e}
                      </button>
                    );
                  })}
                </div>
              </section>
            ),
        )}
      </div>
    </div>
  );
}

export function BotaoEmojis({ aoEscolher, comAtalho = false }: { aoEscolher: (emoji: string) => void; /** Abre com Ctrl+Alt+E (a caixa da conversa). */ comAtalho?: boolean }) {
  const [aberto, setAberto] = useState(false);
  useEffect(() => (comAtalho ? ouvirAtalho((a) => a === "emojis" && setAberto((x) => !x)) : undefined), [comAtalho]);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  return (
    <div ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-label="Emojis"
        title="Emojis"
        className="flex size-10 items-center justify-center rounded-md border border-linha hover:bg-superficie-2"
      >
        <Smile size={18} aria-hidden />
      </button>
      {aberto && <PainelDeEmojis aoEscolher={aoEscolher} className="absolute bottom-12 left-0 z-30 rounded-lg border border-linha bg-superficie shadow-xl" />}
    </div>
  );
}
