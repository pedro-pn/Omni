import { MAX_ARQUIVOS_EM_LOTE, MAX_CONTATOS_EM_LOTE } from "@omni/core";

/**
 * Envio para vários contatos do cliente pelo WhatsApp (aba Contatos da missão, 11/12/2026). Não é
 * disparo em massa (ADR 0004): até 5 conversas em andamento, uma de cada vez, com uma pausa entre
 * elas, pelo caminho de sempre (cada envio passa pelas regras e limites do envio de uma conversa).
 * Com arquivos, o texto vai como legenda do primeiro, como na caixa de escrever.
 */

export type EstadoDoEnvio = "esperando" | "enviando" | "enviado" | "falhou";

export type EnvioEmLote<A> = {
  chatIds: string[];
  texto: string;
  arquivos: A[];
  enviarTexto: (chatId: string, texto: string) => Promise<unknown>;
  enviarArquivo: (chatId: string, arquivo: A, legenda: string) => Promise<unknown>;
  /** Entre uma conversa e a próxima. */
  pausa?: () => Promise<void>;
  aoMudar?: (indice: number, estado: EstadoDoEnvio, erro?: string) => void;
};

/** Pausa de 2 a 4 s entre as conversas (o ritmo de uma pessoa, não de uma máquina). */
export const pausaEntreConversas = () => new Promise<void>((ok) => setTimeout(ok, 2000 + Math.floor(Math.random() * 2000)));

/** O que impede o envio (null: pode enviar). */
export function problemaDoLote(l: { chatIds: string[]; texto: string; arquivos: unknown[] }): string | null {
  if (!l.chatIds.length) return "Escolha ao menos um contato.";
  if (l.chatIds.length > MAX_CONTATOS_EM_LOTE) return `Até ${MAX_CONTATOS_EM_LOTE} contatos por vez.`;
  if (l.arquivos.length > MAX_ARQUIVOS_EM_LOTE) return `Até ${MAX_ARQUIVOS_EM_LOTE} arquivos por vez.`;
  if (!l.texto.trim() && !l.arquivos.length) return "Escreva a mensagem ou escolha um arquivo.";
  return null;
}

export async function enviarEmLote<A>(l: EnvioEmLote<A>): Promise<{ enviados: number; falhas: number }> {
  const problema = problemaDoLote(l);
  if (problema) throw new Error(problema);
  const texto = l.texto.trim();
  const chatIds = [...new Set(l.chatIds)];
  let enviados = 0;
  for (const [i, chatId] of chatIds.entries()) {
    if (i > 0) await (l.pausa ?? pausaEntreConversas)();
    l.aoMudar?.(i, "enviando");
    try {
      if (l.arquivos.length) {
        for (const [j, arquivo] of l.arquivos.entries()) await l.enviarArquivo(chatId, arquivo, j === 0 ? texto : "");
      } else {
        await l.enviarTexto(chatId, texto);
      }
      enviados += 1;
      l.aoMudar?.(i, "enviado");
    } catch (error) {
      // A falha de um contato não para os outros.
      l.aoMudar?.(i, "falhou", error instanceof Error ? error.message : "Não foi possível enviar.");
    }
  }
  return { enviados, falhas: chatIds.length - enviados };
}
