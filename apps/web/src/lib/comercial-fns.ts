import { schema, withPerson } from "@omni/db";
import { WhatsAppError, type ContaComercial } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { enderecoDoProxy } from "../server/email-imagem.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { conversaDoDono, meuNumeroConectado } from "../server/whatsapp-presenca.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * WhatsApp Business no Omni (30/11/2026): etiquetas nas conversas, respostas rápidas ("/" na caixa)
 * e o catálogo (só ver). Etiquetas e respostas são da conta do número (app state do WhatsApp, pela
 * ponte, só do dono); mudar, só com o envio real. O catálogo vem pela Evolution.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

export type ContaComercialNaTela = {
  disponivel: boolean;
  real: boolean;
  etiquetas: ContaComercial["etiquetas"];
  /** Conversa (id do Omni) → ids das etiquetas. */
  porConversa: Record<string, string[]>;
  respostas: ContaComercial["respostas"];
};

export const contaComercial = createServerFn({ method: "GET" }).handler(async (): Promise<ContaComercialNaTela> => {
  const personId = await pessoa();
  const vazia: ContaComercialNaTela = { disponivel: false, real: getEnv().WHATSAPP_ENVIO === "real", etiquetas: [], porConversa: {}, respostas: [] };
  const ponte = getPonteDeAcoes();
  const n = ponte ? await meuNumeroConectado(personId) : null;
  if (!ponte || !n) return vazia;
  let c: ContaComercial;
  try {
    c = await ponte.comercial(n.telefone);
  } catch (error) {
    if (error instanceof WhatsAppError) return vazia;
    throw error;
  }
  // As conversas do número da pessoa pelo JID (ou @lid) que o WhatsApp guarda na etiqueta.
  const jids = Object.keys(c.porConversa);
  const porConversa: Record<string, string[]> = {};
  if (jids.length) {
    const chats = await withPerson(getPool(), personId, (db) =>
      db
        .select({ id: schema.whatsappChats.id, jid: schema.whatsappChats.jid, lid: schema.whatsappChats.lid })
        .from(schema.whatsappChats)
        .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
        .where(and(eq(schema.whatsappNumbers.ownerPersonId, personId), or(inArray(schema.whatsappChats.jid, jids), inArray(schema.whatsappChats.lid, jids)))),
    );
    for (const ch of chats) porConversa[ch.id] = [...new Set([...(c.porConversa[ch.jid] ?? []), ...(ch.lid ? (c.porConversa[ch.lid] ?? []) : [])])];
  }
  return { disponivel: true, real: vazia.real, etiquetas: c.etiquetas, porConversa, respostas: c.respostas };
});

/** Muda a conta do WhatsApp (envio real, ponte, número conectado da pessoa); o erro vira mensagem. */
async function naConta<T>(personId: string, acao: string, fazer: (ponte: NonNullable<ReturnType<typeof getPonteDeAcoes>>, telefone: string) => Promise<T>, metadata: Record<string, unknown> = {}): Promise<T> {
  if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).");
  const ponte = getPonteDeAcoes();
  const n = ponte ? await meuNumeroConectado(personId) : null;
  if (!ponte || !n) throw new ErroParaTela("Conecte o seu WhatsApp para usar as ferramentas comerciais.");
  let r: T;
  try {
    r = await fazer(ponte, n.telefone);
  } catch (error) {
    if (error instanceof ErroParaTela) throw error;
    if (error instanceof WhatsAppError) {
      if (error.code === "colecao_fora_de_sincronia") throw new ErroParaTela("O WhatsApp ainda está sincronizando. Tente de novo em alguns minutos.");
      throw new ErroParaTela("O WhatsApp não aceitou agora. Tente de novo.");
    }
    throw error;
  }
  await withPerson(getPool(), personId, (db) => db.insert(schema.auditLog).values({ actorPersonId: personId, action: acao, entityType: "whatsapp_number", metadata }));
  return r;
}

