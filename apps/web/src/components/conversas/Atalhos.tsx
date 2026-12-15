import { Keyboard, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { ATALHOS, ATALHOS_DE_FORMATACAO } from "../../lib/atalhos.ts";

/** A lista dos atalhos do teclado (Ctrl+/), como em Configurações → Atalhos do WhatsApp Web. */
export function DialogoAtalhos({ fechar }: { fechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const tecla = (t: string) => (mac ? t.replace("Ctrl", "⌃").replace("Alt", "⌥").replace("Shift", "⇧") : t);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-atalhos"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg bg-superficie p-5 shadow-xl outline-none"
      >
        <div className="mb-3 flex items-center gap-2">
          <Keyboard size={20} aria-hidden className="text-floresta-texto" />
          <h2 id="titulo-atalhos" className="flex-1 text-lg font-semibold">
            Atalhos do teclado
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
          {[...ATALHOS, ...ATALHOS_DE_FORMATACAO.map((a) => ({ ...a, teclas: mac ? a.teclas.replace("Ctrl", "⌘") : a.teclas }))].map((a) => (
            <div key={a.rotulo} className="contents">
              <dt>{a.rotulo}</dt>
              <dd className="flex justify-end gap-1">
                {tecla(a.teclas)
                  .split(" ")
                  .map((k, i) => (
                    <kbd key={`${k}-${i}`} className="rounded border border-linha bg-superficie-2 px-1.5 py-0.5 font-sans text-xs font-medium">
                      {k}
                    </kbd>
                  ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
