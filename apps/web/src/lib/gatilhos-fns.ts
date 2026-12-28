import { randomUUID } from "node:crypto";

import { avisoDoGatilho, chaveDoGatilho, enderecoDoGatilho, MAX_CONVERSAS_DO_GATILHO, MAX_GATILHOS, roboDoGatilho, separarChaveDoEndereco, type RoboDoGatilho } from "@omni/core";
import { schema, withPerson } from "@omni/db";
import { chamarGatilho, cifrarChaveDoGatilho, decifrarChaveDoGatilho } from "@omni/integrations/gatilhos";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { asc, eq, notInArray, and, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Gatilhos de automação (0128; Meu perfil → API e automações): as conversas do WhatsApp que chamam o robô da
 * pessoa (webhook do Grok Bot ou do OpenBot) quando chega mensagem. A chave entra e nunca volta para a tela.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

function mestra(): string {
  const m = getEnv().GRAVACOES_CHAVE_MESTRA;
  if (!m || getEnv().GATILHOS_ENVIO === "desligado") throw new ErroParaTela("Os gatilhos ainda não foram ligados neste Omni. Fale com a administração.");
  return m;
}

export type Gatilho = {
  id: string;
  nome: string;
  url: string;
  ativo: boolean;
  incluirMinhas: boolean;
  conversas: string[];
  avisadoEm: string | null;
  erro: string | null;
};

export const listarGatilhos = createServerFn({ method: "GET" }).handler(async (): Promise<Gatilho[]> => {
  const personId = await pessoa();
  return withPerson(getPool(), personId, async (db) => {
    const g = await db.select().from(schema.whatsappGatilhos).orderBy(asc(schema.whatsappGatilhos.createdAt));
    const c = await db.select({ gatilho: schema.whatsappGatilhoConversas.gatilhoId, chat: schema.whatsappGatilhoConversas.chatId }).from(schema.whatsappGatilhoConversas).orderBy(asc(schema.whatsappGatilhoConversas.createdAt));
    return g.map((x) => ({
      id: x.id,
      nome: x.nome,
      url: x.url,
      ativo: x.ativo,
      incluirMinhas: x.incluirMinhas,
      conversas: c.filter((y) => y.gatilho === x.id).map((y) => y.chat),
      avisadoEm: x.avisadoEm?.toISOString() ?? null,
      erro: x.ultimoErro,
    }));
  });
});

/** Cria (sem id) ou altera. Ao alterar, a chave em branco mantém a que está guardada. */
export const salvarGatilho = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.uuid().optional(),
      nome: z.string().trim().min(2, "Dê um nome ao gatilho.").max(60, "O nome pode ter até 60 letras."),
      url: z.string().max(1000, "O endereço é longo demais."),
      chave: z.string().max(1000, "A chave é longa demais."),
      incluirMinhas: z.boolean(),
      ativo: z.boolean(),
      conversas: z.array(z.uuid()).min(1, "Escolha pelo menos uma conversa.").max(MAX_CONVERSAS_DO_GATILHO, `Escolha até ${MAX_CONVERSAS_DO_GATILHO} conversas.`),
    }),
  )
  .handler(async ({ data }): Promise<{ id: string }> => {
    const personId = await pessoa();
    const segredo = mestra();
    const colado = separarChaveDoEndereco(data.url);
    const url = enderecoDoGatilho(colado.url);
    if (!url) throw new ErroParaTela("Cole a URL do webhook da rotina: no Grok Bot, começa com https://api2.cursor.sh/; no OpenBot, com https://hooks.openbot.run/v1/webhooks/.");
    const digitada = colado.chave ?? data.chave.trim();
    const chave = digitada ? chaveDoGatilho(digitada) : null;
    if (digitada && !chave) throw new ErroParaTela("A chave não parece certa. Copie de novo na rotina.");
    if (chave?.startsWith("whsec_") && roboDoGatilho(url) === "OpenBot")
      throw new ErroParaTela('Este é o segredo de assinatura, não a chave. No OpenBot, embaixo dele, toque em "O remetente não consegue assinar?" e cole a URL com segredo no campo da URL.');
    if (!data.id && !chave) throw new ErroParaTela("Cole a chave do webhook.");
    const id = data.id ?? randomUUID();
    const conversas = [...new Set(data.conversas)];
    await withPerson(getPool(), personId, async (db) => {
      const g = schema.whatsappGatilhos;
      const gc = schema.whatsappGatilhoConversas;
      const [atual] = data.id ? await db.select({ url: g.url, ativo: g.ativo, incluirMinhas: g.incluirMinhas }).from(g).where(eq(g.id, id)) : [];
      if (data.id && !atual) throw new ErroParaTela("Este gatilho não existe mais.");
      // Endereço novo pede a chave de novo: a guardada é da outra rotina.
      if (atual && atual.url !== url && !chave) throw new ErroParaTela("O endereço mudou. Cole também a chave da nova rotina.");
      const minhas = await db
        .select({ id: schema.whatsappChats.id })
        .from(schema.whatsappChats)
        .where(and(sql`${schema.whatsappChats.id} = ANY(${`{${conversas.join(",")}}`}::uuid[])`, sql`app.ve_numero_whatsapp(${schema.whatsappChats.numberId})`));
      if (minhas.length !== conversas.length) throw new ErroParaTela("Só dá para escolher conversas do seu próprio número.");
      const valores = { nome: data.nome, url, ativo: data.ativo, incluirMinhas: data.incluirMinhas, falhas: 0, ultimoErro: null, tentarEm: null };
      if (atual) await db.update(g).set({ ...valores, ...(chave ? { chaveCifrada: cifrarChaveDoGatilho(chave, segredo, id) } : {}) }).where(eq(g.id, id));
      else {
        const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(g);
        if (n >= MAX_GATILHOS) throw new ErroParaTela(`Você já tem ${MAX_GATILHOS} gatilhos. Exclua um para criar outro.`);
        await db.insert(g).values({ ...valores, id, personId, chaveCifrada: cifrarChaveDoGatilho(chave!, segredo, id) });
      }
      await db.delete(gc).where(and(eq(gc.gatilhoId, id), notInArray(gc.chatId, conversas)));
      await db.insert(gc).values(conversas.map((chatId) => ({ gatilhoId: id, chatId }))).onConflictDoNothing();
      // Religado, ou passando a contar as minhas: vale daqui para a frente, sem avisar do que já passou.
      if (atual && ((!atual.ativo && data.ativo) || (!atual.incluirMinhas && data.incluirMinhas))) await db.update(gc).set({ avisadoAte: sql`now()` }).where(eq(gc.gatilhoId, id));
      await db.insert(schema.auditLog).values({ actorPersonId: personId, action: atual ? "gatilho.alterado" : "gatilho.criado", entityType: "whatsapp_gatilho", entityId: id, metadata: { conversas: conversas.length, ativo: data.ativo } });
    });
    return { id };
  });

