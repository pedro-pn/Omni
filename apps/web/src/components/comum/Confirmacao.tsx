import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Confirmações e avisos com o visual do Omni (01/12/2026), no lugar do confirm()/alert() do
 * navegador: `await confirmar("Apagar…?", { confirmar: "Apagar", perigo: true })` devolve true/false;
 * `avisar("…")` mostra a mensagem com OK. Um por vez (os seguintes esperam). <Confirmacoes /> fica
 * na raiz do app.
 */
type Opcoes = {
  /** O texto do botão da ação (padrão: "Confirmar"). */
  confirmar?: string;
  /** Ação que apaga, tira ou bloqueia: o botão fica vermelho. */
  perigo?: boolean;
  /** Mais explicação, abaixo da pergunta. */
  detalhe?: string;
};
type Pedido = Opcoes & { pergunta: string; soAviso: boolean; resolver: (ok: boolean) => void };

const fila: Pedido[] = [];
const ouvintes = new Set<() => void>();
const avisarOuvintes = () => ouvintes.forEach((f) => f());

export function confirmar(pergunta: string, opcoes: Opcoes = {}): Promise<boolean> {
  return new Promise((resolver) => {
    fila.push({ ...opcoes, pergunta, soAviso: false, resolver });
    avisarOuvintes();
  });
}

export function avisar(mensagem: string): Promise<void> {
  return new Promise((resolver) => {
    fila.push({ pergunta: mensagem, soAviso: true, resolver: () => resolver() });
    avisarOuvintes();
  });
}

const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
};
const primeiro = () => fila[0] ?? null;

export function Confirmacoes() {
  const pedido = useSyncExternalStore(assinar, primeiro, () => null);
  if (!pedido) return null;
  return <DialogoDeConfirmacao key={fila.length + pedido.pergunta} pedido={pedido} />;
}

function DialogoDeConfirmacao({ pedido }: { pedido: Pedido }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [fechando, setFechando] = useState(false);
  useEffect(() => {
    if (!dialogo.current?.open) dialogo.current?.showModal();
  }, []);
  const responder = (ok: boolean) => {
    if (fechando) return;
    setFechando(true);
    fila.shift();
    pedido.resolver(ok);
    avisarOuvintes();
  };
  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => {
        e.preventDefault();
        responder(false);
      }}
      aria-labelledby="confirmacao-pergunta"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border border-linha bg-superficie p-0 text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="flex gap-3 p-5">
        {pedido.perigo && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-vermelho/10 text-vermelho">
            <TriangleAlert size={18} aria-hidden />
          </span>
        )}
        <div className="min-w-0 space-y-1.5">
          <p id="confirmacao-pergunta" className="whitespace-pre-line font-semibold leading-snug">
            {pedido.pergunta}
          </p>
          {pedido.detalhe && <p className="whitespace-pre-line text-sm text-muted">{pedido.detalhe}</p>}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-linha bg-superficie-2 px-5 py-3">
        {!pedido.soAviso && (
          <button type="button" onClick={() => responder(false)} className="rounded-md px-3 py-1.5 text-sm font-medium hover:bg-superficie">
            Cancelar
          </button>
        )}
        <button
          type="button"
          autoFocus
          onClick={() => responder(true)}
          className={`rounded-md px-3 py-1.5 text-sm font-medium text-white ${pedido.perigo ? "bg-[#c81519] hover:opacity-90" : "bg-floresta hover:bg-floresta-escura"}`}
        >
          {pedido.soAviso ? "OK" : (pedido.confirmar ?? "Confirmar")}
        </button>
      </div>
    </dialog>
  );
}
