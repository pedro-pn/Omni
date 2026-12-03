import { schema, withPerson, type Db } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";
import { desenhosDoSetor, fundoPadrao, fundoPermitido, lerFundo, type DesenhoDeSetor } from "./fundos.ts";

/**
 * Plano de fundo das conversas de cada pessoa (0061, 0113): geral e por conversa. Vale em todos os
 * aparelhos dela. Regras em lib/fundos.ts; a imagem própria chega por /api/whatsapp/fundo.
 */

export type MeusFundos = {
  geral: string | null;
  conversas: Record<string, string>;
  /** O fundo de quem não escolheu: o do setor, ou Pontos. */
  padrao: string;
  /** Desenhos de setor que a pessoa pode usar. */
  setores: DesenhoDeSetor[];
};

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

async function perfisDe(db: Db, personId: string): Promise<string[]> {
  const linhas = await db.select({ perfil: schema.personProfiles.profile }).from(schema.personProfiles).where(eq(schema.personProfiles.personId, personId));
  return linhas.map((l) => l.perfil);
}

export const meusFundos = createServerFn({ method: "GET" }).handler(async (): Promise<MeusFundos> => {
  const personId = await pessoa();
  return withPerson(getPool(), personId, async (db) => {
    const perfis = await perfisDe(db, personId);
    const linhas = await db.select({ chatId: schema.whatsappFundos.chatId, fundo: schema.whatsappFundos.fundo }).from(schema.whatsappFundos);
    // Desenho de um setor que a pessoa deixou de ter: como se não houvesse fundo escolhido.
    const validas = linhas.filter((l) => fundoPermitido(l.fundo, perfis));
    return {
      geral: validas.find((l) => l.chatId === null)?.fundo ?? null,
      conversas: Object.fromEntries(validas.filter((l) => l.chatId).map((l) => [l.chatId!, l.fundo])),
      padrao: fundoPadrao(perfis),
      setores: desenhosDoSetor(perfis),
    };
  });
});

/** Só desenho (a imagem chega pela rota de envio). */
const DESENHO = z.string().refine((f) => lerFundo(f)?.tipo === "desenho", "Plano de fundo inválido.");

/**
 * Grava (ou tira, com `fundo` nulo) o plano de fundo geral (`chatId` nulo) ou de uma conversa. O
 * geral igual ao padrão da pessoa não é gravado: segue o padrão se o perfil mudar.
 */
export const salvarFundo = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid().nullable(), fundo: DESENHO.nullable() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const f = schema.whatsappFundos;
    await withPerson(getPool(), personId, async (db) => {
      const perfis = await perfisDe(db, personId);
      if (data.fundo && !fundoPermitido(data.fundo, perfis)) throw new ErroParaTela("Este desenho é de outro setor.");
      const fundo = !data.chatId && data.fundo === fundoPadrao(perfis) ? null : data.fundo;
      await db.delete(f).where(and(eq(f.personId, personId), data.chatId ? eq(f.chatId, data.chatId) : isNull(f.chatId)));
      if (fundo) await db.insert(f).values({ personId, chatId: data.chatId, fundo });
    }).catch((error: unknown) => {
      if (error instanceof ErroParaTela) throw error;
      if (data.chatId) throw new ErroParaTela("Não foi possível mudar o fundo desta conversa.");
      throw error;
    });
    return { ok: true };
  });

/**
 * "Aplicar em todos os chats": o fundo desta conversa (o dela, ou o geral que ela já segue) passa
 * a ser o geral e as outras conversas deixam o fundo próprio. A imagem própria vai junto.
 */
export const aplicarFundoEmTodos = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const f = schema.whatsappFundos;
    await withPerson(getPool(), personId, async (db) => {
      const perfis = await perfisDe(db, personId);
      const [propria] = await db.select({ fundo: f.fundo, imagemId: f.imagemId }).from(f).where(and(eq(f.personId, personId), eq(f.chatId, data.chatId)));
      if (propria && fundoPermitido(propria.fundo, perfis)) {
        const [geral] = await db.select({ id: f.id }).from(f).where(and(eq(f.personId, personId), isNull(f.chatId)));
        // O geral muda antes de as conversas saírem: a imagem continua usada e não é apagada.
        if (!propria.imagemId && propria.fundo === fundoPadrao(perfis)) {
          if (geral) await db.delete(f).where(eq(f.id, geral.id));
        } else if (geral) {
          await db.update(f).set({ fundo: propria.fundo, imagemId: propria.imagemId, updatedAt: new Date() }).where(eq(f.id, geral.id));
        } else {
          await db.insert(f).values({ personId, chatId: null, fundo: propria.fundo, imagemId: propria.imagemId });
        }
      }
      await db.delete(f).where(and(eq(f.personId, personId), isNotNull(f.chatId)));
    });
    return { ok: true };
  });
