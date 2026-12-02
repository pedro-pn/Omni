import type { MensagemWhatsApp } from "./conversas-fns.ts";

/**
 * Editar uma imagem da conversa (02/12/2026): a minha ou a recebida, pela prévia grande ou pelo menu
 * da mensagem. O pedido vai à caixa de escrever da conversa, que abre o editor e manda a versão
 * editada como mensagem nova (o WhatsApp não troca a imagem de uma mensagem já enviada).
 */
export const EVENTO_EDITAR_IMAGEM = "omni:editar-imagem";

export type PedidoDeEdicao = { chatId: string; url: string; nome: string };

export function pedirEdicaoDaImagem(pedido: PedidoDeEdicao) {
  window.dispatchEvent(new CustomEvent<PedidoDeEdicao>(EVENTO_EDITAR_IMAGEM, { detail: pedido }));
}

/** Tipos que o editor abre (o navegador desenha e o WhatsApp manda como foto). */
export const IMAGEM_EDITAVEL = /^image\/(jpeg|png|webp)$/;

/** Endereço da foto da mensagem (servidor ou histórico do aparelho). */
export const urlDaMidia = (m: Pick<MensagemWhatsApp, "id" | "midia">) => m.midia ?? `/api/whatsapp/midia/${m.id}`;

/** Nome do arquivo da foto ou figurinha (para baixar e para a versão editada). */
export const nomeDaImagem = (m: Pick<MensagemWhatsApp, "id" | "arquivo" | "em" | "tipo">) =>
  m.arquivo ?? `whatsapp-${m.em.slice(0, 10)}-${m.id.slice(0, 6)}.${m.tipo === "figurinha" ? "webp" : "jpg"}`;
