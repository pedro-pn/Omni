import { formatarTelefone } from "@omni/core";
import { schema, withPerson, type Db } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getEnv } from "../server/env.ts";
import { mencoesDasMensagens } from "../server/mencoes.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getWhatsApp } from "../server/whatsapp.ts";
import { ErroParaTela } from "./erros.ts";
import { JID_DE_PESSOA, montarAgenda, nomeDaConversa, nomeDoAutor, telefoneDoJid, type Agenda } from "./nomes-whatsapp.ts";
import { LINK_POSTGRES } from "./links.ts";

/**
 * Dados da conversa e grupos, como no WhatsApp Web (30/11/2026): o painel que abre ao tocar no nome
 * da conversa — perfil e recado do contato; no grupo, nome, foto, descrição, participantes (com quem
 * administra), configurações, link de convite e sair; mídia, links e documentos separados; criar
 * grupo. Ler: quem vê a conversa (RLS). Mudar: só o dono do número e só com WHATSAPP_ENVIO=real
 * (em ensaio nada muda no WhatsApp). Cada mudança fica no audit_log.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

/** A conversa como a pessoa vê (RLS), com o número e se ela é a dona dele. */
async function conversa(db: Db, personId: string, chatId: string) {
  const [c] = await db
    .select({
      jid: schema.whatsappChats.jid,
      grupo: schema.whatsappChats.isGroup,
      telefone: schema.whatsappChats.phone,
      numberId: schema.whatsappChats.numberId,
      instancia: schema.whatsappNumbers.instanceName,
      dono: schema.whatsappNumbers.ownerPersonId,
      linha: schema.whatsappNumbers.phone,
      conectado: sql<boolean>`${schema.whatsappNumbers.status} = 'conectado'`,
      agendaLida: schema.whatsappNumbers.contactsSyncedAt,
    })
    .from(schema.whatsappChats)
    .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
    .where(eq(schema.whatsappChats.id, chatId));
  if (!c) throw new ErroParaTela("Conversa não encontrada.");
  return { ...c, minha: c.dono === personId };
}

const modoReal = () => getEnv().WHATSAPP_ENVIO === "real";

export type Participante = {
  jid: string;
  telefone: string | null;
  nome: string;
  /** Nome de perfil de quem não está na agenda ("~ Nome"). */
  perfil: string | null;
  admin: "dono" | "admin" | null;
  eu: boolean;
};

export type DadosDaConversa = {
  grupo: boolean;
  /** A pessoa é dona do número (pode mudar o que o WhatsApp deixar). */
  minha: boolean;
  /** Mudanças vão ao WhatsApp (WHATSAPP_ENVIO=real); senão, o painel só mostra. */
  real: boolean;
  /** O WhatsApp respondeu agora (sem ele, só o que o Omni já sabe). */
  aoVivo: boolean;
  grupoInfo: {
    nome: string | null;
    descricao: string | null;
    criadoEm: string | null;
    soAdminsEditam: boolean;
    soAdminsEnviam: boolean;
    souAdmin: boolean;
    participantes: Participante[];
  } | null;
  perfil: { recado: string | null; comercial: { descricao: string | null; email: string | null; site: string | null } | null } | null;
  contagem: { midia: number; docs: number; links: number };
};

// Mensagens com link (também o domínio sozinho, como o WhatsApp): a mesma regra de lib/links.ts.
const LINK_SQL = sql.raw(`'${LINK_POSTGRES}'`);

