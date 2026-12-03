import { useEffect, useState } from "react";

/**
 * "Todas" e "Não lidas" no topo das listas de Tudo e do E-mail (03/12/2026), como os filtros da aba
 * WhatsApp. A escolha fica no aparelho, por lista, como as abas das conversas.
 */
export function useSoNaoLidas(lista: "tudo" | "emails"): [boolean, (v: boolean) => void] {
  const chave = `omni-nao-lidas-${lista}`;
  const [so, setSo] = useState(false);
  useEffect(() => {
    try {
      setSo(localStorage.getItem(chave) === "1");
    } catch {
      /* sem armazenamento: começa em Todas */
    }
  }, [chave]);
  return [
    so,
    (v) => {
      setSo(v);
      try {
        localStorage.setItem(chave, v ? "1" : "0");
      } catch {
        /* sem armazenamento: vale só nesta tela */
      }
    },
  ];
}

const classe = (ativa: boolean) => `shrink-0 rounded-full px-3 py-1 text-sm ${ativa ? "bg-floresta text-white" : "bg-superficie-2 text-muted hover:text-ink"}`;

export function FiltroNaoLidas({ so, onMudar, rotulo }: { so: boolean; onMudar: (v: boolean) => void; rotulo: string }) {
  return (
    <div role="tablist" aria-label={rotulo} className="flex items-center gap-1.5 border-b border-linha px-4 py-2">
      <button type="button" role="tab" aria-selected={!so} onClick={() => onMudar(false)} className={classe(!so)}>
        Todas
      </button>
      <button type="button" role="tab" aria-selected={so} onClick={() => onMudar(true)} className={classe(so)}>
        Não lidas
      </button>
    </div>
  );
}
