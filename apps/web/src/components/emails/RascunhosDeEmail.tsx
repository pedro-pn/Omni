import { ChevronDown, ChevronRight, FilePen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { aoMudarRascunhos, apagarRascunho, listarRascunhos, tituloDoRascunho, type Rascunho, type RascunhoGuardado } from "../../lib/rascunhos-email.ts";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Os e-mails que a pessoa começou e não enviou (guardados neste aparelho), no alto da lista: tocar
 * continua de onde parou. `missionId`: só os da missão. Sem rascunho, nada aparece.
 */
export function RascunhosDeEmail({ onAbrir, aberto, missionId }: { onAbrir: (r: Rascunho) => void; aberto: string | null; missionId?: string }) {
  const [lista, setLista] = useState<RascunhoGuardado[]>([]);
  const [expandida, setExpandida] = useState(true);
  useEffect(() => {
    let vivo = true;
    const ler = () => void listarRascunhos().then((l) => vivo && setLista(l), () => undefined);
    ler();
    const parar = aoMudarRascunhos(ler);
    return () => {
      vivo = false;
      parar();
    };
  }, []);
  // O que está aberto ao lado já está à vista.
  const mostrar = lista.filter((r) => r.id !== aberto && (!missionId || r.missionId === missionId));
  if (!mostrar.length) return null;
  const descartar = async (r: RascunhoGuardado) => {
    if (await confirmar("Descartar este rascunho?", { detalhe: "A mensagem e os anexos dele são apagados.", confirmar: "Descartar", perigo: true })) await apagarRascunho(r.id).catch(() => undefined);
  };
  return (
    <section aria-label="Rascunhos de e-mail" className="shrink-0 border-b border-linha bg-superficie">
      <button type="button" onClick={() => setExpandida(!expandida)} aria-expanded={expandida} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-medium text-floresta-texto hover:bg-superficie-2">
        <FilePen size={15} aria-hidden />
        <span className="flex-1">{mostrar.length === 1 ? "1 rascunho de e-mail" : `${mostrar.length} rascunhos de e-mail`}</span>
        {expandida ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
      </button>
      {expandida && (
        <ul className="max-h-44 overflow-y-auto">
          {mostrar.map((r) => (
            <li key={r.id} className="flex items-center border-t border-linha hover:bg-superficie-2">
              <button
                type="button"
                onClick={() => {
                  const { html: _h, vazia: _v, previa: _p, anexos: _a, incluirAssinatura: _i, em: _e, ...resto } = r;
                  onAbrir({ ...resto, texto: "" });
                }}
                className="min-w-0 flex-1 px-4 py-2 text-left text-sm"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{r.para.trim() || "(sem destinatário)"}</span>
                  <span className="shrink-0 text-xs text-muted">{new Date(r.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</span>
                </span>
                <span className="block truncate text-xs text-muted">
                  {r.assunto.trim() || tituloDoRascunho({ ...r, texto: "" })}
                  {r.previa ? ` · ${r.previa}` : ""}
                </span>
              </button>
              <button type="button" onClick={() => void descartar(r)} aria-label={`Descartar o rascunho ${r.assunto || "sem assunto"}`} title="Descartar" className="mr-2 flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:text-vermelho">
                <Trash2 size={15} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
