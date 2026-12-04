import { WhatsAppError } from "@omni/integrations/whatsapp";

/**
 * Falha passageira de outro sistema numa rota (E09, 04/12/2026). O deploy reinicia a Evolution depois
 * do web: por alguns segundos os pedidos de mídia das telas abertas acham a porta fechada, e cada rota
 * virava erro do sistema (aviso a quem é admin) numa publicação normal. A rota devolve
 * `respostaPassageira` (503 com Retry-After e a marca interna); a entrada do servidor (server.ts) só
 * registra o erro quando a rota segue falhando assim por mais de TOLERANCIA_MS sem nenhuma resposta boa
 * no meio — a Evolution fora do ar de verdade continua avisando. A marca não sai para o navegador.
 *
 * Só a conexão recusada é passageira: pedido sem resposta no prazo (504) ou erro da Evolution (5xx) é
 * defeito e vira erro na hora.
 */
export const MARCA_PASSAGEIRA = "x-omni-falha-passageira";
export const TOLERANCIA_MS = 2 * 60_000;

/** A Evolution (ou a ponte dentro dela) recusou a conexão: fora do ar agora, como no reinício do deploy. */
export function foraDoArAgora(erro: unknown): boolean {
  return erro instanceof WhatsAppError && erro.code === "indisponivel" && erro.status === 503;
}

export function respostaPassageira(mensagem: string, corpo: "texto" | "vazio" = "texto"): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store", "Retry-After": "10", [MARCA_PASSAGEIRA]: "1" };
  if (corpo === "vazio") return new Response(null, { status: 503, headers });
  return new Response(mensagem, { status: 503, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

/** Por local da requisição (método e rota): desde quando falha sem uma resposta boa no meio. */
export function falhasPassageiras(agora: () => number = Date.now) {
  const desde = new Map<string, number>();
  return {
    /** Mais uma falha passageira: true quando já dura além da tolerância (registrar como erro). */
    falhou(local: string): boolean {
      const inicio = desde.get(local);
      if (inicio === undefined) {
        desde.set(local, agora());
        return false;
      }
      return agora() - inicio > TOLERANCIA_MS;
    },
    /** Resposta boa: a rota voltou. */
    ok(local: string) {
      desde.delete(local);
    },
    /** Há rota em falha (evita normalizar o caminho de toda requisição). */
    pendentes(): boolean {
      return desde.size > 0;
    },
  };
}
