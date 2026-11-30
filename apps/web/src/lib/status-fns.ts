import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes } from "../server/whatsapp.ts";
import { meuNumeroConectado } from "../server/whatsapp-presenca.ts";
import { ErroParaTela } from "./erros.ts";
import { montarAgenda, nomeDoAutor } from "./nomes-whatsapp.ts";

/**
 * Status do WhatsApp no Omni (30/11/2026), como no WhatsApp Web: os dos contatos (das últimas 24 h,
 * agrupados por pessoa, os não vistos primeiro) e os meus. Só o dono do número (0101). Ver marca
 * como visto no Omni e, com o envio real, avisa quem postou (a privacidade da conta vale).
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

export type StatusNaTela = { id: string; tipo: "texto" | "imagem" | "video" | "audio" | "outro"; texto: string | null; fundo: string | null; em: string; visto: boolean };
export type StatusDeAlguem = { chave: string; nome: string; meu: boolean; status: StatusNaTela[]; ultimaEm: string; naoVistos: number };

export const statusDoWhatsApp = createServerFn({ method: "GET" }).handler(async (): Promise<{ meus: StatusDeAlguem | null; contatos: StatusDeAlguem[]; real: boolean }> => {
  const personId = await pessoa();
  const st = schema.whatsappStatuses;
  const { linhas, agenda } = await withPerson(getPool(), personId, async (db) => {
    const linhas = await db.select().from(st).where(gt(st.expiresAt, new Date())).orderBy(asc(st.postedAt)).limit(2000);
    const numeros = [...new Set(linhas.map((l) => l.numberId))];
    const contatos = numeros.length ? await db.select().from(schema.whatsappContacts).where(inArray(schema.whatsappContacts.numberId, numeros)) : [];
    return { linhas, agenda: contatos.length ? montarAgenda(contatos) : null };
  });
  const porAutor = new Map<string, StatusDeAlguem>();
  for (const l of linhas) {
    const chave = l.fromMe ? "eu" : l.authorJid!;
    const n = l.fromMe ? null : nomeDoAutor(l.authorJid, l.authorName, agenda);
    const g = porAutor.get(chave) ?? { chave, nome: l.fromMe ? "Meu status" : (n?.perfil ?? n?.autor ?? "Contato"), meu: l.fromMe, status: [], ultimaEm: "", naoVistos: 0 };
    g.status.push({ id: l.id, tipo: l.kind, texto: l.body, fundo: l.background, em: l.postedAt.toISOString(), visto: Boolean(l.seenAt) || l.fromMe });
    g.ultimaEm = l.postedAt.toISOString();
    if (!l.seenAt && !l.fromMe) g.naoVistos += 1;
    porAutor.set(chave, g);
  }
  const contatos = [...porAutor.values()].filter((g) => !g.meu).sort((a, b) => Number(b.naoVistos > 0) - Number(a.naoVistos > 0) || b.ultimaEm.localeCompare(a.ultimaEm));
  return { meus: porAutor.get("eu") ?? null, contatos, real: getEnv().WHATSAPP_ENVIO === "real" };
});

/** Viu: marca no Omni e, com o envio real, avisa quem postou (como o WhatsApp). */
export const marcarStatusVisto = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.uuid()).min(1).max(50) }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const st = schema.whatsappStatuses;
    const vistos = await withPerson(getPool(), personId, (db) =>
      db
        .update(st)
        .set({ seenAt: new Date() })
        .where(and(inArray(st.id, data.ids), eq(st.fromMe, false)))
        .returning({ waId: st.waId, autor: st.authorJid }),
    );
    const ponte = getPonteDeAcoes();
    if (vistos.length && ponte && getEnv().WHATSAPP_ENVIO === "real") {
      const n = await meuNumeroConectado(personId);
      if (n) {
        await ponte.ler(n.telefone, "status@broadcast", vistos.map((v) => ({ id: v.waId, participante: v.autor }))).catch((error: unknown) => {
          if (!(error instanceof WhatsAppError)) throw error;
        });
      }
    }
    return { ok: true };
  });