export const dadosDaConversa = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid() }))
  .handler(async ({ data }): Promise<DadosDaConversa> => {
    const personId = await pessoa();
    const base = await withPerson(getPool(), personId, async (db) => {
      const c = await conversa(db, personId, data.chatId);
      const m = schema.whatsappMessages;
      const [contagem] = await db
        .select({
          midia: sql<number>`count(*) FILTER (WHERE ${m.kind} IN ('imagem', 'video'))::int`,
          docs: sql<number>`count(*) FILTER (WHERE ${m.kind} = 'documento')::int`,
          links: sql<number>`count(*) FILTER (WHERE ${m.kind} = 'texto' AND ${m.body} ~* ${LINK_SQL})::int`,
        })
        .from(m)
        .where(and(eq(m.chatId, data.chatId), isNull(m.deletedAt)));
      // Nomes dos participantes: agenda do número (só o dono lê; 0088), senão o nome de perfil de quem escreveu aqui.
      const agenda: Agenda | null = c.agendaLida
        ? montarAgenda(await db.select().from(schema.whatsappContacts).where(eq(schema.whatsappContacts.numberId, c.numberId)))
        : null;
      const autores = c.grupo
        ? await db
            .selectDistinctOn([m.authorJid], { jid: m.authorJid, nome: m.authorName })
            .from(m)
            .where(and(eq(m.chatId, data.chatId), isNotNull(m.authorJid), isNotNull(m.authorName)))
            .orderBy(m.authorJid, desc(m.sentAt))
        : [];
      return { c, contagem: contagem ?? { midia: 0, docs: 0, links: 0 }, agenda, perfis: new Map(autores.map((a) => [a.jid!, a.nome!])) };
    });
    const { c } = base;
    const r: DadosDaConversa = { grupo: c.grupo, minha: c.minha, real: modoReal(), aoVivo: false, grupoInfo: null, perfil: null, contagem: base.contagem };
    const w = getWhatsApp();
    if (!w || !c.conectado) return r;
    try {
      if (c.grupo) {
        const g = await w.whatsapp.dadosDoGrupo(c.instancia, c.jid);
        if (g) {
          // Grupo renomeado fora do Omni: abrir os dados já acerta o nome nas listas (0129).
          if (g.nome) await withPerson(getPool(), personId, (db) => db.execute(sql`SELECT app.whatsapp_grupo_renomeado(${c.instancia}, ${c.jid}, ${g.nome})`));
          const meu = (c.linha ?? "").replace(/\D/g, "");
          const participantes = g.participantes
            .map((p): Participante => {
              const eu = Boolean(meu) && p.telefone === meu;
              const jidPessoa = p.telefone ? `${p.telefone}@s.whatsapp.net` : p.jid;
              const n = nomeDoAutor(jidPessoa, base.perfis.get(jidPessoa) ?? base.perfis.get(p.jid) ?? null, base.agenda);
              return { jid: p.jid, telefone: p.telefone, nome: eu ? "Você" : (n.autor ?? formatarTelefone(p.telefone) ?? "Participante"), perfil: eu ? null : n.perfil, admin: p.admin, eu };
            })
            // Como no WhatsApp: você primeiro, depois quem administra, depois em ordem alfabética.
            .sort((a, b) => Number(b.eu) - Number(a.eu) || Number(Boolean(b.admin)) - Number(Boolean(a.admin)) || a.nome.localeCompare(b.nome, "pt-BR"));
          r.grupoInfo = {
            nome: g.nome,
            descricao: g.descricao,
            criadoEm: g.criadoEm?.toISOString() ?? null,
            soAdminsEditam: g.soAdminsEditam,
            soAdminsEnviam: g.soAdminsEnviam,
            souAdmin: participantes.some((p) => p.eu && p.admin),
            participantes,
          };
          r.aoVivo = true;
        }
      } else if (c.telefone) {
        const p = await w.whatsapp.perfil(c.instancia, c.telefone);
        if (p) {
          r.perfil = { recado: p.recado, comercial: p.comercial };
          r.aoVivo = true;
        }
      }
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      // WhatsApp fora do ar ou lento: o painel mostra o que o Omni já sabe.
    }
    return r;
  });

export type DadosDaPessoaDoGrupo = {
  nome: string;
  /** Nome de perfil de quem não está na agenda ("~ Nome"). */
  perfil: string | null;
  telefone: string | null;
  /** Dá para salvar na agenda: é do meu número, tem telefone e ainda não está salva. */
  podeSalvar: boolean;
  recado: string | null;
  comercial: { descricao: string | null; email: string | null; site: string | null } | null;
};

/**
 * Quem escreveu no grupo (tocar no nome ou na foto dela na conversa; 17/12/2026): nome, telefone —
 * também quando o WhatsApp só manda o @lid —, recado e dados comerciais. Só de quem está no grupo que
 * a pessoa vê: sem ser a dona do número, só de quem escreveu nele (não serve para consultar outros números).
 */
