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

/**
 * A linha do número caiu e está voltando (a ponte responde 409 `linha_indisponivel` antes de mandar
 * qualquer coisa): cada número reconecta algumas vezes por dia, em segundos (lib/whatsapp-conexao.ts).
 */
export function linhaReconectando(erro: unknown): boolean {
  return erro instanceof WhatsAppError && erro.status === 409 && erro.code === "linha_indisponivel";
}

export function respostaPassageira(mensagem: string, corpo: "texto" | "vazio" | "json" = "texto"): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store", "Retry-After": "10", [MARCA_PASSAGEIRA]: "1" };
  if (corpo === "vazio") return new Response(null, { status: 503, headers });
  if (corpo === "json") return Response.json({ erro: mensagem }, { status: 503, headers });
  return new Response(mensagem, { status: 503, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * Causa de um 5xx que a rota respondeu com mensagem própria (15/12/2026): sem ela, o erro do sistema
 * dizia só "Resposta 502" e não dava para saber se o WhatsApp recusou, demorou ou caiu. Vai num
 * cabeçalho interno, que a entrada do servidor lê e tira; só o status e o código, nunca a mensagem.
 */
export const MARCA_CAUSA = "x-omni-causa-do-erro";

export function causaDoWhatsApp(erro: WhatsAppError): string {
  return `WhatsApp ${erro.status} ${erro.code ?? ""}`.replace(/[^\w .-]/g, "").trim().slice(0, 80);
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
