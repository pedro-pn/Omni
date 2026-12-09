import { useSyncExternalStore } from "react";

/**
 * O Omni fora do ar por instantes (09/12/2026). Durante um deploy o web é trocado e, por alguns
 * segundos, o Caddy responde a página de manutenção (503): a tela aberta mostrava isso como erro
 * vermelho no canto ("Não foi possível renovar sua sessão de chamadas"). Agora, uma falha com cara de
 * servidor fora do ar — o tempo real que caiu, uma consulta que recebeu a manutenção, a renovação das
 * chamadas — só levanta a suspeita: a tela confere a /api/saude e, enquanto ela não responder, mostra
 * o balão discreto "O Omni está sendo atualizado" (components/comum/AvisoForaDoAr.tsx). Quando volta,
 * avisa (SERVIDOR_VOLTOU: o aviso de versão nova confere na hora) e solta quem esperava a volta (o
 * tempo real reabre).
 */
export type EstadoDoServidor = "no-ar" | "atualizando" | "sem-conexao";

export const CONFERIR_A_CADA_MS = 5_000;
const PRAZO_DA_CONFERENCIA_MS = 8_000;
/** Sem chegar ao servidor pode ser a internet do aparelho (o notebook acordando): só depois de duas falhas seguidas. */
export const FALHAS_PARA_SEM_CONEXAO = 2;
/** Evento na `window` quando o Omni volta a responder depois do balão. */
export const SERVIDOR_VOLTOU = "omni:servidor-voltou";

/** O que uma conferência da /api/saude diz: o status da resposta, ou null quando não chegou ao servidor. */
export function estadoPelaSaude(status: number | null): EstadoDoServidor {
  if (status === null) return "sem-conexao";
  // 502/503/504: a página de manutenção do Caddy (o web sendo trocado) ou o web reiniciando sem o banco.
  return status === 502 || status === 503 || status === 504 ? "atualizando" : "no-ar";
}

/** O que mostrar depois de uma conferência que não achou o Omni no ar. */
export function proximoEstado(atual: EstadoDoServidor, conferido: EstadoDoServidor, semConexaoSeguidas: number): EstadoDoServidor {
  if (conferido !== "sem-conexao") return conferido;
  return semConexaoSeguidas >= FALHAS_PARA_SEM_CONEXAO ? "sem-conexao" : atual;
}

/**
 * Espera para reabrir o tempo real que fechou de vez, depois que o Omni já respondeu: 1 s na primeira
 * (o deploy acabou), depois 5 s, 10 s, 20 s… até 1 min — a sessão expirada (401) não vira laço.
 */
export function esperaParaReabrir(quedasSeguidas: number): number {
  if (quedasSeguidas <= 0) return 1_000;
  return Math.min(5_000 * 2 ** (quedasSeguidas - 1), 60_000);
}

let estado: EstadoDoServidor = "no-ar";
let conferindo = false;
const ouvintes = new Set<() => void>();
const esperando = new Set<() => void>();

function definir(novo: EstadoDoServidor) {
  if (novo === estado) return;
  estado = novo;
  for (const ouvinte of ouvintes) ouvinte();
}

async function conferirUmaVez(): Promise<EstadoDoServidor> {
  try {
    const r = await fetch("/api/saude", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(PRAZO_DA_CONFERENCIA_MS) });
    return estadoPelaSaude(r.status);
  } catch {
    return estadoPelaSaude(null);
  }
}

async function conferirAteVoltar() {
  if (conferindo) return;
  conferindo = true;
  let semConexao = 0;
  try {
    for (;;) {
      const conferido = await conferirUmaVez();
      if (conferido === "no-ar") {
        const estava = estado;
        definir("no-ar");
        const fila = [...esperando];
        esperando.clear();
        for (const continuar of fila) continuar();
        if (estava !== "no-ar") window.dispatchEvent(new Event(SERVIDOR_VOLTOU));
        return;
      }
      semConexao = conferido === "sem-conexao" ? semConexao + 1 : 0;
      definir(proximoEstado(estado, conferido, semConexao));
      await new Promise((r) => setTimeout(r, CONFERIR_A_CADA_MS));
    }
  } finally {
    conferindo = false;
  }
}

/** Algo falhou como falha quando o Omni sai do ar: confere e, se for isso, mostra o balão até ele voltar. */
export function suspeitarForaDoAr(): void {
  if (typeof window === "undefined") return;
  void conferirAteVoltar();
}

/** Chama `continuar` quando a /api/saude responder (confere já). Devolve como desistir. */
export function quandoResponder(continuar: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  esperando.add(continuar);
  void conferirAteVoltar();
  return () => {
    esperando.delete(continuar);
  };
}

const inscrever = (ouvinte: () => void) => {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
};

/** O estado agora (fora do React). */
export const estadoDoServidor = (): EstadoDoServidor => estado;

export function useEstadoDoServidor(): EstadoDoServidor {
  return useSyncExternalStore(inscrever, estadoDoServidor, () => "no-ar");
}
