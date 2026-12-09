import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as EventoDePonteiro } from "react";

import { marcarNovidadesVistas, minhasNovidades } from "../../lib/novidades-fns.ts";
import { paraEsteAparelho, type Novidade } from "../../lib/novidades.ts";
import { VERSAO_ATUAL } from "../../lib/versoes.ts";
import { DialogoSobre } from "./SobreOmni.tsx";

/**
 * Novidades do Omni (04/12/2026; juntas desde 09/12/2026): ao abrir o Omni, as funções novas que a
 * pessoa ainda não viu aparecem num diálogo só, com o GIF de cada uma, passando para o lado (setas,
 * teclado ou deslizar). Uma vez por conta e só no prazo (regras em lib/novidades.ts); contam como
 * vistas assim que aparecem. O botão Novidades do trilho mostra todas as que estão no ar. A novidade
 * só de computador não aparece (nem conta) no celular.
 */

const CHAVE = ["novidades"];

/** Computador (mouse e tela larga): lido depois de montar, porque o servidor não sabe. */
function useComputador(): boolean | null {
  const [computador, setComputador] = useState<boolean | null>(null);
  useEffect(() => setComputador(window.matchMedia("(pointer: fine) and (min-width: 768px)").matches), []);
  return computador;
}

/** As novidades no ar para a pessoa neste aparelho e quais ela ainda não viu. */
export function useNovidades(ativo = true) {
  const computador = useComputador();
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => minhasNovidades(),
    enabled: ativo && computador !== null,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const noAr = q.data && computador !== null ? paraEsteAparelho(q.data.noAr, computador) : [];
  const vistas = new Set(q.data?.vistas ?? []);
  return { noAr, naoVistas: noAr.filter((n) => !vistas.has(n.id)) };
}

/** Marca como vistas (uma vez por conta) as que apareceram. */
function useMarcarVistas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => marcarNovidadesVistas({ data: { ids } }),
    onMutate: (ids) =>
      qc.setQueryData<Awaited<ReturnType<typeof minhasNovidades>>>(CHAVE, (d) => (d ? { ...d, vistas: [...new Set([...d.vistas, ...ids])] } : d)),
  });
}

/** Ao abrir o Omni: as que a pessoa ainda não viu, todas num diálogo só. */
export function AvisoDeNovidade() {
  const { naoVistas } = useNovidades();
  // A lista fica a mesma enquanto o diálogo está aberto (marcar como vista não a esvazia).
  const [mostrar, setMostrar] = useState<Novidade[] | null>(null);
  const marcar = useMarcarVistas();
  useEffect(() => {
    if (mostrar !== null || !naoVistas.length) return;
    setMostrar(naoVistas);
    marcar.mutate(naoVistas.map((n) => n.id));
  }, [naoVistas, mostrar, marcar]);
  if (!mostrar?.length) return null;
  return <DialogoDeNovidades novidades={mostrar} aoFechar={() => setMostrar([])} />;
}

/**
 * O diálogo: uma novidade por vez, com o GIF em cima; setas nos lados da imagem, ← e → no teclado,
 * deslizar no celular e os pontos embaixo. "Próxima" até a última; nela, "Entendi". Embaixo, o que
 * mudou na versão (Sobre o Omni).
 */
