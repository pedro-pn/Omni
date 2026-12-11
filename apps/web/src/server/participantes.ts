import { detectarParticipantes, type LadoParticipante, type OrigemParticipante } from "@omni/core";
import { schema, withPerson } from "@omni/db";
import { and, eq, isNotNull, sql } from "drizzle-orm";

import { getPool } from "./db.ts";

/**
 * Participantes da missão (INSTRUCOES §6.7): quem aparece nos e-mails da missão
 * (só para quem vê os e-mails: app.ve_emails) e nos grupos do WhatsApp ligados a
 * ela (quem vê o Interno), com o que a equipe completou à mão (migration 0042).
 * A lista em si é só para quem vê o Interno da missão. Lida pela seção
 * Participantes do Resumo e pela aba Contatos (contatos do cliente, 0120).
 */

export type Participante = {
  chave: string;
  nome: string | null;
  cargo: string | null;
  empresa: string | null;
  email: string | null;
  telefone: string | null;
  lado: LadoParticipante;
  setor: boolean;
  origens: OrigemParticipante[];
  vezes: number;
  ultimaVez: string;
  oculto: boolean;
  completadoPor: string | null;
  /** Cargo/empresa vieram da assinatura do e-mail (IA), não de alguém da equipe. */
  pelaAssinatura: boolean;
  /** Enviado ao Prisma como participante do cliente (0047). */
  prisma: { contatoId: string; em: string } | null;
};

export type ParticipantesDaMissao = { podeVer: boolean; incluiEmails: boolean; participantes: Participante[] };

export async function lerParticipantes(personId: string, missionId: string): Promise<ParticipantesDaMissao> {
  return withPerson(getPool(), personId, async (db) => {
    const [acesso] = (
      await db.execute<{ interno: boolean; emails: boolean }>(sql`SELECT app.ve_interno(${missionId}::uuid, ${personId}::uuid) AS interno, app.ve_emails() AS emails`)
    ).rows;
    if (!acesso?.interno) return { podeVer: false, incluiEmails: false, participantes: [] };
    const [emails, whatsapp, dominios, telefones, notas, assinaturas] = await Promise.all([
      acesso.emails
        ? db
            .execute<{ from_name: string | null; from_address: string | null; to_recipients: { nome: string | null; endereco: string }[]; cc_recipients: { nome: string | null; endereco: string }[]; received_at: string | Date | null }>(
              sql`SELECT from_name, from_address, to_recipients, cc_recipients, received_at FROM app.emails_da_missao(${missionId}::uuid)`,
            )
            .then((r) => r.rows)
        : Promise.resolve([]),
      // Agregado no banco: uma linha por autor e nome (a RLS só deixa os grupos que a pessoa lê).
      db
        .execute<{ jid: string | null; nome: string | null; em: string | Date; vezes: number }>(sql`
          SELECT m.author_jid AS jid, m.author_name AS nome, max(m.sent_at) AS em, count(*)::int AS vezes
            FROM whatsapp_messages m
            JOIN whatsapp_chats c ON c.id = m.chat_id AND c.is_group
            JOIN whatsapp_chat_missions l ON l.chat_id = c.id AND l.mission_id = ${missionId}::uuid
           WHERE NOT m.from_me AND m.author_jid IS NOT NULL
           GROUP BY 1, 2`)
        .then((r) => r.rows),
      // A tela não lê as tabelas do Prisma: só os domínios, pela função (0043).
      db
        .execute<{ d: string[] | null }>(sql`SELECT app.dominios_do_cliente(${missionId}::uuid) AS d`)
        .then((r) => r.rows[0]?.d ?? []),
      db
        .select({ telefone: schema.people.phone })
        .from(schema.people)
        .where(and(eq(schema.people.active, true), isNotNull(schema.people.phone)))
        .then((r) => r.map((x) => x.telefone!)),
      db
        .select({ n: schema.missionParticipantNotes, por: schema.people.displayName })
        .from(schema.missionParticipantNotes)
        .leftJoin(schema.people, eq(schema.people.id, schema.missionParticipantNotes.updatedBy))
        .where(eq(schema.missionParticipantNotes.missionId, missionId)),
      // Assinaturas lidas pela IA (0044): só com acesso aos e-mails.
      acesso.emails
        ? db
            .execute<{ endereco: string; nome: string | null; cargo: string | null; empresa: string | null; telefone: string | null }>(
              sql`SELECT * FROM app.assinaturas_da_missao(${missionId}::uuid)`,
            )
            .then((r) => r.rows)
        : Promise.resolve([]),
    ]);
    const assinaturaDe = new Map(assinaturas.map((a) => [`email:${a.endereco}`, a]));
    const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : new Date(0).toISOString());
    const detectados = detectarParticipantes({
      dominiosCliente: dominios,
      telefonesFiltrovali: telefones,
      emails: emails.map((e) => ({ de: { nome: e.from_name, endereco: e.from_address }, para: e.to_recipients ?? [], cc: e.cc_recipients ?? [], em: iso(e.received_at) })),
      whatsapp: whatsapp.map((w) => ({ jid: w.jid, nome: w.nome, em: iso(w.em), vezes: w.vezes })),
    });
    const porChave = new Map(notas.map((x) => [x.n.chave, x]));
    return {
      podeVer: true,
      incluiEmails: Boolean(acesso.emails),
      participantes: detectados.map((p) => {
        const nota = porChave.get(p.chave);
        const a = assinaturaDe.get(p.chave);
        // O que a equipe completou vale mais que a assinatura; a assinatura, mais que o cabeçalho.
        const cargo = nota?.n.cargo ?? a?.cargo ?? null;
        const empresa = nota?.n.empresa ?? a?.empresa ?? null;
        return {
          ...p,
          nome: nota?.n.nome ?? a?.nome ?? p.nome,
          telefone: p.telefone ?? a?.telefone ?? null,
          cargo,
          empresa,
          prisma: nota?.n.prismaContactId ? { contatoId: nota.n.prismaContactId, em: (nota.n.prismaVinculadoEm ?? nota.n.updatedAt).toISOString() } : null,
          pelaAssinatura: Boolean(a && ((!nota?.n.cargo && a.cargo) || (!nota?.n.empresa && a.empresa))),
          lado: nota?.n.lado ?? p.lado,
          oculto: nota?.n.oculto ?? false,
          completadoPor: nota?.por ?? null,
        };
      }),
    };
  });
}
