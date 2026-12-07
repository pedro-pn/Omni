import { schema, withPerson } from "@omni/db";
import { WhatsAppError, type PrivacidadeWhatsApp } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { enderecoDoProxy } from "../server/email-imagem.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Meu perfil no WhatsApp, como no WhatsApp Web (30/11/2026): foto, nome, recado e, na conta
 * comercial, as ferramentas comerciais do perfil (descrição, endereço, e-mail, sites). Só do próprio
 * número; mudar só com WHATSAPP_ENVIO=real (em ensaio, só mostra). Cada mudança no audit_log.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

async function meuNumero(personId: string) {
  const [n] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ id: schema.whatsappNumbers.id, instancia: schema.whatsappNumbers.instanceName, telefone: schema.whatsappNumbers.phone, status: schema.whatsappNumbers.status })
      .from(schema.whatsappNumbers)
      .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), ne(schema.whatsappNumbers.status, "removido")))
      .orderBy(desc(sql`${schema.whatsappNumbers.status} = 'conectado'`))
      .limit(1),
  );
  if (!n || n.status !== "conectado" || !n.telefone) throw new ErroParaTela("Conecte o seu WhatsApp para ver e mudar o seu perfil.");
  const w = getWhatsApp();
  if (!w) throw new ErroParaTela("O WhatsApp ainda não foi configurado no Omni.");
  return { ...n, telefone: n.telefone, w: w.whatsapp };
}

export type MeuPerfilWhatsApp = {
  nome: string | null;
  recado: string | null;
  foto: string | null;
  comercial: { descricao: string | null; endereco: string | null; email: string | null; categoria: string | null; sites: string[] } | null;
  real: boolean;
};

export const meuPerfilWhatsApp = createServerFn({ method: "GET" }).handler(async (): Promise<MeuPerfilWhatsApp> => {
  const personId = await pessoa();
  const n = await meuNumero(personId);
  try {
    const [p, comercial] = await Promise.all([n.w.perfil(n.instancia, n.telefone), n.w.perfilComercial(n.instancia, n.telefone)]);
    // A foto vem num endereço do WhatsApp (pps.whatsapp.net): passa pelo proxy do Omni, porque a CSP
    // só libera imagens do próprio Omni (o <img> direto virava erro "csp img-src" e, com CSP_MODO=aplicar, não abria).
    const foto = p?.foto ? enderecoDoProxy(getEnv().AUTH_SECRET, p.foto) : null;
    return { nome: p?.nome ?? null, recado: p?.recado ?? null, foto, comercial, real: getEnv().WHATSAPP_ENVIO === "real" };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não respondeu agora. Tente de novo.");
    throw error;
  }
});

async function mudar<T>(personId: string, acao: string, fazer: (n: Awaited<ReturnType<typeof meuNumero>>) => Promise<T>, campos: string[] = []): Promise<T> {
  if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).");
  const n = await meuNumero(personId);
  let r: T;
  try {
    r = await fazer(n);
  } catch (error) {
    if (error instanceof ErroParaTela) throw error;
    if (error instanceof WhatsAppError) {
      if (error.code === "texto_invalido" || error.code === "arquivo_invalido") throw new ErroParaTela(error.message);
      if (error.code === "dados_invalidos") throw new ErroParaTela("Confira o e-mail e os sites (comece com https://).");
      if (error.status === 501) throw new ErroParaTela("O perfil comercial só existe em conta do WhatsApp Business.");
      throw new ErroParaTela("O WhatsApp não aceitou agora. Tente de novo.");
    }
    throw error;
  }
  await withPerson(getPool(), personId, (db) =>
    db.insert(schema.auditLog).values({ actorPersonId: personId, action: acao, entityType: "whatsapp_number", entityId: n.id, metadata: { campos } }),
  );
  return r;
}