export function DialogoDeNovidades({ novidades, aoFechar }: { novidades: Novidade[]; aoFechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState(0);
  const [sobre, setSobre] = useState(false);
  const toque = useRef<{ x: number; y: number; id: number } | null>(null);
  const n = novidades.length;
  const atual = novidades[Math.min(i, n - 1)]!;
  const ultima = i >= n - 1;
  const ir = (j: number) => setI(Math.max(0, Math.min(n - 1, j)));
  useEffect(() => {
    if (!dialogo.current?.open) dialogo.current?.showModal();
  }, []);
  // A próxima imagem já vem carregando (os GIFs têm algumas centenas de KB).
  useEffect(() => {
    const prox = novidades[i + 1];
    if (prox) new Image().src = prox.imagem.src;
  }, [i, novidades]);
  const comecarToque = (e: EventoDePonteiro) => {
    if (e.pointerType === "mouse") return;
    toque.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const terminarToque = (e: EventoDePonteiro) => {
    const t = toque.current;
    toque.current = null;
    if (!t || t.id !== e.pointerId) return;
    const dx = e.clientX - t.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - t.y)) ir(i + (dx < 0 ? 1 : -1));
  };
  const seta = "absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white shadow-md backdrop-blur-sm hover:bg-black/60 disabled:pointer-events-none disabled:opacity-0";
  return (
    <>
      <dialog
        ref={dialogo}
        onCancel={(e) => {
          e.preventDefault();
          aoFechar();
        }}
        // Clicar fora do cartão (no fundo escuro) fecha.
        onClick={(e) => {
          if (e.target === e.currentTarget) aoFechar();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") ir(i + 1);
          else if (e.key === "ArrowLeft") ir(i - 1);
          else return;
          e.preventDefault();
        }}
        aria-labelledby="novidade-titulo"
        aria-roledescription="carrossel"
        className="m-auto w-[min(48rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-linha bg-superficie p-0 text-ink shadow-2xl backdrop:bg-black/50"
      >
        <div className="relative touch-pan-y border-b border-linha bg-floresta" onPointerDown={comecarToque} onPointerUp={terminarToque} onPointerCancel={() => (toque.current = null)}>
          <img
            key={atual.id}
            src={atual.imagem.src}
            width={atual.imagem.largura}
            height={atual.imagem.altura}
            alt={atual.imagem.alt}
            draggable={false}
            className="mx-auto block h-auto max-h-[60vh] w-full object-contain motion-safe:animate-[omni-entrar_160ms_ease-out]"
          />
          <button type="button" onClick={aoFechar} aria-label="Fechar" title="Fechar" className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/60">
            <X size={18} aria-hidden />
          </button>
          {n > 1 && (
            <>
              <button type="button" onClick={() => ir(i - 1)} disabled={i === 0} aria-label="Novidade anterior" className={`${seta} left-2`}>
                <ChevronLeft size={22} aria-hidden />
              </button>
              <button type="button" onClick={() => ir(i + 1)} disabled={ultima} aria-label="Próxima novidade" className={`${seta} right-2`}>
                <ChevronRight size={22} aria-hidden />
              </button>
            </>
          )}
        </div>
        <div className="grid gap-2 px-6 pb-5 pt-4" aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-full bg-floresta-clara px-2.5 py-0.5 text-xs font-semibold text-floresta-texto">Novidade</span>
            {n > 1 && (
              <span className="text-xs tabular-nums text-muted">
                {i + 1} de {n}
              </span>
            )}
          </div>
          <h2 id="novidade-titulo" className="text-xl font-semibold leading-tight">
            {atual.titulo}
          </h2>
          <p className="min-h-[3lh] max-w-prose text-muted">{atual.texto}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            {n > 1 ? (
              <div className="flex items-center gap-1.5" role="group" aria-label="Novidades">
                {novidades.map((x, j) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => ir(j)}
                    aria-label={`${j + 1}: ${x.titulo}`}
                    aria-current={j === i ? "step" : undefined}
                    className={`h-2 rounded-full transition-all ${j === i ? "w-6 bg-floresta" : "w-2 bg-linha hover:bg-muted"}`}
                  />
                ))}
              </div>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setSobre(true)} className="text-sm text-floresta-texto underline-offset-2 hover:underline">
                O que mudou na versão {VERSAO_ATUAL.numero}
              </button>
              {ultima ? (
                <button type="button" autoFocus onClick={aoFechar} className="min-h-11 rounded-lg bg-floresta px-6 font-medium text-white hover:bg-floresta-escura">
                  Entendi
                </button>
              ) : (
                <button type="button" autoFocus onClick={() => ir(i + 1)} className="flex min-h-11 items-center gap-1 rounded-lg bg-floresta pl-6 pr-4 font-medium text-white hover:bg-floresta-escura">
                  Próxima <ChevronRight size={18} aria-hidden />
                </button>
              )}
            </div>
          </div>
        </div>
      </dialog>
      {sobre && <DialogoSobre aoFechar={() => setSobre(false)} />}
    </>
  );
}
