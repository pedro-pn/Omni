import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, Bell, BellOff, Timer, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { guardarRascunho } from "../../lib/rascunhos.ts";
import { apagarConversa, bloquearContato, mudarTemporarias, silenciarConversa } from "../../lib/whatsapp-acoes-fns.ts";
import { apagarConversaDoAparelho, pessoaDoAparelho } from "../../lib/whatsapp-aparelho.ts";
import { avisar, confirmar } from "../comum/Confirmacao.tsx";

/**
 * Controle da conversa como no WhatsApp Web (30/11/2026): silenciar (8 horas, 1 semana, sempre),
 * mensagens temporárias (24 horas, 7 dias, 90 dias) e bloquear. Silenciar cala a notificação do
 * Omni e, com o envio real, vale no celular; bloquear e temporárias vão ao WhatsApp de verdade.
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

/** Silenciada agora (no Omni ou no celular). */
export function silenciadaAgora(c: Pick<ConversaResumo, "silenciadaAte">): boolean {
  if (!c.silenciadaAte) return false;
  return c.silenciadaAte === "sempre" || c.silenciadaAte > new Date().toISOString();
}

export const NOME_TEMPORARIAS: Record<number, string> = { 86400: "24 horas", 604800: "7 dias", 7776000: "90 dias" };

function useAtualizarConversa() {
  const qc = useQueryClient();
  return {
    mudar: (chatId: string, campos: Partial<ConversaResumo>) =>
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (l) => l?.map((c) => (c.id === chatId ? { ...c, ...campos } : c))),
    reler: () => {
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "missao"] });
    },
  };
}

/** Bloquear e desbloquear: pergunta antes de bloquear e muda a lista quando o WhatsApp aceita. */
export function useBloquearContato(conversa: ConversaResumo | null) {
  const lista = useAtualizarConversa();
  const m = useMutation({
    mutationFn: (v: { chatId: string; bloquear: boolean }) => bloquearContato({ data: v }),
    onSuccess: (_r, v) => lista.mudar(v.chatId, { bloqueada: v.bloquear }),
    onSettled: lista.reler,
  });
  const alternar = async (aoFalhar?: (mensagem: string) => void) => {
    if (!conversa) return;
    const bloquear = !conversa.bloqueada;
    if (bloquear && !(await confirmar(`Bloquear ${conversa.nome}?`, { detalhe: "Contatos bloqueados não podem ligar nem mandar mensagens para você.", confirmar: "Bloquear", perigo: true }))) return;
    m.mutate({ chatId: conversa.id, bloquear }, { onError: (e) => aoFalhar?.(erroDe(e, "Não foi possível agora.")) });
  };
  return { alternar, enviando: m.isPending, erro: m.isError ? erroDe(m.error, "Não foi possível agora.") : null };
}

/** Apagar a conversa com uma pessoa (0126): pergunta antes; sai da lista, do rascunho e do histórico deste aparelho. */
export function useApagarConversa(conversa: ConversaResumo | null) {
  const qc = useQueryClient();
  const lista = useAtualizarConversa();
  const m = useMutation({
    mutationFn: (chatId: string) => apagarConversa({ data: { chatId } }),
    onSuccess: async (r, chatId) => {
      guardarRascunho(chatId, "");
      const eu = pessoaDoAparelho();
      // Se o aparelho não deixar, a leitura dele já esconde o que é de antes (apagadaAte).
      if (eu) await apagarConversaDoAparelho(eu, chatId, r.ate).catch(() => undefined);
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (l) => l?.filter((c) => c.id !== chatId));
      for (const parte of ["mensagens", "detalhes", "busca"]) qc.removeQueries({ queryKey: ["whatsapp", parte, chatId] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "favoritas"] });
    },
    onError: (e) => void avisar(erroDe(e, "Não foi possível apagar a conversa.")),
    onSettled: lista.reler,
  });
  const apagar = async () => {
    if (!conversa || m.isPending) return;
    const ok = await confirmar(`Apagar a conversa com ${conversa.nome}?`, {
      detalhe: "As mensagens saem do Omni e do seu WhatsApp, em todos os seus aparelhos, e não dá para recuperar. A outra pessoa continua com as dela.",
      confirmar: "Apagar conversa",
      perigo: true,
    });
    if (ok) m.mutate(conversa.id);
  };
  return { apagar, enviando: m.isPending };
}

