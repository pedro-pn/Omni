import { X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { Avatar } from "./Avatar.tsx";

/**
 * Escolher conversas para mandar algo (encaminhar, compartilhar contato), como no WhatsApp Web:
 * busca, foto de cada conversa e até `maximo` escolhidas.
 */
export function EscolherConversas({
  titulo,
  conversas,
  excluir = [],
  maximo = 5,
  botao,
  ocupado,
  erro,
  onEnviar,
  fechar,
  topo,
}: {
  titulo: string;
  conversas: ConversaResumo[];
  excluir?: string[];
  maximo?: number;
  botao: { rotulo: string; ocupado: string; icone: LucideIcon };
  ocupado: boolean;
  erro: string | null;
  onEnviar: (chatIds: string[]) => void;
  fechar: () => void;
  /** O que vai ser mandado (ex.: o cartão do contato). */
  topo?: ReactNode;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [busca, setBusca] = useState("");
  const [escolhidas, setEscolhidas] = useState<string[]>([]);
  useEffect(() => dialogo.current?.showModal(), []);
  const termo = busca.trim().toLowerCase();
  const digitos = termo.replace(/\D/g, "");
  const lista = conversas
    .filter((c) => c.podeResponder && !excluir.includes(c.id) && (!termo || c.nome.toLowerCase().includes(termo) || (digitos.length >= 3 && (c.telefone ?? "").includes(digitos))))
    .slice(0, Math.max(60, maximo));
  const Icone = botao.icone;
  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => (e.preventDefault(), fechar())}
      aria-label={titulo}
      className="m-auto max-h-[85dvh] w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-linha bg-superficie p-0 text-ink backdrop:bg-black/50"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center gap-2 border-b border-linha px-4 py-3">
          <h2 className="flex-1 font-semibold">{titulo}</h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 hover:bg-superficie-2">
            <X size={18} aria-hidden />
          </button>
        </header>
        {topo}
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar conversa…"
          aria-label="Buscar conversa"
          className="mx-4 mt-3 rounded-md border border-linha bg-superficie-2 px-3 py-2"
        />
        <ul className="min-h-0 flex-1 overflow-y-auto py-2">
          {lista.map((c) => {
            const marcada = escolhidas.includes(c.id);
            return (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-superficie-2">
                  <input
                    type="checkbox"
                    checked={marcada}
                    disabled={!marcada && escolhidas.length >= maximo}
                    onChange={() => setEscolhidas(marcada ? escolhidas.filter((x) => x !== c.id) : [...escolhidas, c.id])}
                    className="size-4 accent-floresta"
                  />
                  <Avatar src={c.foto} nome={c.nome} grupo={c.grupo} tamanho="size-9" />
                  <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                </label>
              </li>
            );
          })}
          {!lista.length && <li className="px-4 py-3 text-sm text-muted">Nenhuma conversa encontrada.</li>}
        </ul>
        {erro && (
          <p role="alert" className="px-4 text-sm text-vermelho">
            {erro}
          </p>
        )}
        <footer className="flex items-center justify-between gap-2 border-t border-linha px-4 py-3">
          <span className="text-xs text-muted">Até {maximo} conversas.</span>
          <button
            type="button"
            disabled={!escolhidas.length || ocupado}
            onClick={() => onEnviar(escolhidas)}
            className="flex items-center gap-1.5 rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-60"
          >
            <Icone size={16} aria-hidden /> {ocupado ? botao.ocupado : botao.rotulo}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
