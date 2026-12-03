import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ImagePlus, Palette } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { aplicarFundoEmTodos, meusFundos, salvarFundo, type MeusFundos } from "../../lib/fundos-fns.ts";
import { camadaDoDesenho } from "../../lib/fundos-desenhos.ts";
import { CORES_DE_FUNDO, DESENHOS_LIVRES, lerFundo, NOME_DO_DESENHO, type Desenho } from "../../lib/fundos.ts";
import { prepararImagemDeFundo } from "../../lib/imagem-de-fundo.ts";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Plano de fundo das conversas (0061, 0113): cor da lista (com versão escura) ou uma cor escolhida,
 * com um desenho leve por cima, ou uma imagem própria. Escolhido na conversa; "Aplicar em todos os
 * chats" leva para as outras. Sem escolha, o desenho do setor da pessoa (ou Pontos). Guardado por
 * pessoa (vale em todos os aparelhos). Regras em lib/fundos.ts, desenhos em lib/fundos-desenhos.ts.
 */

const CHAVE = ["whatsapp", "fundos"] as const;

const NOME_DA_COR: Record<(typeof CORES_DE_FUNDO)[number], string> = {
  padrao: "Padrão",
  areia: "Areia",
  menta: "Menta",
  ceu: "Céu",
  lavanda: "Lavanda",
  rosa: "Rosa",
  pessego: "Pêssego",
  cinza: "Cinza",
  grafite: "Grafite",
};

const corCss = (cor: string) => (cor.startsWith("#") ? cor : cor === "padrao" ? undefined : `var(--fundo-${cor})`);

/** A classe que escolhe o desenho claro ou escuro pelo tema (styles.css); vai junto com `estiloDoFundo`. */
export const CLASSE_DO_FUNDO = "fundo-conversa";

