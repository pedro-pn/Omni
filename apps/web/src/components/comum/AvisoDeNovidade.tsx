import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { marcarNovidadeVista, minhaNovidade } from "../../lib/novidades-fns.ts";

/**
 * Aviso de novidade ao abrir o Omni (04/12/2026): a função nova com o GIF que mostra como usar. Uma
 * vez por conta e só no prazo (regras em lib/novidades.ts); conta como visto assim que aparece. A
 * novidade só de computador não aparece (nem conta) no celular.
 */
export function AvisoDeNovidade() {
  // Lido depois de montar: o servidor não sabe se é computador.
  const [computador, setComputador] = useState<boolean | null>(null);
  useEffect(() => setComputador(window.matchMedia("(pointer: fine) and (min-width: 768px)").matches), []);
  const q = useQuery({
    queryKey: ["novidade"],
    queryFn: () => minhaNovidade(),
    enabled: computador !== null,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const novidade = q.data && (!q.data.soComputador || computador) ? q.data : null;
  const [fechada, setFechada] = useState(false);
  const vista = useMutation({ mutationFn: (id: string) => marcarNovidadeVista({ data: { id } }) });
  const marcada = useRef<string | null>(null);
  useEffect(() => {
    if (!novidade || marcada.current === novidade.id) return;
    marcada.current = novidade.id;
    vista.mutate(novidade.id);
  }, [novidade, vista]);
  const dialogo = useRef<HTMLDialogElement>(null);
  const aberto = Boolean(novidade && !fechada);
  useEffect(() => {
    if (aberto && !dialogo.current?.open) dialogo.current?.showModal();
  }, [aberto]);
  if (!novidade || fechada) return null;
  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => {
        e.preventDefault();
        setFechada(true);
      }}
      // Clicar fora do cartão (no fundo escuro) fecha.
      onClick={(e) => {
        if (e.target === e.currentTarget) setFechada(true);
      }}
      aria-labelledby="novidade-titulo"
      className="m-auto w-[min(48rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-linha bg-superficie p-0 text-ink shadow-2xl backdrop:bg-black/50"
    >
      <img
        src={novidade.imagem.src}
        width={novidade.imagem.largura}
        height={novidade.imagem.altura}
        alt={novidade.imagem.alt}
        className="block h-auto max-h-[60vh] w-full border-b border-linha object-contain"
      />
      <div className="grid gap-2 px-6 pb-5 pt-4">
        <span className="justify-self-start rounded-full bg-floresta-clara px-2.5 py-0.5 text-xs font-semibold text-floresta-texto">Novidade</span>
        <h2 id="novidade-titulo" className="text-xl font-semibold leading-tight">
          {novidade.titulo}
        </h2>
        <p className="max-w-prose text-muted">{novidade.texto}</p>
        <div className="mt-2 flex justify-end">
          <button type="button" autoFocus onClick={() => setFechada(true)} className="min-h-11 rounded-lg bg-floresta px-6 font-medium text-white hover:bg-floresta-escura">
            Entendi
          </button>
        </div>
      </div>
    </dialog>
  );
}