export const excluirGatilho = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const fora = await db.delete(schema.whatsappGatilhos).where(eq(schema.whatsappGatilhos.id, data.id)).returning({ id: schema.whatsappGatilhos.id });
      if (fora.length) await db.insert(schema.auditLog).values({ actorPersonId: personId, action: "gatilho.excluido", entityType: "whatsapp_gatilho", entityId: data.id, metadata: {} });
    });
    return { ok: true as const };
  });

/** Chama o robô agora, com o evento "teste" (inicia a rotina de verdade). Em ensaio, não sai do Omni. */
export const testarGatilho = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }): Promise<{ enviado: boolean; robo: RoboDoGatilho }> => {
    const personId = await pessoa();
    const segredo = mestra();
    const [g] = await withPerson(getPool(), personId, (db) => db.select().from(schema.whatsappGatilhos).where(eq(schema.whatsappGatilhos.id, data.id)));
    const url = g && enderecoDoGatilho(g.url);
    if (!g || !url) throw new ErroParaTela("Este gatilho não existe mais.");
    if (getEnv().GATILHOS_ENVIO !== "real") return { enviado: false, robo: roboDoGatilho(url) };
    let chave: string;
    try {
      chave = decifrarChaveDoGatilho(g.chaveCifrada, segredo, g.id);
    } catch {
      throw new ErroParaTela("Não foi possível abrir a chave guardada. Edite o gatilho e cole a chave de novo.");
    }
    const r = await chamarGatilho(url, chave, avisoDoGatilho(randomUUID(), "teste", [], getEnv().APP_ORIGIN, new Date()));
    if (!r.ok) throw new ErroParaTela(r.erro);
    // Voltou a responder: o próximo aviso não espera o intervalo das falhas.
    await withPerson(getPool(), personId, (db) => db.update(schema.whatsappGatilhos).set({ falhas: 0, ultimoErro: null, tentarEm: null }).where(eq(schema.whatsappGatilhos.id, g.id)));
    return { enviado: true, robo: roboDoGatilho(url) };
  });
