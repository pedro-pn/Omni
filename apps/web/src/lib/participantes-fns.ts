import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { lerParticipantes, type ParticipantesDaMissao } from "../server/participantes.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";

export type { Participante, ParticipantesDaMissao } from "../server/participantes.ts";

/**
 * Participantes da missão (INSTRUCOES §6.7): quem aparece nos e-mails da missão
 * (só para quem vê os e-mails: app.ve_emails) e nos grupos do WhatsApp ligados a
 * ela (quem vê o Interno), com o que a equipe completou à mão (migration 0042).
 * A lista em si é só para quem vê o Interno da missão; a leitura fica em
 * `server/participantes.ts` (também usada pela aba Contatos).
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

export const participantesDaMissao = createServerFn({ method: "GET" })
  .validator(z.object({ missionId: z.uuid() }))
  .handler(async ({ data }): Promise<ParticipantesDaMissao> => lerParticipantes(await pessoa(), data.missionId));

/** Completar à mão (nome, cargo, empresa, lado) ou tirar da lista ("não é participante"). */
export const completarParticipante = createServerFn({ method: "POST" })
  .validator(
    z.object({
      missionId: z.uuid(),
      chave: z.string().regex(/^(email|wa):.{3,200}$/),
      nome: z.string().trim().max(120).nullable(),
      cargo: z.string().trim().max(120).nullable(),
      empresa: z.string().trim().max(120).nullable(),
      lado: z.enum(["cliente", "filtrovali", "terceiro"]).nullable(),
      oculto: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const valores = {
      nome: data.nome || null,
      cargo: data.cargo || null,
      empresa: data.empresa || null,
      lado: data.lado,
      oculto: data.oculto,
      updatedBy: personId,
      updatedAt: new Date(),
    };
    try {
      await withPerson(getPool(), personId, (db) =>
        db
          .insert(schema.missionParticipantNotes)
          .values({ missionId: data.missionId, chave: data.chave, ...valores })
          .onConflictDoUpdate({ target: [schema.missionParticipantNotes.missionId, schema.missionParticipantNotes.chave], set: valores }),
      );
    } catch {
      throw new ErroParaTela("Só quem vê o Interno da missão pode completar os participantes.");
    }
    return { ok: true };
  });
