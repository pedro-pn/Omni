/**
 * Queda curta da conexão com o WhatsApp (09/12/2026). Cada número cai algumas vezes por dia (o
 * servidor do WhatsApp fecha o socket) e a Evolution reconecta sozinha em segundos, sem perder
 * mensagem: avisa "conectando" e depois "aberto". Nesses segundos o número fica `conectando` no
 * Omni, e a tela dizia "Seu WhatsApp está desconectado" (e continuava dizendo até trocar de janela),
 * o envio era recusado e a ligação, bloqueada — com as mensagens chegando normalmente.
 *
 * Agora, número já pareado (com telefone) em `conectando` há pouco tempo está **reconectando**: a
 * tela mostra "Reconectando…" e se atualiza sozinha, o envio espera a volta e a ligação pede para
 * tentar em instantes. Passada a janela, volta a valer como desconectado (pede o QR code).
 */

/** Até quando `conectando` de um número já pareado conta como reconexão (e não como queda). */
export const JANELA_RECONEXAO_MS = 2 * 60_000;
/** Quanto o envio espera a reconexão antes de recusar. */
export const ESPERA_DO_ENVIO_MS = 15_000;
/** De quanto em quanto a tela confere o estado enquanto o número não está conectado. */
export const CONFERIR_RECONEXAO_MS = 5_000;
export const CONFERIR_DESCONECTADO_MS = 60_000;

export type EstadoDoNumero = {
  status: "criado" | "conectando" | "conectado" | "desconectado" | "removido";
  /** Desde quando está nesse estado (ISO ou Date). */
  desde: string | Date;
  telefone: string | null;
};

/** Número pareado que caiu há pouco e a Evolution está reconectando. */
export function reconectando(n: EstadoDoNumero | null | undefined, agora = Date.now()): boolean {
  if (!n || n.status !== "conectando" || !n.telefone) return false;
  const desde = new Date(n.desde).getTime();
  return Number.isFinite(desde) && agora - desde < JANELA_RECONEXAO_MS;
}

/** Intervalo para a tela conferir o estado de novo (false: conectado, sem número, criado ou removido). */
export function intervaloDeConferencia(n: { status: EstadoDoNumero["status"]; reconectando: boolean } | null | undefined): number | false {
  if (!n || n.status === "conectado" || n.status === "removido" || n.status === "criado") return false;
  return n.reconectando ? CONFERIR_RECONEXAO_MS : CONFERIR_DESCONECTADO_MS;
}

/**
 * Responder pelo número de uma conversa (14/12/2026): só o dono e nunca por um número removido — as
 * conversas dele ficam só para leitura (o envio exige número conectado, 0028). Quem pareou de novo
 * tem o mesmo grupo da missão no número antigo e no novo, com a mesma última mensagem; o antigo
 * contava como "posso responder", a missão às vezes abria nele e o envio era recusado.
 */
export function respondePeloNumero(dono: boolean, status: EstadoDoNumero["status"]): boolean {
  return dono && status !== "removido";
}
