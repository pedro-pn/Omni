import { ehFalhaPassageira } from "@omni/core";
import type { EnderecoDaEmpresa } from "@omni/integrations/graph";

import { registrarErroDoWeb } from "./erros.ts";
import { getGraph } from "./graph.ts";

/**
 * Lista de endereços da empresa (pessoas e grupos com e-mail, `GraphClient.enderecosDaEmpresa`) para
 * as sugestões de destinatários. Lida do Microsoft 365 no máximo a cada 6 h e guardada só na memória
 * do web (nada no banco). Se a leitura falha, fica a lista anterior (ou nenhuma, e quem chama usa as
 * pessoas do Omni) e só tenta de novo em 10 min; falha que não é passageira vira erro do sistema.
 */
const VALIDADE = 6 * 60 * 60_000;
const ESPERA_DEPOIS_DA_FALHA = 10 * 60_000;

let guardada: { lista: EnderecoDaEmpresa[] | null; ate: number } | null = null;
let lendo: Promise<EnderecoDaEmpresa[] | null> | null = null;

export async function enderecosDaEmpresa(): Promise<EnderecoDaEmpresa[] | null> {
  const graph = getGraph();
  if (!graph) return null;
  if (guardada && guardada.ate > Date.now()) return guardada.lista;
  lendo ??= graph
    .enderecosDaEmpresa()
    .then(
      (lista) => {
        guardada = { lista, ate: Date.now() + VALIDADE };
        return lista;
      },
      (erro: unknown) => {
        if (!ehFalhaPassageira(erro)) void registrarErroDoWeb(erro, "enderecos-da-empresa");
        guardada = { lista: guardada?.lista ?? null, ate: Date.now() + ESPERA_DEPOIS_DA_FALHA };
        return guardada.lista;
      },
    )
    .finally(() => {
      lendo = null;
    });
  return lendo;
}
