import { ErroParaTela } from "../lib/erros.ts";
import { ErroDoEnvio } from "./arquivos-grandes.ts";

/** Respostas das rotas do arquivo grande (api/whatsapp/arquivo-grande): erro para a tela com o status e o que o servidor já tem. */
export const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function respostaDeErro(error: unknown): Response {
  if (error instanceof ErroDoEnvio) return json({ erro: error.message, ...(error.recebidos !== undefined ? { recebidos: error.recebidos } : {}) }, error.status);
  if (error instanceof ErroParaTela) return json({ erro: error.message }, 400);
  console.error("[whatsapp] envio de arquivo grande falhou:", (error as Error)?.name);
  return json({ erro: "Não foi possível enviar o arquivo." }, 500);
}
