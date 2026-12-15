import { withPerson } from "@omni/db";
import type { EventoWhatsApp } from "@omni/integrations/whatsapp";
import { sql } from "drizzle-orm";
import type pg from "pg";

/**
 * Conversas de uma página do histórico do WhatsApp (lib/whatsapp-aparelho-fns.ts): o banco do Omni
 * guarda só a conversa, com o nome, a data e a prévia da última mensagem.
 *
 * **Uma transação por conversa** (15/12/2026). Eram todas as da página (até 200) numa transação só:
 * cada conversa gravada ficava travada até o fim, na ordem da página, e quem gravava as mesmas
 * conversas em outra ordem — o segundo aparelho da pessoa baixando o histórico, o job dos nomes e
 * fotos, o dos silenciados — fechava o ciclo (40P01, deadlock). Repetir a página não duplica nada,
 * então não há o que desfazer se ela parar no meio.
 */

export type MensagemDoHistorico = Extract<EventoWhatsApp, { tipo: "mensagem" }>;

const PREVIA: Record<MensagemDoHistorico["conteudo"], string> = {
  texto: "",
  imagem: "[imagem]",
  video: "[vídeo]",
  audio: "[áudio]",
  documento: "[arquivo]",
  figurinha: "[figurinha]",
  localizacao: "[localização]",
  contato: "[contato]",
  enquete: "[enquete]",
  outro: "[mensagem]",
};
const previa = (m: MensagemDoHistorico) => (m.texto ?? (m.conteudo === "documento" && m.arquivo ? `[arquivo] ${m.arquivo}` : PREVIA[m.conteudo])).slice(0, 160);

const maisNova = (lista: MensagemDoHistorico[]) => lista.reduce((a, b) => (b.em > a.em ? b : a));

/** Cria (ou acha) a conversa de cada endereço das mensagens; devolve endereço → id da conversa. */
export async function conversasDoHistorico(pool: pg.Pool, personId: string, numberId: string, mensagens: MensagemDoHistorico[]): Promise<Map<string, string>> {
  // Uma conversa por endereço; a mais recente dá a data e a prévia.
  const porConversa = new Map<string, MensagemDoHistorico[]>();
  for (const m of mensagens) porConversa.set(m.chatJid, [...(porConversa.get(m.chatJid) ?? []), m]);
  const ids = new Map<string, string>();
  for (const [jid, lista] of porConversa) {
    const ultima = maisNova(lista);
    // A data e a prévia vêm da última que se vê ("outro" não sobe a conversa, como no webhook).
    const visiveis = lista.filter((m) => m.conteudo !== "outro");
    const ultimaVisivel = visiveis.length ? maisNova(visiveis) : null;
    const nome = ultima.grupo ? null : (lista.find((m) => !m.deMim && m.autorNome)?.autorNome ?? null);
    const lid = lista.find((m) => m.lid)?.lid ?? null;
    const { rows } = await withPerson(pool, personId, (db) =>
      db.execute<{ id: string }>(
        sql`SELECT app.whatsapp_conversa_do_dono(${numberId}::uuid, ${jid}, ${lid}, ${ultima.grupo}, ${ultima.telefone}, ${nome}, ${ultimaVisivel?.em.toISOString() ?? null}::timestamptz, ${ultimaVisivel ? previa(ultimaVisivel) : null}) AS id`,
      ),
    );
    ids.set(jid, rows[0]!.id);
  }
  return ids;
}