export const dadosDaPessoaDoGrupo = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid(), jid: z.string().regex(JID_DE_PESSOA, "Participante inválido.") }))
  .handler(async ({ data }): Promise<DadosDaPessoaDoGrupo> => {
    const personId = await pessoa();
    const { c, r } = await withPerson(getPool(), personId, async (db) => {
      const c = await conversa(db, personId, data.chatId);
      if (!c.grupo) throw new ErroParaTela("Esta conversa não é um grupo.");
      const m = schema.whatsappMessages;
      const [escrita] = await db
        .select({ nome: m.authorName })
        .from(m)
        .where(and(eq(m.chatId, data.chatId), eq(m.authorJid, data.jid)))
        .orderBy(sql`${m.authorName} IS NULL`, desc(m.sentAt))
        .limit(1);
      // A dona do número também vê o histórico do aparelho, que não passa pelo banco.
      if (!escrita && !c.minha) throw new ErroParaTela("Esta pessoa não escreveu neste grupo.");
      const telefone =
        telefoneDoJid(data.jid) ??
        (await mencoesDasMensagens(db, { id: data.chatId, numberId: c.numberId, jid: c.jid, grupo: true }, [{ id: data.chatId, mentions: [data.jid], authorJid: null, authorName: null }], null)).get(data.chatId)?.[0]?.telefone ??
        null;
      const k = schema.whatsappContacts;
      const salvos = await db
        .select()
        .from(k)
        .where(and(eq(k.numberId, c.numberId), or(inArray(k.jid, telefone ? [data.jid, `${telefone}@s.whatsapp.net`] : [data.jid]), eq(k.lid, data.jid), telefone ? eq(k.phone, telefone) : undefined)));
      const [privada] = telefone
        ? await db
            .select({ nome: schema.whatsappChats.name, manual: schema.whatsappChats.nameManual })
            .from(schema.whatsappChats)
            .where(and(eq(schema.whatsappChats.numberId, c.numberId), eq(schema.whatsappChats.isGroup, false), eq(schema.whatsappChats.phone, telefone)))
            .limit(1)
        : [];
      const manual = Boolean(privada?.manual && privada.nome);
      // A agenda só vale para a dona do número (0088); para os outros, o nome de perfil, como na conversa.
      const agenda = c.agendaLida && c.minha ? montarAgenda(salvos) : null;
      const n = nomeDaConversa({ grupo: false, nome: manual ? privada!.nome : (escrita?.nome ?? privada?.nome ?? null), nomeManual: manual, telefone, jid: data.jid, lid: null }, agenda);
      const r: DadosDaPessoaDoGrupo = { nome: n.nome, perfil: n.perfil, telefone, podeSalvar: Boolean(agenda && telefone && !n.salvo), recado: null, comercial: null };
      return { c, r };
    });
    const w = getWhatsApp();
    if (!w || !c.conectado || !r.telefone) return r;
    try {
      const p = await w.whatsapp.perfil(c.instancia, r.telefone);
      return { ...r, recado: p?.recado ?? null, comercial: p?.comercial ?? null };
    } catch (error) {
      // WhatsApp fora do ar ou lento: fica o que o Omni já sabe.
      if (!(error instanceof WhatsAppError)) throw error;
      return r;
    }
  });

export type ItemDaConversa = { id: string; tipo: string; texto: string | null; arquivo: string | null; em: string; autor: string | null; deMim: boolean };

/** Mídia, documentos ou links da conversa (as mais recentes primeiro), como no WhatsApp Web. */
export const midiaDaConversa = createServerFn({ method: "GET" })
  .validator(z.object({ chatId: z.uuid(), tipo: z.enum(["midia", "docs", "links"]) }))
  .handler(async ({ data }): Promise<ItemDaConversa[]> => {
    const personId = await pessoa();
    return withPerson(getPool(), personId, async (db) => {
      const m = schema.whatsappMessages;
      const filtro =
        // Visualização única não entra (o WhatsApp só abre no celular).
        data.tipo === "midia" ? and(inArray(m.kind, ["imagem", "video"]), sql`NOT coalesce(${m.detail} ? 'visualizacaoUnica', false)`) : data.tipo === "docs" ? eq(m.kind, "documento") : and(eq(m.kind, "texto"), sql`${m.body} ~* ${LINK_SQL}`);
      const linhas = await db
        .select({ id: m.id, tipo: m.kind, texto: m.body, arquivo: m.fileName, em: m.sentAt, autor: m.authorName, deMim: m.fromMe })
        .from(m)
        .where(and(eq(m.chatId, data.chatId), isNull(m.deletedAt), filtro))
        .orderBy(desc(m.sentAt))
        .limit(300);
      return linhas.map((x) => ({ ...x, em: x.em.toISOString() }));
    });
  });

// ---------------------------------------------------------------- mudar (só o dono, só real)