/** Escolher por quanto tempo silenciar (ou voltar a avisar). */
export function DialogoSilenciar({ conversa, fechar }: { conversa: ConversaResumo; fechar: () => void }) {
  const lista = useAtualizarConversa();
  const silenciada = silenciadaAgora(conversa);
  const [por, setPor] = useState<"8h" | "1s" | "sempre">("8h");
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  const mudar = useMutation({
    mutationFn: (v: "8h" | "1s" | "sempre" | null) => silenciarConversa({ data: { chatId: conversa.id, por: v } }),
    onMutate: (v) =>
      lista.mudar(conversa.id, { silenciadaAte: v === null ? null : v === "sempre" ? "sempre" : new Date(Date.now() + (v === "8h" ? 8 * 3600_000 : 7 * 86400_000)).toISOString() }),
    onSuccess: (r) => (r.noCelular ? fechar() : setAviso("Silenciada no Omni (não foi ao celular neste ambiente).")),
    onSettled: lista.reler,
  });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-silenciar" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 id="titulo-silenciar" className="flex-1 text-lg font-semibold">
            {silenciada ? "Notificações silenciadas" : "Silenciar notificações"}
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        {silenciada ? (
          <p className="mb-4 text-sm text-muted">
            {conversa.silenciadaAte === "sempre" ? "Silenciada para sempre." : `Silenciada até ${new Date(conversa.silenciadaAte!).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}.`}
          </p>
        ) : (
          <fieldset className="mb-4 space-y-2 text-sm">
            <legend className="mb-2 text-muted">Ninguém da conversa fica sabendo. Você ainda recebe as mensagens.</legend>
            {(
              [
                ["8h", "8 horas"],
                ["1s", "1 semana"],
                ["sempre", "Sempre"],
              ] as const
            ).map(([v, rotulo]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="silenciar" checked={por === v} onChange={() => setPor(v)} className="accent-floresta" /> {rotulo}
              </label>
            ))}
          </fieldset>
        )}
        {mudar.isError && <p className="mb-2 text-sm text-vermelho">{erroDe(mudar.error, "Não foi possível agora.")}</p>}
        {aviso && <p className="mb-2 text-sm text-muted">{aviso}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={fechar} className="rounded-md px-3 py-1.5 text-sm font-medium hover:bg-superficie-2">
            {aviso ? "Fechar" : "Cancelar"}
          </button>
          {!aviso && (
            <button
              type="button"
              onClick={() => mudar.mutate(silenciada ? null : por)}
              disabled={mudar.isPending}
              className="rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
            >
              {silenciada ? "Ativar notificações" : "Silenciar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Nos dados da conversa: silenciar, mensagens temporárias e (com pessoa) bloquear e apagar a conversa. */
export function ControleNosDados({ conversa }: { conversa: ConversaResumo }) {
  const lista = useAtualizarConversa();
  const [silenciar, setSilenciar] = useState(false);
  const [escolher, setEscolher] = useState(false);
  const silenciada = silenciadaAgora(conversa);
  const temporarias = useMutation({
    mutationFn: (s: 0 | 86400 | 604800 | 7776000) => mudarTemporarias({ data: { chatId: conversa.id, segundos: s } }),
    onSuccess: (_r, s) => {
      lista.mudar(conversa.id, { temporarias: s || null });
      setEscolher(false);
    },
    onSettled: lista.reler,
  });
  const bloquear = useBloquearContato(conversa);
  const apagar = useApagarConversa(conversa);
  if (!conversa.podeResponder) return null;
  const linha = "flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-superficie-2 disabled:opacity-60";
  return (
    <section className="bg-superficie text-sm">
      <button type="button" onClick={() => setSilenciar(true)} className={linha}>
        {silenciada ? <BellOff size={18} aria-hidden /> : <Bell size={18} aria-hidden />}
        <span className="flex-1">
          {silenciada ? "Notificações silenciadas" : "Silenciar notificações"}
          {silenciada && <span className="block text-xs text-muted">{conversa.silenciadaAte === "sempre" ? "Sempre" : "Toque para ver até quando ou ativar"}</span>}
        </span>
      </button>
      <button type="button" onClick={() => setEscolher((x) => !x)} aria-expanded={escolher} className={linha}>
        <Timer size={18} aria-hidden />
        <span className="flex-1">
          Mensagens temporárias
          <span className="block text-xs text-muted">{conversa.temporarias ? NOME_TEMPORARIAS[conversa.temporarias] : "Desativadas"}</span>
        </span>
      </button>
      {escolher && (
        <fieldset className="space-y-2 px-11 pb-3">
          <legend className="mb-2 text-xs text-muted">As mensagens novas somem depois do tempo escolhido, para todos da conversa.</legend>
          {(
            [
              [86400, "24 horas"],
              [604800, "7 dias"],
              [7776000, "90 dias"],
              [0, "Desativadas"],
            ] as const
          ).map(([s, rotulo]) => (
            <label key={s} className="flex items-center gap-2">
              <input
                type="radio"
                name="temporarias"
                checked={(conversa.temporarias ?? 0) === s}
                disabled={temporarias.isPending}
                onChange={() => temporarias.mutate(s)}
                className="accent-floresta"
              />{" "}
              {rotulo}
            </label>
          ))}
          {temporarias.isError && <p className="text-xs text-vermelho">{erroDe(temporarias.error, "Não foi possível mudar.")}</p>}
        </fieldset>
      )}
      {!conversa.grupo && (
        <button
          type="button"
          disabled={bloquear.enviando}
          onClick={() => void bloquear.alternar()}
          className={`${linha} ${conversa.bloqueada ? "" : "text-vermelho"}`}
        >
          <Ban size={18} aria-hidden /> {conversa.bloqueada ? `Desbloquear ${conversa.nome}` : `Bloquear ${conversa.nome}`}
        </button>
      )}
      {bloquear.erro && <p className="px-4 pb-2 text-xs text-vermelho">{bloquear.erro}</p>}
      {!conversa.grupo && (
        <button type="button" disabled={apagar.enviando} onClick={() => void apagar.apagar()} className={`${linha} text-vermelho`}>
          <Trash2 size={18} aria-hidden /> Apagar conversa
        </button>
      )}
      {silenciar && <DialogoSilenciar conversa={conversa} fechar={() => setSilenciar(false)} />}
    </section>
  );
}

/** No lugar da caixa de escrever, com o contato bloqueado (como no WhatsApp). */
export function AvisoDeBloqueio({ conversa }: { conversa: ConversaResumo }) {
  const desbloquear = useBloquearContato(conversa);
  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-linha bg-superficie px-5 py-3 text-sm text-muted">
      <span>Você bloqueou este contato.</span>
      <button type="button" onClick={() => void desbloquear.alternar()} disabled={desbloquear.enviando} className="font-medium text-floresta-texto hover:underline disabled:opacity-60">
        Desbloquear
      </button>
      {desbloquear.erro && <span className="w-full text-center text-vermelho">{desbloquear.erro}</span>}
    </footer>
  );
}