export const etiquetarConversa = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), etiqueta: z.string().regex(/^\d{1,10}$/), marcar: z.boolean() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const alvo = await conversaDoDono(personId, data.chatId);
    if (!alvo) throw new ErroParaTela("Só quem responde por este número etiqueta a conversa.");
    await naConta(personId, data.marcar ? "whatsapp.etiqueta_posta" : "whatsapp.etiqueta_tirada", (p) => p.etiquetar(alvo.telefone, alvo.jid, data.etiqueta, data.marcar), { etiqueta: data.etiqueta });
    return { ok: true };
  });

export const criarEtiqueta = createServerFn({ method: "POST" })
  .validator(z.object({ nome: z.string().trim().min(1, "Escreva o nome.").max(60, "Nome com até 60 caracteres."), cor: z.number().int().min(0).max(19) }))
  .handler(async ({ data }): Promise<{ id: string }> => {
    const personId = await pessoa();
    return naConta(personId, "whatsapp.etiqueta_criada", (p, t) => p.criarEtiqueta(t, data.nome, data.cor));
  });

export const salvarRespostaRapida = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().regex(/^\d{1,13}$/).nullable(),
      atalho: z.string().trim().regex(/^\/?[\p{L}\p{N}_-]{1,25}$/u, "Atalho com até 25 letras ou números, sem espaço."),
      mensagem: z.string().trim().min(1, "Escreva a mensagem.").max(4096),
    }),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await naConta(personId, "whatsapp.resposta_rapida", (p, t) => p.respostaRapida(t, { id: data.id, atalho: data.atalho.replace(/^\//, ""), mensagem: data.mensagem }));
    return { ok: true };
  });

export const apagarRespostaRapida = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().regex(/^\d{1,13}$/) }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await naConta(personId, "whatsapp.resposta_rapida_apagada", (p, t) => p.respostaRapida(t, { id: data.id, apagar: true }));
    return { ok: true };
  });

export type ProdutoNaTela = { id: string; nome: string; descricao: string | null; preco: string | null; link: string | null; imagem: string | null };

/** Catálogo (só ver): de um contato comercial da conversa ou do meu próprio número. */
export const catalogoDoWhatsApp = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid().optional() }))
  .handler(async ({ data }): Promise<{ comercial: boolean; produtos: ProdutoNaTela[] }> => {
    const personId = await pessoa();
    const w = getWhatsApp();
    if (!w) throw new ErroParaTela("O WhatsApp ainda não foi configurado no Omni.");
    let instancia: string;
    let numero: string | undefined;
    if (data.chatId) {
      const chatId = data.chatId;
      // A conversa que a pessoa vê (RLS), com pessoa e com o número.
      const [c] = await withPerson(getPool(), personId, (db) =>
        db
          .select({ instancia: schema.whatsappNumbers.instanceName, telefone: schema.whatsappChats.phone, grupo: schema.whatsappChats.isGroup })
          .from(schema.whatsappChats)
          .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
          .where(eq(schema.whatsappChats.id, chatId)),
      );
      if (!c || c.grupo || !c.telefone) throw new ErroParaTela("Este contato não tem catálogo.");
      instancia = c.instancia;
      numero = c.telefone;
    } else {
      const n = await meuNumeroConectado(personId);
      if (!n) throw new ErroParaTela("Conecte o seu WhatsApp para ver o seu catálogo.");
      instancia = n.instancia;
    }
    try {
      const r = await w.whatsapp.catalogo(instancia, numero);
      const segredo = getEnv().AUTH_SECRET;
      return {
        comercial: r.comercial,
        produtos: r.produtos.map((p) => ({
          id: p.id,
          nome: p.nome,
          descricao: p.descricao,
          preco: p.preco !== null && p.moeda ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: p.moeda }).format(p.preco) : p.preco !== null ? p.preco.toFixed(2).replace(".", ",") : null,
          link: p.link,
          // A imagem do WhatsApp passa pelo proxy do Omni (a CSP não libera outros endereços).
          imagem: p.imagem ? enderecoDoProxy(segredo, p.imagem) : null,
        })),
      };
    } catch (error) {
      if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não mostrou o catálogo agora. Tente de novo.");
      if (error instanceof RangeError) throw new ErroParaTela("O catálogo veio numa moeda que o Omni não reconhece.");
      throw error;
    }
  });