/** O grupo do dono do número, pronto para mudar no WhatsApp. */
async function grupoParaMudar(personId: string, chatId: string) {
  const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, chatId));
  if (!c.minha) throw new ErroParaTela("Só o dono do número muda o grupo.");
  if (!c.grupo) throw new ErroParaTela("Esta conversa não é um grupo.");
  return { c, w: noWhatsApp(c) };
}

function noWhatsApp(c: { conectado: boolean }) {
  if (!modoReal()) throw new ErroParaTela("Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).");
  const w = getWhatsApp();
  if (!w || !c.conectado) throw new ErroParaTela("O WhatsApp deste número não está conectado.");
  return w.whatsapp;
}

async function noWhatsAppOuErro<T>(fazer: () => Promise<T>): Promise<T> {
  try {
    return await fazer();
  } catch (error) {
    if (error instanceof WhatsAppError) {
      // 403/401 do WhatsApp: a pessoa não tem permissão no grupo (não é admin, ou o grupo é restrito).
      if (error.status === 403 || error.status === 401) throw new ErroParaTela("O WhatsApp não deixou: só quem administra o grupo pode fazer isso.");
      throw new ErroParaTela("O WhatsApp não aceitou agora. Tente de novo.");
    }
    throw error;
  }
}

async function registrar(personId: string, acao: string, chatId: string, metadata: Record<string, unknown> = {}) {
  await withPerson(getPool(), personId, (db) =>
    db.insert(schema.auditLog).values({ actorPersonId: personId, action: acao, entityType: "whatsapp_chat", entityId: chatId, metadata }),
  );
}

export const editarGrupo = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        chatId: z.uuid(),
        nome: z.string().trim().min(1, "Escreva o nome do grupo.").max(100, "Nome com até 100 caracteres.").optional(),
        descricao: z.string().max(2048, "Descrição com até 2.048 caracteres.").optional(),
      })
      .refine((d) => d.nome !== undefined || d.descricao !== undefined, "Nada para mudar."),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const { c, w } = await grupoParaMudar(personId, data.chatId);
    await noWhatsAppOuErro(async () => {
      if (data.nome !== undefined) await w.mudarNomeDoGrupo(c.instancia, c.jid, data.nome);
      if (data.descricao !== undefined) await w.mudarDescricaoDoGrupo(c.instancia, c.jid, data.descricao);
    });
    if (data.nome !== undefined) {
      // O nome novo já na lista (a conferência com o WhatsApp é diária); "Missão XXXX" liga à missão (0093).
      await withPerson(getPool(), personId, (db) => db.execute(sql`SELECT app.whatsapp_nome_do_grupo(${data.chatId}::uuid, ${data.nome})`));
    }
    await registrar(personId, "whatsapp.grupo_editado", data.chatId, { campos: [data.nome !== undefined && "nome", data.descricao !== undefined && "descricao"].filter(Boolean) });
    return { ok: true };
  });

const IMAGEM_BASE64 = z
  .string()
  .max(7_000_000, "Imagem de até 5 MB.")
  .regex(/^[A-Za-z0-9+/]+=*$/, "Imagem inválida.");

export const fotoDoGrupo = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), imagem: IMAGEM_BASE64 }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const { c, w } = await grupoParaMudar(personId, data.chatId);
    const imagem = Buffer.from(data.imagem, "base64");
    // Só JPEG e PNG (pelo começo do arquivo), como o WhatsApp aceita.
    const jpeg = imagem[0] === 0xff && imagem[1] === 0xd8;
    const png = imagem.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (!jpeg && !png) throw new ErroParaTela("Use uma imagem JPG ou PNG.");
    await noWhatsAppOuErro(() => w.mudarFotoDoGrupo(c.instancia, c.jid, imagem));
    await registrar(personId, "whatsapp.grupo_foto", data.chatId);
    return { ok: true };
  });

export const participantesDoGrupo = createServerFn({ method: "POST" })
  .validator(
    z.object({
      chatId: z.uuid(),
      acao: z.enum(["adicionar", "remover", "tornar_admin", "tirar_admin"]),
      participantes: z.array(z.string().regex(/^(\d{10,15}|\d{5,20}@(s\.whatsapp\.net|lid))$/, "Participante inválido.")).min(1).max(50),
    }),
  )
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const { c, w } = await grupoParaMudar(personId, data.chatId);
    const acao = ({ adicionar: "add", remover: "remove", tornar_admin: "promote", tirar_admin: "demote" } as const)[data.acao];
    await noWhatsAppOuErro(() => w.participantesDoGrupo(c.instancia, c.jid, acao, data.participantes));
    await registrar(personId, "whatsapp.grupo_participantes", data.chatId, { acao: data.acao, quantos: data.participantes.length });
    return { ok: true };
  });

