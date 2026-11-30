import { createHash } from "node:crypto";

import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { enviarPeloWhatsApp } from "../server/whatsapp-envio.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Figurinhas, como no WhatsApp Web (30/11/2026): as minhas (criadas de uma imagem ou guardadas de
 * uma figurinha recebida; 0095, só a pessoa vê), as recentes (recebidas e enviadas nas minhas
 * conversas) e as favoritas do celular (app state, pela ponte). Enviar passa pelo mesmo caminho das
 * mensagens (limite, registro, ensaio/real).
 */

const MAX_FIGURINHAS = 300;
const MAX_BYTES = 1024 * 1024;

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

/** O número conectado da pessoa (para a ponte e para baixar figurinhas recebidas). */
async function meuNumero(personId: string) {
  const [n] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ instancia: schema.whatsappNumbers.instanceName, telefone: schema.whatsappNumbers.phone, status: schema.whatsappNumbers.status })
      .from(schema.whatsappNumbers)
      .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), ne(schema.whatsappNumbers.status, "removido")))
      .orderBy(desc(sql`${schema.whatsappNumbers.status} = 'conectado'`))
      .limit(1),
  );
  return n && n.status === "conectado" && n.telefone ? { instancia: n.instancia, telefone: n.telefone } : null;
}

/** Tipo pela assinatura do arquivo (WebP, PNG ou JPEG). */
export function tipoDaImagem(b: Buffer): "image/webp" | "image/png" | "image/jpeg" | null {
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  return null;
}

export type Figurinhas = {
  minhas: Array<{ id: string }>;
  recentes: Array<{ mensagemId: string }>;
  celular: { disponivel: boolean; figurinhas: Array<{ id: string; animada: boolean }> };
};

export const minhasFigurinhas = createServerFn({ method: "GET" }).handler(async (): Promise<Figurinhas> => {
  const personId = await pessoa();
  const { minhas, recentes } = await withPerson(getPool(), personId, async (db) => {
    const minhas = await db
      .select({ id: schema.whatsappFigurinhas.id })
      .from(schema.whatsappFigurinhas)
      .where(eq(schema.whatsappFigurinhas.personId, personId))
      .orderBy(desc(schema.whatsappFigurinhas.createdAt))
      .limit(MAX_FIGURINHAS);
    // Recentes: as figurinhas das conversas dos meus números (as últimas 60).
    const recentes = await db
      .select({ mensagemId: schema.whatsappMessages.id })
      .from(schema.whatsappMessages)
      .innerJoin(schema.whatsappChats, eq(schema.whatsappChats.id, schema.whatsappMessages.chatId))
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      // As animadas do WhatsApp (Lottie) ficam de fora: o Omni ainda não as manda.
      .where(and(eq(schema.whatsappMessages.kind, "figurinha"), eq(schema.whatsappNumbers.ownerPersonId, personId), sql`${schema.whatsappMessages.deletedAt} IS NULL`, sql`NOT coalesce(${schema.whatsappMessages.detail} ? 'lottie', false)`))
      .orderBy(desc(schema.whatsappMessages.sentAt))
      .limit(60);
    return { minhas, recentes };
  });
  const celular: Figurinhas["celular"] = { disponivel: false, figurinhas: [] };
  const ponte = getPonteDeAcoes();
  const n = ponte ? await meuNumero(personId) : null;
  if (ponte && n) {
    try {
      celular.figurinhas = (await ponte.figurinhas(n.telefone)).filter((f) => !f.animada).map(({ id, animada }) => ({ id, animada }));
      celular.disponivel = true;
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
    }
  }
  return { minhas, recentes, celular };
});

/** Bytes de uma figurinha recebida (a mensagem que a pessoa vê, pelo número dela). */
async function daMensagem(personId: string, mensagemId: string): Promise<{ conteudo: Buffer; mimetype: string }> {
  const [m] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ waId: schema.whatsappMessages.waId, tipo: schema.whatsappMessages.kind, instancia: schema.whatsappNumbers.instanceName })
      .from(schema.whatsappMessages)
      .innerJoin(schema.whatsappChats, eq(schema.whatsappChats.id, schema.whatsappMessages.chatId))
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      .where(eq(schema.whatsappMessages.id, mensagemId)),
  );
  if (!m || m.tipo !== "figurinha") throw new ErroParaTela("Figurinha não encontrada.");
  const w = getWhatsApp();
  if (!w) throw new ErroParaTela("O WhatsApp ainda não foi configurado no Omni.");
  try {
    const r = await w.whatsapp.midia(m.instancia, m.waId);
    if (r.conteudo.length > MAX_BYTES) throw new ErroParaTela("Figurinha grande demais (até 1 MB).");
    return { conteudo: r.conteudo, mimetype: tipoDaImagem(r.conteudo) ?? "image/webp" };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não entregou a figurinha agora. Tente de novo.");
    throw error;
  }
}