/** Estilo do fundo; sem fundo, nada (fica o da tela). */
export function estiloDoFundo(fundo: string | null | undefined): CSSProperties {
  const f = lerFundo(fundo);
  if (!f) return {};
  if (f.tipo === "imagem")
    return {
      backgroundImage: `linear-gradient(var(--fundo-veu), var(--fundo-veu)), url("/api/whatsapp/fundo/${f.id}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundColor: "var(--fundo)",
    };
  const estilo: Record<string, string> = {};
  const cor = corCss(f.cor);
  if (cor) estilo.backgroundColor = cor;
  const c = camadaDoDesenho(f.desenho);
  if (c) Object.assign(estilo, { "--desenho-claro": c.claro, "--desenho-escuro": c.escuro, backgroundSize: c.tamanho, backgroundPosition: c.posicao });
  return estilo as CSSProperties;
}

export function useFundos() {
  return useQuery({ queryKey: CHAVE, queryFn: () => meusFundos(), staleTime: 5 * 60_000 });
}

/** Fundo que vale nesta conversa: o dela, o geral ou o padrão da pessoa. */
export function useFundoDaConversa(chatId: string) {
  const q = useFundos();
  return q.data?.conversas[chatId] ?? q.data?.geral ?? q.data?.padrao ?? null;
}

function Amostra({ fundo, nome, escolhida, padrao, aoEscolher }: { fundo: string; nome: string; escolhida: boolean; padrao: boolean; aoEscolher: () => void }) {
  return (
    <button
      type="button"
      onClick={aoEscolher}
      aria-pressed={escolhida}
      title={padrao ? `${nome} (padrão)` : nome}
      className={`flex min-w-0 flex-col items-center gap-1 rounded-md border p-1 text-xs ${escolhida ? "border-floresta ring-1 ring-floresta" : "border-linha hover:bg-superficie-2"}`}
    >
      <span className={`relative h-9 w-full rounded ${CLASSE_DO_FUNDO}`} style={{ backgroundColor: "var(--fundo)", ...estiloDoFundo(fundo) }} aria-hidden>
        {padrao && <span className="absolute right-0.5 top-0.5 rounded bg-floresta px-1 text-[9px] font-semibold leading-tight text-white">Padrão</span>}
      </span>
      <span className="w-full truncate text-center">{nome}</span>
    </button>
  );
}

/** Botão do cabeçalho da conversa que abre a escolha do plano de fundo. */
export function EscolherFundo({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const q = useFundos();
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!aberto) return;
    setAviso(null);
    const fora = (e: PointerEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const mudarNaTela = (mudar: (base: MeusFundos) => MeusFundos) => {
    const antes = qc.getQueryData<MeusFundos>(CHAVE);
    if (antes) qc.setQueryData<MeusFundos>(CHAVE, mudar(antes));
    return { antes };
  };
  const salvar = useMutation({
    mutationFn: (fundo: string | null) => salvarFundo({ data: { chatId, fundo } }),
    // Muda na hora; o servidor confirma (e, se falhar, volta ao que estava).
    onMutate: async (fundo) => {
      await qc.cancelQueries({ queryKey: CHAVE });
      return mudarNaTela((base) => {
        const conversas = { ...base.conversas };
        if (fundo) conversas[chatId] = fundo;
        else delete conversas[chatId];
        return { ...base, conversas };
      });
    },
    onError: (_e, _v, ctx) => {
      qc.setQueryData(CHAVE, ctx?.antes);
      setAviso({ tipo: "erro", texto: "Não foi possível salvar o fundo." });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE }),
  });
  const aplicar = useMutation({
    mutationFn: () => aplicarFundoEmTodos({ data: { chatId } }),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: CHAVE });
      return mudarNaTela((base) => {
        const deste = base.conversas[chatId];
        const geral = deste === undefined ? base.geral : deste === base.padrao ? null : deste;
        return { ...base, geral, conversas: {} };
      });
    },
    onSuccess: () => setAviso({ tipo: "ok", texto: "Aplicado em todos os chats." }),
    onError: (_e, _v, ctx) => {
      qc.setQueryData(CHAVE, ctx?.antes);
      setAviso({ tipo: "erro", texto: "Não foi possível aplicar em todos os chats." });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE }),
  });

  const enviarImagem = async (escolhido: File | undefined) => {
    if (!escolhido) return;
    setAviso(null);
    setEnviando(true);
    try {
      const imagem = await prepararImagemDeFundo(escolhido);
      const r = await fetch(`/api/whatsapp/fundo?conversa=${encodeURIComponent(chatId)}`, { method: "POST", body: imagem, headers: { "Content-Type": imagem.type } });
      const corpo = (await r.json().catch(() => ({}))) as { fundo?: string; erro?: string };
      if (!r.ok || !corpo.fundo) throw new Error(corpo.erro ?? "Não foi possível usar esta imagem.");
      const fundo = corpo.fundo;
      mudarNaTela((base) => ({ ...base, conversas: { ...base.conversas, [chatId]: fundo } }));
      void qc.invalidateQueries({ queryKey: CHAVE });
    } catch (error) {
      setAviso({ tipo: "erro", texto: error instanceof Error ? error.message : "Não foi possível usar esta imagem." });
    } finally {
      setEnviando(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  };

  const dados = q.data;
  const padrao = dados?.padrao ?? "padrao|pontos";
  const proprio = dados?.conversas[chatId] ?? null;
  const atual = proprio ?? dados?.geral ?? padrao;
  const lido = lerFundo(atual);
  const lidoPadrao = lerFundo(padrao);
  const desenhoPadrao: Desenho = lidoPadrao?.tipo === "desenho" ? lidoPadrao.desenho : "pontos";
  const cor = lido?.tipo === "desenho" ? lido.cor : null;
  const desenho = lido?.tipo === "desenho" ? lido.desenho : null;
  const imagem = lido?.tipo === "imagem" ? atual : null;
  const outras = Object.keys(dados?.conversas ?? {}).filter((id) => id !== chatId).length;
  const escolher = (novaCor: string, novoDesenho: Desenho) => salvar.mutate(`${novaCor}|${novoDesenho}`);
  const aplicarEmTodos = async () => {
    if (outras > 0) {
      const ok = await confirmar("Aplicar este fundo em todos os chats?", {
        detalhe: outras === 1 ? "1 conversa tem fundo próprio e passa a usar este." : `${outras} conversas têm fundo próprio e passam a usar este.`,
        confirmar: "Aplicar",
      });
      if (!ok) return;
    }
    aplicar.mutate();
  };
  const setores = dados?.setores ?? [];
  const desenhoDaAmostra = (d: Desenho) => `${cor ?? "padrao"}|${d}`;

  return (
    <div ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-label="Plano de fundo"
        title="Plano de fundo"
        className="flex size-9 items-center justify-center rounded-md border border-linha hover:bg-superficie-2"
      >
        <Palette size={18} aria-hidden />
      </button>
      {aberto && (
        <div role="dialog" aria-label="Plano de fundo" className="absolute right-0 top-11 z-30 max-h-[min(80vh,680px)] w-80 overflow-y-auto rounded-lg border border-linha bg-superficie p-3 shadow-xl">
          <p className="mb-2 text-sm font-semibold">Fundo desta conversa</p>
          <p className="rotulo mb-1.5 text-muted">Cor</p>
          <div className="grid grid-cols-5 gap-2">
            {CORES_DE_FUNDO.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => escolher(c, desenho ?? desenhoPadrao)}
                aria-label={NOME_DA_COR[c]}
                aria-pressed={cor === c}
                title={NOME_DA_COR[c]}
                className={`flex size-10 items-center justify-center rounded-full border ${cor === c ? "border-floresta ring-2 ring-floresta" : "border-linha"}`}
                style={{ background: corCss(c) ?? "var(--fundo)" }}
              >
                {cor === c && <Check size={16} aria-hidden className="text-ink" />}
              </button>
            ))}
            <label
              title="Outra cor"
              className={`relative flex size-10 cursor-pointer items-center justify-center overflow-hidden rounded-full border ${cor?.startsWith("#") ? "border-floresta ring-2 ring-floresta" : "border-linha"}`}
              style={{ background: cor?.startsWith("#") ? cor : "conic-gradient(#f87171, #fbbf24, #34d399, #60a5fa, #a78bfa, #f87171)" }}
            >
              <span className="sr-only">Outra cor</span>
              <input
                type="color"
                value={cor?.startsWith("#") ? cor : "#dcefe3"}
                onChange={(e) => escolher(e.target.value.toLowerCase(), desenho ?? desenhoPadrao)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
          {setores.length > 0 && (
            <>
              <p className="rotulo mb-1.5 mt-3 text-muted">Do seu setor</p>
              <div className="grid grid-cols-2 gap-2">
                {setores.map((d) => (
                  <Amostra key={d} fundo={desenhoDaAmostra(d)} nome={NOME_DO_DESENHO[d]} escolhida={desenho === d} padrao={d === desenhoPadrao} aoEscolher={() => escolher(cor ?? "padrao", d)} />
                ))}
              </div>
            </>
          )}
          <p className="rotulo mb-1.5 mt-3 text-muted">Desenhos</p>
          <div className="grid grid-cols-3 gap-2">
            {DESENHOS_LIVRES.map((d) => (
              <Amostra key={d} fundo={desenhoDaAmostra(d)} nome={NOME_DO_DESENHO[d]} escolhida={desenho === d} padrao={d === desenhoPadrao} aoEscolher={() => escolher(cor ?? "padrao", d)} />
            ))}
          </div>
          <p className="rotulo mb-1.5 mt-3 text-muted">Imagem</p>
          <div className="flex items-center gap-2">
            {imagem && <span className={`h-12 w-16 shrink-0 rounded border border-floresta ring-1 ring-floresta ${CLASSE_DO_FUNDO}`} style={estiloDoFundo(imagem)} aria-label="Imagem atual" role="img" />}
            <button
              type="button"
              onClick={() => arquivo.current?.click()}
              disabled={enviando}
              className="inline-flex items-center gap-1.5 rounded-md border border-linha px-2.5 py-1.5 text-sm hover:bg-superficie-2 disabled:opacity-50"
            >
              <ImagePlus size={16} aria-hidden /> {enviando ? "Enviando…" : imagem ? "Trocar imagem" : "Enviar imagem"}
            </button>
            <input ref={arquivo} type="file" accept="image/*" className="hidden" onChange={(e) => void enviarImagem(e.target.files?.[0])} />
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-linha pt-3 text-sm">
            {proprio && (
              <button type="button" onClick={() => salvar.mutate(null)} className="rounded-md px-2 py-1 text-floresta-texto hover:bg-superficie-2">
                Usar o fundo de todos os chats
              </button>
            )}
            <button
              type="button"
              onClick={() => void aplicarEmTodos()}
              disabled={(!proprio && outras === 0) || aplicar.isPending}
              title={!proprio && outras === 0 ? "Este fundo já vale em todos os chats." : undefined}
              className="rounded-md bg-floresta px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              Aplicar em todos os chats
            </button>
          </div>
          {aviso && (
            <p role={aviso.tipo === "erro" ? "alert" : "status"} className={`mt-2 text-xs ${aviso.tipo === "erro" ? "text-vermelho" : "text-floresta-texto"}`}>
              {aviso.texto}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
