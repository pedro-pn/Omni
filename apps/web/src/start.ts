import { isNotFound, isRedirect } from "@tanstack/react-router";
import { createMiddleware, createStart } from "@tanstack/react-start";
import { getRequest, setResponseHeader, setResponseStatus } from "@tanstack/react-start/server";
import { avaliarValidacao, ehDesistenciaDoCliente, problemasDeValidacao } from "@omni/core";

import { traduzirFalha } from "./lib/erro-de-rota.ts";
import { ErroParaTela } from "./lib/erros.ts";
import { medirFuncao } from "./server/desempenho.ts";
import { registrarErroDoWeb } from "./server/erros.ts";
import { limitarFuncao } from "./server/limites.ts";

/**
 * Toda server function passa por aqui. Erros para a tela (ErroParaTela) e
 * mensagens de validação seguem; o resto vira mensagem genérica e só a causa
 * (mensagem do Postgres, sem consulta nem parâmetros) vai para o log e para os erros do
 * sistema (Administração → Erros, com aviso a quem administra).
 */
const errosSeguros = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  // Ações caras (IA, envio de mensagens, Prisma, chaves): limite por pessoa (E10).
  const esperar = limitarFuncao(serverFnMeta?.name, getRequest());
  if (esperar) {
    setResponseStatus(429);
    setResponseHeader("Retry-After", String(esperar));
    throw new ErroParaTela(`Muitas tentativas seguidas. Aguarde ${esperar} segundos e tente de novo.`);
  }
  const inicio = performance.now();
  try {
    const r = await next();
    medirFuncao(serverFnMeta?.name, performance.now() - inicio, false);
    return r;
  } catch (error) {
    // Tempo por função (E19): só o erro inesperado conta como erro.
    // Validação pelo formato: o ZodError (também de outra cópia do Zod) e o Error do validador do
    // TanStack, com a lista do Zod em JSON. Mensagem nossa vai para a tela; a padrão do Zod quer
    // dizer que a tela mandou o que o servidor não aceita, e vira erro do sistema.
    const problemas = problemasDeValidacao(error);
    const validacao = problemas ? avaliarValidacao(problemas) : null;
    // Quem pediu desistiu (trocou de tela, fechou a aba): não é falha do Omni.
    const desistiu = ehDesistenciaDoCliente(error, getRequest()?.signal?.aborted ?? false);
    const esperado = error instanceof ErroParaTela || isRedirect(error) || isNotFound(error) || (validacao !== null && !validacao.registrar) || desistiu;
    medirFuncao(serverFnMeta?.name, performance.now() - inicio, !esperado);
    if (error instanceof ErroParaTela || isRedirect(error) || isNotFound(error)) throw error;
    const local = `fn ${serverFnMeta?.name ?? "?"} (${serverFnMeta?.filename ?? "?"})`;
    if (validacao) {
      // Só o campo e a regra (o valor nunca entra); a pilha do validador não diz nada.
      if (validacao.registrar) await registrarErroDoWeb(Object.assign(new Error(validacao.registrar), { name: "Validação", stack: undefined }), local);
      throw new ErroParaTela(validacao.paraTela ?? "Não foi possível concluir. Tente de novo.");
    }
    if (desistiu) throw new ErroParaTela("A requisição foi interrompida.");
    const causa = (error as { cause?: { message?: string; code?: string } }).cause;
    console.error("[servidor] erro inesperado:", causa?.code ?? "", causa?.message ?? (error as Error)?.name ?? "erro");
    // Erro do sistema (E09): registrado já limpo, com a função e o arquivo; o worker avisa quem administra.
    await registrarErroDoWeb(error, local);
    throw new ErroParaTela("Não foi possível concluir. Tente de novo.");
  }
});

/**
 * No navegador: com o Omni fora do ar (deploy) ou sem internet, o erro de toda server function já chega
 * à tela com uma frase para ler, nunca com o HTML da página de manutenção (lib/erro-de-rota.ts).
 */
const foraDoAr = createMiddleware({ type: "function" }).client(async ({ next }) => {
  try {
    return await next();
  } catch (erro) {
    throw traduzirFalha(erro);
  }
});

export const startInstance = createStart(() => ({ functionMiddleware: [foraDoAr, errosSeguros] }));
