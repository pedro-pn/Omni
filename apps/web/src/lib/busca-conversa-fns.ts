import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, gte, ilike, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";
import { montarAgenda, nomeDoAutor, type Agenda } from "./nomes-whatsapp.ts";

/**
 * Pesquisar na conversa, como no WhatsApp Web (30/11/2026): texto (mensagem ou nome do arquivo),
 * período (de/até, dias de Brasília) e quem mandou (você ou alguém do grupo). Só nas mensagens que o
 * Omni guarda (a pessoa vê a conversa pelo RLS); o histórico baixado no aparelho é pesquisado na tela.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

const DIA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");

export type AchadoNaConversa = {
  id: string;
  waId: string;
  tipo: string;
  texto: string | null;
  arquivo: string | null;
  em: string;
  deMim: boolean;
  autor: string | null;
};

export type AutorDaConversa = { jid: string; nome: string };

/** Escapa % e _ para o ILIKE (o texto da pessoa vale ao pé da letra). */
const literal = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);

export const buscarNaConversa = createServerFn({ method: "GET" })
  .validator(
    z.object({
      chatId: z.uuid(),
      termo: z.string().trim().max(100).default(""),
      de: DIA.optional(),
      ate: DIA.optional(),
      /** "eu" ou o JID de quem mandou. */
      autor: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }): Promise<{ achados: AchadoNaConversa[]; autores: AutorDaConversa[] }> => {
    const personId = await pessoa();
    return withPerson(getPool(), personId, async (db) => {
      const m = schema.whatsappMessages;
      const filtros = [eq(m.chatId, data.chatId), isNull(m.deletedAt), ne(m.kind, "aviso")];
      if (data.termo.length >= 2) filtros.push(or(ilike(m.body, `%${literal(data.termo)}%`), ilike(m.fileName, `%${literal(data.termo)}%`))!);
      // Dias de Brasília: de 00:00 do "de" até 00:00 do dia seguinte ao "até".
      if (data.de) filtros.push(gte(m.sentAt, sql`(${data.de}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`));
      if (data.ate) filtros.push(lt(m.sentAt, sql`((${data.ate}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`));
      if (data.autor === "eu") filtros.push(eq(m.fromMe, true));
      else if (data.autor) filtros.push(and(eq(m.fromMe, false), eq(m.authorJid, data.autor))!);
      // Sem texto (2 letras) nem filtro: só a lista de quem escreveu (para o filtro de pessoa).
      const temFiltro = data.termo.length >= 2 || Boolean(data.de || data.ate || data.autor);
      const linhas = !temFiltro
        ? []
        : await db
        .select({ id: m.id, waId: m.waId, tipo: m.kind, texto: m.body, arquivo: m.fileName, em: m.sentAt, deMim: m.fromMe, autorJid: m.authorJid, autorNome: m.authorName })
        .from(m)
        .where(and(...filtros))
        .orderBy(desc(m.sentAt))
        .limit(100);
      // Nomes pela agenda do número (só o dono lê; 0088), senão o nome de perfil.
      const [conv] = await db
        .select({ numberId: schema.whatsappChats.numberId, lida: schema.whatsappNumbers.contactsSyncedAt })
        .from(schema.whatsappChats)
        .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
        .where(eq(schema.whatsappChats.id, data.chatId));
      if (!conv) throw new ErroParaTela("Conversa não encontrada.");
      const agenda: Agenda | null = conv.lida
        ? montarAgenda(await db.select().from(schema.whatsappContacts).where(eq(schema.whatsappContacts.numberId, conv.numberId)))
        : null;
      const nome = (jid: string | null, perfil: string | null) => nomeDoAutor(jid, perfil, agenda).autor;
      // Quem já mandou mensagem aqui (para o filtro de pessoa), os que mais escreveram primeiro.
      const autores = await db
        .select({ jid: m.authorJid, perfil: sql<string | null>`max(${m.authorName})`, n: sql<number>`count(*)::int` })
        .from(m)
        .where(and(eq(m.chatId, data.chatId), eq(m.fromMe, false), isNotNull(m.authorJid)))
        .groupBy(m.authorJid)
        .orderBy(desc(sql`count(*)`))
        .limit(100);
      return {
        achados: linhas.map((x) => ({
          id: x.id,
          waId: x.waId,
          tipo: x.tipo,
          texto: x.texto,
          arquivo: x.arquivo,
          em: x.em.toISOString(),
          deMim: x.deMim,
          autor: x.deMim ? "Você" : nome(x.autorJid, x.autorNome),
        })),
        autores: autores.flatMap((a) => (a.jid ? [{ jid: a.jid, nome: nome(a.jid, a.perfil) ?? a.jid.split("@")[0]! }] : [])),
      };
    });
  });
