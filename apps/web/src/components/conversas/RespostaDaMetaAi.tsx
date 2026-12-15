import { ChevronRight, Sparkles } from "lucide-react";

import type { MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { useAcoes } from "./AcoesDaMensagem.tsx";

/**
 * Resposta da Meta AI numa conversa (15/12/2026), quase sempre encaminhada por alguém: o aviso de que o
 * texto é da IA, e não de quem mandou, e as fontes que ela citou, fechadas até a pessoa abrir.
 */

type MetaAi = NonNullable<NonNullable<MensagemWhatsApp["detalhe"]>["metaAi"]>;

export function AvisoDaMetaAi({ deMim }: { deMim: boolean }) {
  return (
    <p className={`mb-0.5 flex items-center gap-1 text-xs font-medium ${deMim ? "text-white/75" : "text-muted"}`}>
      <Sparkles size={12} aria-hidden /> Resposta da Meta AI
    </p>
  );
}

export function FontesDaMetaAi({ fontes, deMim }: { fontes: NonNullable<MetaAi["fontes"]>; deMim: boolean }) {
  const a = useAcoes();
  // Só endereço da web vira link (o leitor já confere; a tela não depende disso).
  const seguras = fontes.filter((f) => /^https?:\/\//i.test(f.url));
  if (!seguras.length) return null;
  const suave = deMim ? "text-white/75" : "text-muted";
  return (
    // Selecionando mensagens, o toque seleciona (não abre as fontes).
    <details className={`group/fontes mt-1.5 text-xs ${a?.selecionadas ? "pointer-events-none" : ""}`}>
      <summary className={`inline-flex cursor-pointer list-none items-center gap-1 font-medium hover:underline [&::-webkit-details-marker]:hidden ${suave}`}>
        <ChevronRight size={13} aria-hidden className="transition-transform group-open/fontes:rotate-90" />
        {seguras.length === 1 ? "1 fonte" : `${seguras.length} fontes`}
      </summary>
      <ul className="mt-1 space-y-1.5">
        {seguras.map((f) => (
          <li key={f.url}>
            <a href={f.url} target="_blank" rel="noopener noreferrer nofollow" title={f.url} className="block hover:underline">
              <span className={`block break-words ${deMim ? "text-white" : "text-azul"}`}>{f.titulo}</span>
              {f.site && f.site !== f.titulo && <span className={`block break-words ${suave}`}>{f.site}</span>}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
