import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Pencil, Plus, Store, Tag, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { corDaEtiqueta, CORES_ETIQUETA } from "../../lib/comercial.ts";
import { apagarRespostaRapida, catalogoDoWhatsApp, contaComercial, criarEtiqueta, etiquetarConversa, salvarRespostaRapida, type ContaComercialNaTela } from "../../lib/comercial-fns.ts";
import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * WhatsApp Business como no WhatsApp Web (30/11/2026): etiquetas nas conversas (marca na lista,
 * filtro, etiquetar e criar), respostas rápidas (gestão aqui; o "/" fica na caixa de escrever) e o
 * catálogo (só ver). Só aparece para conta comercial com a ponte ligada.
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);
const campo = "w-full rounded-md border border-linha bg-superficie-2 px-3 py-2 outline-none focus:border-floresta";
const CHAVE = ["whatsapp", "comercial"];

export function useContaComercial(ativo = true) {
  return useQuery({ queryKey: CHAVE, queryFn: () => contaComercial(), enabled: ativo, staleTime: 2 * 60_000, retry: false });
}

/** As etiquetas da conversa, na linha da lista (como o ícone colorido do WhatsApp Business). */
export function EtiquetasNaLinha({ chatId }: { chatId: string }) {
  const q = useContaComercial();
  const ids = q.data?.porConversa[chatId];
  if (!ids?.length) return null;
  const etiquetas = ids.flatMap((id) => q.data!.etiquetas.filter((e) => e.id === id));
  return (
    <span className="flex shrink-0 items-center" title={etiquetas.map((e) => e.nome).join(", ")} aria-label={`Etiquetas: ${etiquetas.map((e) => e.nome).join(", ")}`}>
      {etiquetas.slice(0, 3).map((e) => (
        <Tag key={e.id} size={12} aria-hidden className="-ml-0.5 first:ml-0" style={{ color: corDaEtiqueta(e.cor), fill: corDaEtiqueta(e.cor) }} />
      ))}
    </span>
  );
}

