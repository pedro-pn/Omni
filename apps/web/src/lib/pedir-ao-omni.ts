import { ErroForaDoAr, tipoDoErro, traduzirFalha } from "./erro-de-rota.ts";

/** Texto da rota que serve para a tela: curto e sem HTML. */
const MAX_MENSAGEM = 300;

/**
 * Pedido da tela a uma rota do Omni (/api/*: arquivos, áudio, status…), que não passa pelas server
 * functions. Devolve o JSON da resposta ou lança um erro que dá para ler: o `erro` que a rota mandou, o
 * Omni fora do ar (a /api responde `{"erro":"manutencao"}` durante o deploy), sem conexão ou `padrao`.
 */
export async function pedirAoOmni<T extends object = object>(url: string, init: RequestInit, padrao: string): Promise<Partial<T>> {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch (erro) {
    throw traduzirFalha(erro);
  }
  const texto = await r.text().catch(() => "");
  let corpo: unknown = null;
  try {
    corpo = JSON.parse(texto);
  } catch {
    // Resposta vazia (204) ou em texto puro.
  }
  const json = (corpo && typeof corpo === "object" ? corpo : {}) as Partial<T> & { erro?: unknown; mensagem?: unknown };
  if (r.ok) return json;
  if (tipoDoErro(new Error(texto)) === "manutencao") throw new ErroForaDoAr("manutencao");
  const puro = corpo === null && texto.length <= MAX_MENSAGEM && !texto.includes("<") ? texto.trim() : "";
  const mensagem = [json.erro, json.mensagem, puro].find((m): m is string => typeof m === "string" && m !== "");
  throw new Error(mensagem ?? padrao);
}
