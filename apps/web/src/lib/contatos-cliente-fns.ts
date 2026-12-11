import { juntarContatosDoCliente, variantesDoTelefone, type ContatoDoCliente, type ContatoDoPrisma } from "@omni/core";
import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { modulosLiberados } from "../server/modulos.ts";
import { lerParticipantes } from "../server/participantes.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Aba Contatos da missão (11/12/2026): os contatos do cliente, do Prisma (contato e pessoas das
 * oportunidades, participantes; migration 0120) e dos participantes do lado do cliente achados nos
 * e-mails e nos grupos. Só para quem vê o Interno (as duas leituras conferem). Para cada contato, a
 * conversa que já existe no meu número: o envio para vários pelo WhatsApp vale só para conversas em
 * andamento (o contato já escreveu), até 5 por vez (ADR 0004: sem disparo em massa).
 */

export type ConversaDoContato = {
  chatId: string;
  /** Telefone (forma única) desta conversa. */
  telefone: string;
  /** O contato já escreveu nesta conversa (pode entrar no envio para vários). */
  emAndamento: boolean;
  bloqueada: boolean;
};
export type ContatoNaMissao = ContatoDoCliente & { conversa: ConversaDoContato | null };
export type ContatosDaMissao = {
  podeVer: boolean;
  /** A missão está ligada a uma missão do Prisma. */
  noPrisma: boolean;
  contatos: ContatoNaMissao[];
  /** Meu número no Omni (com o WhatsApp liberado); null: sem número. */
  whatsapp: { numeroId: string; conectado: boolean } | null;
  /** E-mail liberado para a pessoa (a caixa é conferida ao escrever). */
  email: boolean;
};

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

type LinhaDoPrisma = { contact_id: string; nome: string | null; cargo: string | null; empresa: string | null; emails: string[] | null; telefones: string[] | null; origem: ContatoDoPrisma["origem"]; papeis: string[] | null };

export const contatosDoCliente = createServerFn({ method: "GET" })
  .validator(z.object({ missionId: z.uuid() }))
  .handler(async ({ data }): Promise<ContatosDaMissao> => {
    const personId = await pessoa();
    const [participantes, modulos] = await Promise.all([lerParticipantes(personId, data.missionId), modulosLiberados(personId)]);
    if (!participantes.podeVer) return { podeVer: false, noPrisma: false, contatos: [], whatsapp: null, email: false };
    return withPerson(getPool(), personId, async (db) => {
      const [prisma, noPrisma, numero] = await Promise.all([
        db.execute<LinhaDoPrisma>(sql`SELECT * FROM app.contatos_do_cliente(${data.missionId}::uuid)`).then((r) => r.rows),
        db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM app.prisma_da_missao(${data.missionId}::uuid)`).then((r) => (r.rows[0]?.n ?? 0) > 0),
        modulos.includes("whatsapp")
          ? db
              .select({ id: schema.whatsappNumbers.id, status: schema.whatsappNumbers.status })
              .from(schema.whatsappNumbers)
              .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), ne(schema.whatsappNumbers.status, "removido")))
              .orderBy(desc(sql`${schema.whatsappNumbers.status} = 'conectado'`), desc(schema.whatsappNumbers.createdAt))
              .limit(1)
              .then((r) => r[0] ?? null)
          : Promise.resolve(null),
      ]);
      const contatos = juntarContatosDoCliente({
        prisma: prisma.map((p) => ({
          contactId: p.contact_id,
          nome: p.nome,
          cargo: p.cargo,
          empresa: p.empresa,
          emails: p.emails ?? [],
          telefones: p.telefones ?? [],
          origem: p.origem,
          papeis: p.papeis ?? [],
        })),
        participantes: participantes.participantes.map((p) => ({ ...p, prismaId: p.prisma?.contatoId ?? null })),
      });

      // Conversas no meu número com cada telefone (a RLS só mostra as do dono do número).
      const conversas = new Map<string, ConversaDoContato>();
      const variantes = new Map<string, string>();
      for (const c of contatos) for (const t of c.telefones) for (const v of variantesDoTelefone(t)) variantes.set(v, t);
      if (numero && variantes.size) {
        const c = schema.whatsappChats;
        const linhas = await db
          .select({
            id: c.id,
            phone: c.phone,
            bloqueada: sql<boolean>`${c.blockedAt} IS NOT NULL`,
            // Com a tabela escrita: o Drizzle põe só "id" numa consulta de uma tabela, que dentro da
            // subconsulta seria o id da mensagem.
            emAndamento: sql<boolean>`EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = whatsapp_chats.id AND NOT m.from_me)`,
          })
          .from(c)
          .where(and(eq(c.numberId, numero.id), eq(c.isGroup, false), inArray(c.phone, [...variantes.keys()])))
          .orderBy(desc(c.lastMessageAt));
        for (const l of linhas) {
          const t = l.phone ? variantes.get(l.phone) : undefined;
          // Duas conversas do mesmo número (com e sem o 9): vale a mais recente.
          if (t && !conversas.has(t)) conversas.set(t, { chatId: l.id, telefone: t, emAndamento: Boolean(l.emAndamento), bloqueada: Boolean(l.bloqueada) });
        }
      }
      return {
        podeVer: true,
        noPrisma,
        contatos: contatos.map((c) => ({ ...c, conversa: c.telefones.map((t) => conversas.get(t)).find(Boolean) ?? null })),
        whatsapp: numero ? { numeroId: numero.id, conectado: numero.status === "conectado" } : null,
        email: modulos.includes("emails"),
      };
    });
  });
