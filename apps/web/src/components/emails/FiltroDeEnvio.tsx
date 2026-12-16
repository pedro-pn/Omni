import { useEffect, useState } from "react";

import type { CaixaDeEnvio } from "../../lib/caixas-de-envio.ts";
import { FaixaRolavel } from "../comum/FaixaRolavel.tsx";

const CHAVE = "omni-enviados-caixa";

/**
 * A caixa escolhida nos Enviados (o endereço; null = todas). Fica no aparelho, como as outras
 * escolhas de lista; `null` também enquanto o navegador não leu a escolha (`lida` diz quando leu).
 */
export function useCaixaDeEnvio(): { escolhida: string | null; lida: boolean; escolher: (endereco: string | null) => void } {
  const [estado, setEstado] = useState<{ escolhida: string | null; lida: boolean }>({ escolhida: null, lida: false });
  useEffect(() => {
    let guardada: string | null = null;
    try {
      guardada = localStorage.getItem(CHAVE) || null;
    } catch {
      /* sem armazenamento: começa em todas */
    }
    setEstado({ escolhida: guardada, lida: true });
  }, []);
  return {
    ...estado,
    escolher: (endereco) => {
      setEstado({ escolhida: endereco, lida: true });
      try {
        if (endereco) localStorage.setItem(CHAVE, endereco);
        else localStorage.removeItem(CHAVE);
      } catch {
        /* sem armazenamento: vale só nesta tela */
      }
    },
  };
}

/** Itens Enviados: de qual caixa saiu (a minha, a de um setor…), para quem envia por mais de uma. */
export function FiltroDeEnvio({ caixas, escolhida, onEscolher }: { caixas: CaixaDeEnvio[]; escolhida: string | null; onEscolher: (endereco: string | null) => void }) {
  const opcoes = [{ endereco: null, nome: "Todas as caixas" }, ...caixas];
  return (
    <FaixaRolavel role="tablist" rotulo="Enviados por qual caixa" className="border-b border-linha" classeFaixa="gap-1.5 px-4 py-2" ativa={escolhida ?? ""}>
      {opcoes.map((c) => {
        const ativa = c.endereco === escolhida;
        return (
          <button
            key={c.endereco ?? "todas"}
            type="button"
            role="tab"
            aria-selected={ativa}
            title={c.endereco ?? undefined}
            onClick={() => onEscolher(c.endereco)}
            className={`max-w-56 shrink-0 truncate rounded-full px-3 py-1 text-sm ${ativa ? "bg-floresta text-white" : "bg-superficie-2 text-muted hover:text-ink"}`}
          >
            {c.nome}
          </button>
        );
      })}
    </FaixaRolavel>
  );
}
