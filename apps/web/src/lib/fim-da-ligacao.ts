/**
 * Ligação feita pelo Omni que acabou sem conversa (04/12/2026): "Não atendida" na lista e, na hora,
 * na barra da ligação. Antes aparecia como "Feita", igual a uma ligação conversada, e a barra só sumia.
 *
 * O motivo vem do serviço de voz (whatsapp_calls.end_reason, 0114). Como no histórico do celular
 * (0108), desistir enquanto chama também é "não atendida"; "não completada" é a ligação que nem chegou
 * a tocar (falha ao discar, linha ou navegador que caiu).
 */

/** Motivos em que o contato foi chamado e não atendeu (45 s sem resposta, recusou ou quem ligou desistiu). */
const NAO_ATENDIDA = new Set(["tempo_sem_resposta", "encerrada_pelo_whatsapp", "encerrada_pelo_operador"]);
// Ligação de antes da 0114 (sem motivo) que acabou nesse tempo nem chegou a tocar.
const SEM_TOCAR_MS = 2000;

/** O resultado da ligação feita que acabou sem conversa; null se houve conversa, se não acabou ou se foi recebida. */
export function resultadoDaLigacaoFeita(c: { direcao: string; criadaEm: string; inicio: string | null; fim: string | null; motivo: string | null }): "nao_atendida" | "falhou" | null {
  if (c.direcao !== "saida" || c.inicio || !c.fim) return null;
  if (c.motivo === null) return new Date(c.fim).getTime() - new Date(c.criadaEm).getTime() < SEM_TOCAR_MS ? "falhou" : "nao_atendida";
  return NAO_ATENDIDA.has(c.motivo) ? "nao_atendida" : "falhou";
}

/**
 * Ligação recebida que tocou no Omni e foi atendida no celular ou em outro aparelho da conta
 * (18/12/2026). O serviço de voz reconhece pelo que o WhatsApp avisa aos outros aparelhos e guarda
 * este motivo; antes, ela virava chamada perdida, com aviso no sino e no celular.
 */
export const ATENDIDA_EM_OUTRO_APARELHO = "atendida_em_outro_aparelho";

/** O resultado da ligação recebida sem conversa no Omni: atendida em outro aparelho, ou null. */
export function resultadoDaLigacaoRecebida(c: { direcao: string; inicio: string | null; motivo: string | null }): "atendida_em_outro" | null {
  return c.direcao === "entrada" && !c.inicio && c.motivo === ATENDIDA_EM_OUTRO_APARELHO ? "atendida_em_outro" : null;
}

/** Chamada perdida (aviso no sino e no celular, vermelho na lista, marcador no trilho): recebida, encerrada e não atendida em lugar nenhum. */
export function ligacaoPerdida(c: { direcao: string; estado: string; inicio: string | null; resultado?: string | null }): boolean {
  return c.direcao === "entrada" && c.estado === "encerrada" && !c.inicio && c.resultado !== "atendida_em_outro";
}

/** O evento de fim do serviço de voz vira aviso de chamada perdida? */
export function avisarComoPerdida(c: { direcao: string; estado: string; inicio: string | null | undefined; motivo: string | null | undefined }): boolean {
  const motivo = c.motivo ?? null;
  return ligacaoPerdida({ direcao: c.direcao, estado: c.estado, inicio: c.inicio ?? null, resultado: resultadoDaLigacaoRecebida({ direcao: c.direcao, inicio: c.inicio ?? null, motivo }) });
}

/** A ligação feita sendo acompanhada na tela: se chamou o contato, se foi atendida e se a pessoa encerrou. */
export type LigacaoAcompanhada = { id: string; peer: string; chamou: boolean; atendida: boolean; encerrei: boolean };
type ChamadaDaLinha = { id: string; peer: string; direction: string; state: string } | null | undefined;

/**
 * A cada estado da linha: a ligação feita em andamento e se a anterior acabou sem ninguém atender
 * depois de chamar (a barra mostra "Não atendida"). Quando foi a própria pessoa que encerrou, não
 * mostra: ela já sabe.
 */
export function acompanharLigacaoFeita(antes: LigacaoAcompanhada | null, chamada: ChamadaDaLinha): { agora: LigacaoAcompanhada | null; naoAtendida: LigacaoAcompanhada | null } {
  if (chamada && chamada.direction === "saida" && chamada.state !== "encerrada") {
    const base = antes?.id === chamada.id ? antes : { id: chamada.id, peer: chamada.peer, chamou: false, atendida: false, encerrei: false };
    const agora = {
      ...base,
      chamou: base.chamou || chamada.state === "tocando",
      atendida: base.atendida || chamada.state === "conectando" || chamada.state === "ativa",
    };
    const anteriorAcabou = antes && antes.id !== chamada.id ? acabouSemAtender(antes) : null;
    return { agora, naoAtendida: anteriorAcabou };
  }
  return { agora: null, naoAtendida: antes ? acabouSemAtender(antes) : null };
}

const acabouSemAtender = (l: LigacaoAcompanhada) => (l.chamou && !l.atendida && !l.encerrei ? l : null);