async function doCelular(personId: string, id: string): Promise<{ conteudo: Buffer; mimetype: string }> {
  const ponte = getPonteDeAcoes();
  const n = await meuNumero(personId);
  if (!ponte || !n) throw new ErroParaTela("Conecte o seu WhatsApp para usar as figurinhas do celular.");
  try {
    const f = await ponte.figurinha(n.telefone, id);
    const tipo = tipoDaImagem(f.conteudo);
    if (!tipo) throw new ErroParaTela("Esta figurinha (animada) ainda não pode ser enviada pelo Omni.");
    return { conteudo: f.conteudo, mimetype: tipo };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O celular não entregou a figurinha agora. Tente de novo.");
    throw error;
  }
}

const IMAGEM = z.string().max(1_400_000, "Imagem de até 1 MB.").regex(/^[A-Za-z0-9+/]+=*$/, "Imagem inválida.");

/** Guarda nas minhas figurinhas: uma imagem (PNG, JPEG ou WebP até 1 MB) ou uma figurinha recebida. */
export const guardarFigurinha = createServerFn({ method: "POST" })
  .validator(z.union([z.object({ imagem: IMAGEM }), z.object({ mensagemId: z.uuid() }), z.object({ doCelular: z.string().regex(/^[A-Za-z0-9+/=_-]{4,120}$/) })]))
  .handler(async ({ data }): Promise<{ id: string }> => {
    const personId = await pessoa();
    const { conteudo, mimetype } =
      "imagem" in data
        ? (() => {
            const b = Buffer.from(data.imagem, "base64");
            const t = tipoDaImagem(b);
            if (!t || b.length > MAX_BYTES) throw new ErroParaTela("Use uma imagem PNG, JPG ou WebP de até 1 MB.");
            return { conteudo: b, mimetype: t };
          })()
        : "mensagemId" in data
          ? await daMensagem(personId, data.mensagemId)
          : await doCelular(personId, data.doCelular);
    const sha256 = createHash("sha256").update(conteudo).digest();
    return withPerson(getPool(), personId, async (db) => {
      const [contagem] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.whatsappFigurinhas).where(eq(schema.whatsappFigurinhas.personId, personId));
      if ((contagem?.n ?? 0) >= MAX_FIGURINHAS) throw new ErroParaTela(`Você já tem ${MAX_FIGURINHAS} figurinhas. Apague alguma para guardar outra.`);
      const [nova] = await db
        .insert(schema.whatsappFigurinhas)
        .values({ personId, imagem: conteudo, mimetype, sha256 })
        .onConflictDoNothing()
        .returning({ id: schema.whatsappFigurinhas.id });
      if (nova) return nova;
      // Já guardada (mesma imagem): devolve a que existe.
      const [ja] = await db
        .select({ id: schema.whatsappFigurinhas.id })
        .from(schema.whatsappFigurinhas)
        .where(and(eq(schema.whatsappFigurinhas.personId, personId), eq(schema.whatsappFigurinhas.sha256, sha256)));
      return ja!;
    });
  });

export const apagarFigurinha = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, (db) => db.delete(schema.whatsappFigurinhas).where(eq(schema.whatsappFigurinhas.id, data.id)));
    return { ok: true };
  });

/** Manda uma figurinha na conversa (minha, recente ou do celular). */
export const enviarFigurinha = createServerFn({ method: "POST" })
  .validator(
    z.object({
      chatId: z.uuid(),
      origem: z.discriminatedUnion("tipo", [
        z.object({ tipo: z.literal("minha"), id: z.uuid() }),
        z.object({ tipo: z.literal("mensagem"), id: z.uuid() }),
        z.object({ tipo: z.literal("celular"), id: z.string().regex(/^[A-Za-z0-9+/=_-]{4,120}$/) }),
      ]),
    }),
  )
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    let figurinha: { conteudo: Buffer; mimetype: string };
    if (data.origem.tipo === "minha") {
      const id = data.origem.id;
      const [f] = await withPerson(getPool(), personId, (db) =>
        db.select({ imagem: schema.whatsappFigurinhas.imagem, mimetype: schema.whatsappFigurinhas.mimetype }).from(schema.whatsappFigurinhas).where(eq(schema.whatsappFigurinhas.id, id)),
      );
      if (!f) throw new ErroParaTela("Figurinha não encontrada.");
      figurinha = { conteudo: f.imagem, mimetype: f.mimetype };
    } else figurinha = data.origem.tipo === "mensagem" ? await daMensagem(personId, data.origem.id) : await doCelular(personId, data.origem.id);
    return enviarPeloWhatsApp(personId, data.chatId, "", { conteudo: figurinha.conteudo, mimetype: figurinha.mimetype, nome: "figurinha.webp", figurinha: true });
  });