/** Pôr e tirar etiquetas da conversa; criar uma nova (nome e cor). */
export function DialogoEtiquetas({ conversa, fechar }: { conversa: ConversaResumo; fechar: () => void }) {
  const qc = useQueryClient();
  const q = useContaComercial();
  const [nova, setNova] = useState<{ nome: string; cor: number } | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  const atualizar = () => void qc.invalidateQueries({ queryKey: CHAVE });
  const marcar = useMutation({
    mutationFn: (v: { etiqueta: string; marcar: boolean }) => etiquetarConversa({ data: { chatId: conversa.id, ...v } }),
    onMutate: (v) =>
      qc.setQueryData<ContaComercialNaTela>(CHAVE, (d) => {
        if (!d) return d;
        const atuais = d.porConversa[conversa.id] ?? [];
        return { ...d, porConversa: { ...d.porConversa, [conversa.id]: v.marcar ? [...new Set([...atuais, v.etiqueta])] : atuais.filter((x) => x !== v.etiqueta) } };
      }),
    onSettled: atualizar,
  });
  const criar = useMutation({
    mutationFn: (v: { nome: string; cor: number }) => criarEtiqueta({ data: v }),
    onSuccess: (r) => {
      setNova(null);
      marcar.mutate({ etiqueta: r.id, marcar: true });
    },
  });
  const minhas = q.data?.porConversa[conversa.id] ?? [];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-etiquetas" onClick={(e) => e.stopPropagation()} className="max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 id="titulo-etiquetas" className="flex-1 text-lg font-semibold">
            Etiquetar conversa
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        {q.isPending ? (
          <Carregando />
        ) : !q.data?.disponivel ? (
          <p className="text-sm text-muted">As etiquetas são do WhatsApp Business: conecte uma conta comercial para usar.</p>
        ) : (
          <div className="space-y-3 text-sm">
            {!q.data.real && <p className="rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).</p>}
            <ul className="space-y-1">
              {q.data.etiquetas.map((e) => (
                <li key={e.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
                    <input
                      type="checkbox"
                      checked={minhas.includes(e.id)}
                      disabled={!q.data!.real || marcar.isPending}
                      onChange={(ev) => marcar.mutate({ etiqueta: e.id, marcar: ev.target.checked })}
                      className="accent-floresta"
                    />
                    <Tag size={16} aria-hidden style={{ color: corDaEtiqueta(e.cor), fill: corDaEtiqueta(e.cor) }} />
                    <span className="flex-1">{e.nome}</span>
                  </label>
                </li>
              ))}
              {!q.data.etiquetas.length && <li className="text-muted">Nenhuma etiqueta ainda.</li>}
            </ul>
            {(marcar.isError || criar.isError) && <p className="text-vermelho">{erroDe(marcar.error ?? criar.error, "Não foi possível agora.")}</p>}
            {nova ? (
              <form
                className="space-y-2 rounded-md border border-linha p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  criar.mutate(nova);
                }}
              >
                <input autoFocus value={nova.nome} maxLength={60} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="Nome da etiqueta" aria-label="Nome da etiqueta" className={campo} />
                <div role="radiogroup" aria-label="Cor" className="flex flex-wrap gap-1.5">
                  {CORES_ETIQUETA.map((cor, i) => (
                    <button
                      key={cor}
                      type="button"
                      role="radio"
                      aria-checked={nova.cor === i}
                      aria-label={`Cor ${i + 1}`}
                      onClick={() => setNova({ ...nova, cor: i })}
                      className={`size-6 rounded-full ${nova.cor === i ? "ring-2 ring-ink ring-offset-2 ring-offset-superficie" : ""}`}
                      style={{ background: cor }}
                    />
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setNova(null)} className="rounded-md px-3 py-1.5 font-medium hover:bg-superficie-2">
                    Cancelar
                  </button>
                  <button type="submit" disabled={!nova.nome.trim() || criar.isPending} className="rounded-md bg-floresta px-3 py-1.5 font-medium text-white disabled:opacity-60">
                    Criar e pôr
                  </button>
                </div>
              </form>
            ) : (
              q.data.real && (
                <button type="button" onClick={() => setNova({ nome: "", cor: 0 })} className="flex items-center gap-1.5 font-medium text-floresta-texto hover:underline">
                  <Plus size={16} aria-hidden /> Nova etiqueta
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** As etiquetas da conversa nos dados (com "Etiquetar"). */
export function EtiquetasNosDados({ conversa }: { conversa: ConversaResumo }) {
  const q = useContaComercial(conversa.podeResponder);
  const [aberto, setAberto] = useState(false);
  if (!conversa.podeResponder || !q.data?.disponivel) return null;
  const etiquetas = (q.data.porConversa[conversa.id] ?? []).flatMap((id) => q.data!.etiquetas.filter((e) => e.id === id));
  return (
    <section className="bg-superficie text-sm">
      <button type="button" onClick={() => setAberto(true)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-superficie-2">
        <Tag size={18} aria-hidden />
        <span className="flex-1">
          Etiquetas
          <span className="mt-1 flex flex-wrap gap-1">
            {etiquetas.length ? (
              etiquetas.map((e) => (
                <span key={e.id} className="rounded-full px-2 py-0.5 text-xs font-medium text-black/80" style={{ background: corDaEtiqueta(e.cor) }}>
                  {e.nome}
                </span>
              ))
            ) : (
              <span className="text-xs text-muted">Nenhuma</span>
            )}
          </span>
        </span>
      </button>
      {aberto && <DialogoEtiquetas conversa={conversa} fechar={() => setAberto(false)} />}
    </section>
  );
}

/** Catálogo de uma conta comercial (do contato da conversa ou o meu), só para ver. */
export function Catalogo({ chatId, voltar, titulo = "Catálogo" }: { chatId?: string; voltar?: () => void; titulo?: string }) {
  const q = useQuery({ queryKey: ["whatsapp", "catalogo", chatId ?? "meu"], queryFn: () => catalogoDoWhatsApp({ data: chatId ? { chatId } : {} }), staleTime: 10 * 60_000, retry: false });
  return (
    <div className={voltar ? "flex h-full min-h-0 flex-col bg-fundo" : ""}>
      {voltar && (
        <header className="flex items-center gap-3 border-b border-linha bg-superficie px-4 py-3">
          <button type="button" onClick={voltar} aria-label="Voltar" className="rounded-md p-1.5 hover:bg-superficie-2">
            <ArrowLeft size={20} />
          </button>
          <h2 className="font-semibold">{titulo}</h2>
        </header>
      )}
      <div className={voltar ? "min-h-0 flex-1 overflow-y-auto bg-superficie p-3" : ""}>
        {q.isPending ? (
          <Carregando />
        ) : q.isError ? (
          <p className="text-sm text-vermelho">{erroDe(q.error, "Não foi possível ver o catálogo.")}</p>
        ) : !q.data.produtos.length ? (
          <p className="py-6 text-center text-sm text-muted">{q.data.comercial ? "Nenhum produto no catálogo." : "Esta conta não é comercial (sem catálogo)."}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-2">
            {q.data.produtos.map((p) => (
              <li key={p.id} className="overflow-hidden rounded-md border border-linha">
                {p.imagem ? <img src={p.imagem} alt="" loading="lazy" className="aspect-square w-full object-cover" /> : <div className="flex aspect-square items-center justify-center bg-superficie-2 text-muted"><Store size={28} aria-hidden /></div>}
                <div className="space-y-0.5 p-2 text-sm">
                  <p className="line-clamp-2 font-medium">{p.nome}</p>
                  {p.preco && <p className="font-semibold text-floresta-texto">{p.preco}</p>}
                  {p.descricao && <p className="line-clamp-3 text-xs text-muted">{p.descricao}</p>}
                  {p.link && (
                    <a href={p.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-floresta-texto hover:underline">
                      Abrir <ExternalLink size={11} aria-hidden />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Respostas rápidas (Meu WhatsApp): criar, editar e apagar; na conversa, "/" na caixa de escrever. */
export function RespostasRapidas() {
  const qc = useQueryClient();
  const q = useContaComercial();
  const [editando, setEditando] = useState<{ id: string | null; atalho: string; mensagem: string } | null>(null);
  const atualizar = () => void qc.invalidateQueries({ queryKey: CHAVE });
  const salvar = useMutation({ mutationFn: (v: { id: string | null; atalho: string; mensagem: string }) => salvarRespostaRapida({ data: v }), onSuccess: () => (setEditando(null), atualizar()) });
  const apagar = useMutation({ mutationFn: (id: string) => apagarRespostaRapida({ data: { id } }), onSuccess: atualizar });
  if (!q.data?.disponivel) return null;
  const real = q.data.real;
  return (
    <section id="respostas-rapidas" aria-labelledby="titulo-respostas" className="space-y-3 rounded-lg border border-linha bg-superficie p-4">
      <h2 id="titulo-respostas" className="flex items-center gap-2 font-semibold">
        <Store size={18} aria-hidden /> Respostas rápidas
      </h2>
      <p className="text-xs text-muted">Na conversa, escreva "/" e o atalho para usar. Valem também no celular (WhatsApp Business).</p>
      <ul className="divide-y divide-linha rounded-md border border-linha text-sm">
        {q.data.respostas.map((r) => (
          <li key={r.id} className="flex items-start gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <b className="font-mono text-xs text-floresta-texto">/{r.atalho}</b>
              <span className="block whitespace-pre-wrap">{r.mensagem}</span>
            </span>
            {real && (
              <>
                <button type="button" onClick={() => setEditando({ ...r })} aria-label={`Editar /${r.atalho}`} className="rounded p-1 text-muted hover:text-ink">
                  <Pencil size={15} />
                </button>
                <button type="button" onClick={async () => (await confirmar(`Apagar a resposta /${r.atalho}?`, { confirmar: "Apagar", perigo: true })) && apagar.mutate(r.id)} aria-label={`Apagar /${r.atalho}`} className="rounded p-1 text-muted hover:text-vermelho">
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </li>
        ))}
        {!q.data.respostas.length && <li className="px-3 py-3 text-muted">Nenhuma resposta rápida ainda.</li>}
      </ul>
      {editando ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate(editando);
          }}
        >
          <input autoFocus value={editando.atalho} maxLength={26} onChange={(e) => setEditando({ ...editando, atalho: e.target.value })} placeholder="Atalho (ex.: endereco)" aria-label="Atalho" className={campo} />
          <textarea value={editando.mensagem} maxLength={4096} rows={3} onChange={(e) => setEditando({ ...editando, mensagem: e.target.value })} placeholder="Mensagem" aria-label="Mensagem da resposta" className={campo} />
          <div className="flex justify-end gap-2 text-sm">
            <button type="button" onClick={() => setEditando(null)} className="rounded-md px-3 py-1.5 font-medium hover:bg-superficie-2">
              Cancelar
            </button>
            <button type="submit" disabled={!editando.atalho.trim() || !editando.mensagem.trim() || salvar.isPending} className="rounded-md bg-floresta px-3 py-1.5 font-medium text-white disabled:opacity-60">
              Salvar
            </button>
          </div>
        </form>
      ) : (
        real && (
          <button type="button" onClick={() => setEditando({ id: null, atalho: "", mensagem: "" })} className="flex items-center gap-1.5 text-sm font-medium text-floresta-texto hover:underline">
            <Plus size={16} aria-hidden /> Nova resposta rápida
          </button>
        )
      )}
      {!real && <p className="rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).</p>}
      {(salvar.isError || apagar.isError) && <p className="text-sm text-vermelho">{erroDe(salvar.error ?? apagar.error, "Não foi possível salvar.")}</p>}
    </section>
  );
}