export const salvarMeuPerfil = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        nome: z.string().trim().min(1, "Escreva o nome.").max(25, "Nome com até 25 caracteres.").optional(),
        recado: z.string().max(139, "Recado com até 139 caracteres.").optional(),
      })
      .refine((d) => d.nome !== undefined || d.recado !== undefined, "Nada para mudar."),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await mudar(
      personId,
      "whatsapp.perfil_editado",
      async (n) => {
        if (data.nome !== undefined) await n.w.mudarMeuNome(n.instancia, data.nome);
        if (data.recado !== undefined) await n.w.mudarMeuRecado(n.instancia, data.recado);
      },
      [data.nome !== undefined ? "nome" : "", data.recado !== undefined ? "recado" : ""].filter(Boolean),
    );
    return { ok: true };
  });

export const fotoDoMeuPerfil = createServerFn({ method: "POST" })
  .validator(z.object({ imagem: z.string().max(7_000_000, "Imagem de até 5 MB.").regex(/^[A-Za-z0-9+/]+=*$/, "Imagem inválida.").nullable() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    if (data.imagem === null) {
      await mudar(personId, "whatsapp.perfil_foto_tirada", (n) => n.w.tirarMinhaFoto(n.instancia));
      return { ok: true };
    }
    const imagem = Buffer.from(data.imagem, "base64");
    const jpeg = imagem[0] === 0xff && imagem[1] === 0xd8;
    const png = imagem.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (!jpeg && !png) throw new ErroParaTela("Use uma imagem JPG ou PNG.");
    await mudar(personId, "whatsapp.perfil_foto", (n) => n.w.mudarMinhaFoto(n.instancia, imagem));
    return { ok: true };
  });

/** Privacidade da conta (Configurações → Privacidade do WhatsApp). */
export const minhaPrivacidade = createServerFn({ method: "GET" }).handler(async (): Promise<{ privacidade: PrivacidadeWhatsApp | null; real: boolean }> => {
  const personId = await pessoa();
  const n = await meuNumero(personId);
  const ponte = getPonteDeAcoes();
  // Sem a ponte de ações (desenvolvimento), a seção não aparece.
  if (!ponte) return { privacidade: null, real: false };
  try {
    return { privacidade: await ponte.privacidade(n.telefone), real: getEnv().WHATSAPP_ENVIO === "real" };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não respondeu agora. Tente de novo.");
    throw error;
  }
});

const VALORES = {
  last: ["all", "contacts", "none"],
  online: ["all", "match_last_seen"],
  profile: ["all", "contacts", "none"],
  status: ["all", "contacts", "none"],
  readreceipts: ["all", "none"],
  groupadd: ["all", "contacts"],
} as const;

export const mudarPrivacidade = createServerFn({ method: "POST" })
  .validator(
    z.union([
      z.object({ campo: z.enum(["last", "online", "profile", "status", "readreceipts", "groupadd"]), valor: z.string().max(40) }),
      z.object({ campo: z.literal("temporarias"), valor: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(7776000)]) }),
    ]),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    if (data.campo !== "temporarias" && !(VALORES[data.campo] as readonly string[]).includes(data.valor)) throw new ErroParaTela("Escolha uma das opções.");
    const ponte = getPonteDeAcoes();
    if (!ponte) throw new ErroParaTela("A privacidade ainda não pode ser mudada por este Omni.");
    await mudar(personId, "whatsapp.privacidade", (n) => ponte.mudarPrivacidade(n.telefone, data.campo, data.valor), [data.campo]);
    return { ok: true };
  });

export const salvarPerfilComercial = createServerFn({ method: "POST" })
  .validator(
    z.object({
      descricao: z.string().max(512, "Descrição com até 512 caracteres.").optional(),
      endereco: z.string().max(256, "Endereço com até 256 caracteres.").optional(),
      email: z.union([z.literal(""), z.email("E-mail inválido.")]).optional(),
      sites: z.array(z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "Site inválido (comece com https://)." })])).max(2).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const ponte = getPonteDeAcoes();
    if (!ponte) throw new ErroParaTela("O perfil comercial ainda não pode ser mudado por este Omni.");
    await mudar(
      personId,
      "whatsapp.perfil_comercial",
      (n) =>
        ponte.perfilComercial(n.telefone, {
          descricao: data.descricao,
          endereco: data.endereco,
          email: data.email || undefined,
          sites: (data.sites ?? []).filter(Boolean),
        }),
      Object.keys(data),
    );
    return { ok: true };
  });
