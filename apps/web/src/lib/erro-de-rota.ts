/**
 * Erro numa rota (o `beforeLoad` chama o servidor a cada navegação): de que tipo é, para a tela de
 * erro (03/12/2026). Durante um deploy, o Caddy responde a página de manutenção; o cliente das
 * server functions lança um erro com o corpo dela (o HTML inteiro), e o TanStack mostrava esse
 * texto cru em "Something went wrong!". Manutenção e falta de conexão viram a tela de manutenção,
 * que tenta de novo sozinha; o resto, uma mensagem curta (nunca o texto do erro).
 *
 * Nas ações e consultas (17/12/2026): as telas mostram a mensagem do erro, e quem enviava uma mensagem
 * durante o deploy via o HTML inteiro em vermelho. `traduzirFalha` roda em toda server function no
 * navegador (src/start.ts) e troca esse erro por um `ErroForaDoAr`, com uma frase para ler.
 */
export type TipoDeErro = "manutencao" | "conexao" | "outro";

const MENSAGEM_FORA_DO_AR = {
  manutencao: "O Omni está sendo atualizado. Tente de novo em instantes.",
  conexao: "Sem conexão com o Omni. Confira a internet e tente de novo.",
} as const;

/** O servidor não atendeu (deploy ou rede): a mensagem é para a tela. */
export class ErroForaDoAr extends Error {
  readonly tipo: "manutencao" | "conexao";
  constructor(tipo: "manutencao" | "conexao") {
    super(MENSAGEM_FORA_DO_AR[tipo]);
    this.name = "ErroForaDoAr";
    this.tipo = tipo;
  }
}

/** O erro com uma mensagem que dá para mostrar: fora do ar e HTML de algum proxy nunca chegam crus à tela. */
export function traduzirFalha(erro: unknown): unknown {
  if (erro instanceof ErroForaDoAr) return erro;
  const tipo = tipoDoErro(erro);
  if (tipo !== "outro") return new ErroForaDoAr(tipo);
  if (erro instanceof Error && /^\s*<(!doctype|html)/i.test(erro.message)) return new Error("Não foi possível concluir. Tente de novo.");
  return erro;
}

export function tipoDoErro(erro: unknown): TipoDeErro {
  if (erro instanceof ErroForaDoAr) return erro.tipo;
  const mensagem = erro instanceof Error ? erro.message : typeof erro === "string" ? erro : "";
  // A página do Caddy (<title>Omni em manutenção</title>) e o JSON da /api ("erro":"manutencao").
  if (/Omni (está )?em manutenção|"erro"\s*:\s*"manutencao"/i.test(mensagem)) return "manutencao";
  // Gateway sem a página do Omni (outro proxy no caminho): também é o servidor fora do ar.
  if (/^\s*<(!doctype|html)/i.test(mensagem) && /\b50[234]\b|bad gateway|service unavailable|gateway time-?out/i.test(mensagem)) return "manutencao";
  // O navegador não chegou ao servidor (Chrome, Firefox, Safari) ou um pedaço do JS antigo sumiu.
  if (erro instanceof TypeError && /failed to fetch|networkerror|load failed|network request failed|dynamically imported module/i.test(mensagem)) return "conexao";
  return "outro";
}
