import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Paperclip, Trash2 } from "lucide-react";
import { useState } from "react";

import { excluirDaMinhaCaixa } from "../../lib/caixa-fns.ts";
import type { EmailDoContato } from "../../lib/unica-fns.ts";
import { avisar } from "../comum/Confirmacao.tsx";

const TZ = { timeZone: "America/Sao_Paulo" } as const;

/**
 * E-mail na linha do tempo do contato (ao lado das mensagens do WhatsApp): só o cabeçalho e a prévia.
 * Ao passar o mouse, a lixeira exclui (vai para os Itens Excluídos do Outlook, como na caixa de
 * e-mail; dá para recuperar de lá) e o cartão sai na hora.
 */
export function CartaoEmail({ e, onAbrir }: { e: EmailDoContato; onAbrir: (graphId: string) => void }) {
  const enviado = e.pasta === "sentitems";
  const qc = useQueryClient();
  const [excluido, setExcluido] = useState(false);
  const excluir = useMutation({
    mutationFn: () => excluirDaMinhaCaixa({ data: { id: e.graphId } }),
    onMutate: () => setExcluido(true),
    onError: (err) => {
      setExcluido(false);
      void avisar(err instanceof Error && err.message ? err.message : "Não foi possível excluir o e-mail.");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["unica"] });
      void qc.invalidateQueries({ queryKey: ["caixa"] });
    },
  });
  if (excluido) return null;
  return (
    <div className={`flex ${enviado ? "justify-end" : "justify-start"}`}>
      <div className="group/email relative w-full max-w-[min(32rem,85%)]">
        <button
          type="button"
          onClick={() => onAbrir(e.graphId)}
          title="Abrir o e-mail"
          className={`w-full rounded-lg border px-3 py-2 text-left shadow-sm hover:brightness-95 ${
            enviado ? "border-azul/40 bg-superficie" : "border-linha bg-superficie"
          } ${!e.lido ? "ring-2 ring-azul/60" : ""}`}
        >
          <span className="flex items-center gap-1.5 pr-7 text-xs text-muted">
            <Mail size={14} aria-hidden className="text-azul" />
            <span className="truncate">{enviado ? `E-mail enviado para ${e.para.join(", ") || "—"}` : `E-mail de ${e.de ?? "—"}`}</span>
            {e.anexos && <Paperclip size={13} aria-label="Com anexo" />}
          </span>
          <span className={`mt-0.5 block truncate ${e.lido ? "font-medium" : "font-semibold"}`}>{e.assunto || "(sem assunto)"}</span>
          {e.previa && <span className="line-clamp-2 text-sm text-muted">{e.previa}</span>}
          <span className="mt-1 block text-right text-[11px] text-muted">
            {new Date(e.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", ...TZ })}
          </span>
        </button>
        <button
          type="button"
          onClick={() => excluir.mutate()}
          disabled={excluir.isPending}
          aria-label={`Excluir o e-mail ${e.assunto || "(sem assunto)"}`}
          title="Excluir (vai para os Itens Excluídos)"
          className="absolute right-1.5 top-1.5 hidden size-7 items-center justify-center rounded-full bg-superficie text-muted shadow-sm ring-1 ring-linha hover:text-vermelho focus-visible:flex group-hover/email:flex"
        >
          <Trash2 size={14} aria-hidden />
        </button>
      </div>
    </div>
  );
}
