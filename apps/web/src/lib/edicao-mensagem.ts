import type { MensagemWhatsApp } from "./conversas-fns.ts";

/**
 * Editar uma mensagem minha na própria caixa de escrever (09/12/2026), como no WhatsApp Web: o
 * "Editar" do menu e a seta para cima com a caixa vazia (a última que eu mandei) trazem o texto para
 * a caixa, marcada como edição; Enter salva, Esc cancela.
 */

/** O WhatsApp aceita editar por 15 minutos. */
export const PRAZO_EDICAO_MS = 15 * 60_000;

/** Texto, ou a legenda da foto ou do vídeo (a Evolution só edita esses tipos), minha e no prazo. */
export function podeEditarMensagem(m: MensagemWhatsApp, agora = Date.now()): boolean {
  if (!m.deMim || m.apagada || m.pendente || m.ensaio || m.chamada || !m.waId) return false;
  const tipo = m.tipo === "texto" || ((m.tipo === "imagem" || m.tipo === "video") && Boolean(m.texto?.trim()));
  return tipo && agora - Date.parse(m.em) < PRAZO_EDICAO_MS;
}

/** Seta para cima: a minha mensagem mais recente que ainda dá para editar (as que estão saindo esperam). */
export function ultimaEditavel(mensagens: readonly MensagemWhatsApp[], agora = Date.now()): MensagemWhatsApp | null {
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i]!;
    if (Date.parse(m.em) <= agora - PRAZO_EDICAO_MS) return null;
    if (podeEditarMensagem(m, agora)) return m;
  }
  return null;
}

/** O texto que vai para o WhatsApp: mudou e não ficou vazio. */
export function edicaoValida(original: string | null, novo: string): boolean {
  return Boolean(novo.trim()) && novo.trim() !== (original ?? "").trim();
}
