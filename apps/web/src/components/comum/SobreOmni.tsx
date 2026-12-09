import { Bug, ChevronDown, Sparkles, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { SEM_VERSAO } from "../../lib/versao.ts";
import { dataDaVersao, VERSAO_ATUAL, VERSOES, type Versao } from "../../lib/versoes.ts";

const COMPILACAO = typeof __OMNI_VERSAO__ === "string" && __OMNI_VERSAO__ !== SEM_VERSAO ? __OMNI_VERSAO__.slice(0, 7) : null;

/**
 * Sobre o Omni (09/12/2026): a versão no ar, as funções novas e as correções dela, e as versões
 * anteriores (lib/versoes.ts). Abre pelo menu do perfil e pelo diálogo de novidades.
 */
export function DialogoSobre({ aoFechar }: { aoFechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialogo.current?.open) dialogo.current?.showModal();
  }, []);
  const anteriores = VERSOES.slice(1);
  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => {
        e.preventDefault();
        aoFechar();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) aoFechar();
      }}
      aria-labelledby="sobre-titulo"
      className="m-auto flex max-h-[min(44rem,calc(100dvh-2rem))] w-[min(36rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-linha bg-superficie p-0 text-ink shadow-2xl backdrop:bg-black/50 [&:not([open])]:hidden"
    >
      <header className="flex items-start gap-4 bg-floresta px-6 pb-5 pt-6 text-white">
        <img src="/marca/filtrovali-simbolo-white.png" alt="" className="size-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 id="sobre-titulo" className="text-xl font-semibold leading-tight">
            Sobre o Omni
          </h2>
          <p className="mt-0.5 text-white/85">
            Versão <b className="font-semibold tabular-nums">{VERSAO_ATUAL.numero}</b> · {dataDaVersao(VERSAO_ATUAL.numero)}
          </p>
          {COMPILACAO && <p className="text-xs tabular-nums text-white/60">Compilação {COMPILACAO}</p>}
        </div>
        <button type="button" onClick={aoFechar} aria-label="Fechar" className="-mr-2 -mt-1 flex size-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white">
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <ListaDaVersao v={VERSAO_ATUAL} />
        {anteriores.length > 0 && (
          <section className="mt-6 border-t border-linha pt-4">
            <h3 className="mb-2 text-sm font-semibold text-muted">Versões anteriores</h3>
            <div className="divide-y divide-linha">
              {anteriores.map((v) => (
                <details key={v.numero} className="group py-2">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md py-1 font-medium hover:text-floresta-texto [&::-webkit-details-marker]:hidden">
                    <ChevronDown size={16} aria-hidden className="shrink-0 text-muted transition-transform group-open:rotate-180" />
                    <span className="tabular-nums">{v.numero}</span>
                    <span className="text-sm font-normal text-muted">
                      {dataDaVersao(v.numero)} · {contagem(v)}
                    </span>
                  </summary>
                  <div className="pb-2 pl-6 pt-2">
                    <ListaDaVersao v={v} />
                  </div>
                </details>
              ))}
            </div>
          </section>
        )}
      </div>
      <footer className="flex justify-end border-t border-linha bg-superficie-2 px-6 py-3">
        <button type="button" autoFocus onClick={aoFechar} className="min-h-10 rounded-lg bg-floresta px-5 font-medium text-white hover:bg-floresta-escura">
          Fechar
        </button>
      </footer>
    </dialog>
  );
}

function contagem(v: Versao): string {
  const partes = [
    v.novidades.length ? `${v.novidades.length} ${v.novidades.length === 1 ? "novidade" : "novidades"}` : null,
    v.correcoes.length ? `${v.correcoes.length} ${v.correcoes.length === 1 ? "correção" : "correções"}` : null,
  ];
  return partes.filter(Boolean).join(" e ");
}

function ListaDaVersao({ v }: { v: Versao }) {
  return (
    <div className="grid gap-4">
      {v.novidades.length > 0 && (
        <section>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-floresta-texto">
            <Sparkles size={16} aria-hidden /> Novidades
          </h3>
          <ul className="grid gap-1.5">
            {v.novidades.map((t) => (
              <li key={t} className="flex gap-2 text-sm leading-snug">
                <span className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-floresta" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </section>
      )}
      {v.correcoes.length > 0 && (
        <section>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-muted">
            <Bug size={16} aria-hidden /> Correções
          </h3>
          <ul className="grid gap-1.5">
            {v.correcoes.map((t) => (
              <li key={t} className="flex gap-2 text-sm leading-snug">
                <span className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-muted" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