export const configurarGrupo = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), quem: z.enum(["editar", "enviar"]), soAdmins: z.boolean() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const { c, w } = await grupoParaMudar(personId, data.chatId);
    const acao = data.quem === "editar" ? (data.soAdmins ? "locked" : "unlocked") : data.soAdmins ? "announcement" : "not_announcement";
    await noWhatsAppOuErro(() => w.configurarGrupo(c.instancia, c.jid, acao));
    await registrar(personId, "whatsapp.grupo_configurado", data.chatId, { quem: data.quem, soAdmins: data.soAdmins });
    return { ok: true };
  });

/** Link de convite (novo = revoga o atual). Só quem administra o grupo consegue. */
export const linkDoGrupo = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), novo: z.boolean().default(false) }))
  .handler(async ({ data }): Promise<{ link: string }> => {
    const personId = await pessoa();
    const c = await withPerson(getPool(), personId, (db) => conversa(db, personId, data.chatId));
    if (!c.minha || !c.grupo) throw new ErroParaTela("Só o dono do número vê o link de convite do grupo.");
    const w = getWhatsApp();
    if (!w || !c.conectado) throw new ErroParaTela("O WhatsApp deste número não está conectado.");
    if (data.novo && !modoReal()) throw new ErroParaTela("Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).");
    const link = await noWhatsAppOuErro(() => w.whatsapp.linkDoGrupo(c.instancia, c.jid, data.novo));
    if (data.novo) await registrar(personId, "whatsapp.grupo_link_novo", data.chatId);
    return { link };
  });

export const sairDoGrupo = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    const { c, w } = await grupoParaMudar(personId, data.chatId);
    await noWhatsAppOuErro(() => w.sairDoGrupo(c.instancia, c.jid));
    await registrar(personId, "whatsapp.grupo_saiu", data.chatId);
    return { ok: true };
  });

/** Novo grupo pelo meu número: nome, participantes (números com DDI) e descrição. Abre a conversa nova. */
export const criarGrupo = createServerFn({ method: "POST" })
  .validator(
    z.object({
      numberId: z.uuid(),
      nome: z.string().trim().min(1, "Escreva o nome do grupo.").max(100, "Nome com até 100 caracteres."),
      participantes: z.array(z.string().regex(/^\d{10,15}$/, "Número inválido.")).min(1, "Escolha ao menos uma pessoa.").max(256),
      descricao: z.string().max(2048).optional(),
    }),
  )
  .handler(async ({ data }): Promise<{ chatId: string }> => {
    const personId = await pessoa();
    const [n] = await withPerson(getPool(), personId, (db) =>
      db
        .select({ instancia: schema.whatsappNumbers.instanceName, dono: schema.whatsappNumbers.ownerPersonId, conectado: sql<boolean>`${schema.whatsappNumbers.status} = 'conectado'` })
        .from(schema.whatsappNumbers)
        .where(eq(schema.whatsappNumbers.id, data.numberId)),
    );
    if (!n || n.dono !== personId) throw new ErroParaTela("Só o dono do número cria grupos por ele.");
    const w = noWhatsApp(n);
    const jid = await noWhatsAppOuErro(() => w.criarGrupo(n.instancia, data.nome, data.participantes, data.descricao?.trim() || undefined));
    const [c] = await withPerson(getPool(), personId, async (db) => {
      const linhas = (
        await db.execute<{ id: string }>(
          // Entra na lista agora.
          sql`SELECT app.whatsapp_conversa_do_dono(${data.numberId}::uuid, ${jid}, NULL, true, NULL, NULL, now(), NULL) AS id`,
        )
      ).rows;
      // O nome escolhido: app.whatsapp_conversa ignora nome em grupo (no webhook ele é o de quem
      // escreveu), e sem isto o grupo ficava "Grupo" até o WhatsApp mandar o nome. "Missão XXXX" liga à missão (0093).
      if (linhas[0]) await db.execute(sql`SELECT app.whatsapp_nome_do_grupo(${linhas[0].id}::uuid, ${data.nome})`);
      return linhas;
    });
    await registrar(personId, "whatsapp.grupo_criado", c!.id, { participantes: data.participantes.length });
    return { chatId: c!.id };
  });
