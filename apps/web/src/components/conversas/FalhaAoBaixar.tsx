import { AlertCircle } from "lucide-react";

import { useEstadoDoDownload } from "../../lib/baixar-midia.ts";

/**
 * Balão vermelho com o motivo de o arquivo da mensagem não ter baixado (ex.: "O arquivo não está
 * mais disponível no WhatsApp."), embaixo da mensagem ou do documento — no lugar da página de erro.
 */
export function FalhaAoBaixar({ chave, className = "" }: { chave: string; className?: string }) {
  const estado = useEstadoDoDownload(chave);
  if (!estado || estado.baixando) return null;
  return (
    <p
      role="alert"
      className={`flex max-w-full items-start gap-1.5 rounded-lg border border-vermelho/40 bg-superficie px-3 py-1.5 text-xs font-medium text-vermelho shadow-sm ${className}`}
    >
      <AlertCircle size={14} className="mt-px shrink-0" aria-hidden />
      <span>{estado.erro}</span>
    </p>
  );
}
