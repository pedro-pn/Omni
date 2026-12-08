import { createHash } from "node:crypto";

import { schema, withPerson, type Db } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, count, desc, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { enviarPeloWhatsApp } from "../server/whatsapp-envio.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Figurinhas (08/12/2026; 0095, 0119): tudo guardado no Omni, só a pessoa vê.
 * - Minhas: as que ela guardou (criadas de uma imagem, guardadas de uma recebida) e as favoritas do
 *   celular, copiadas para cá por `atualizarFigurinhas` (o arquivo no WhatsApp vence; a cópia não).
 * - Recentes: as 8 últimas que ela mandou, pelo Omni ou pelo celular (fila: o gatilho da 0119 tira
 *   a mais antiga que não está guardada).
 * - Pastas: cada figurinha guardada pode estar numa pasta; a capa é escolhida entre as da pasta.
 * Enviar passa pelo mesmo caminho das mensagens (limite, registro, ensaio/real).
 */

const MAX_FIGURINHAS = 500;
const MAX_PASTAS = 50;
const RECENTES = 8;
const MAX_BYTES = 1024 * 1024;
/** Favoritas do celular: copiadas no máximo a cada 10 min (a ponte também guarda a lista por 10 min). */
const COPIA_DO_CELULAR_MS = 10 * 60_000;
/** Enviadas pelo celular: na primeira vez, as dos últimos 30 dias. */
const ENVIADAS_DESDE_MS = 30 * 24 * 60 * 60_000;
/** Tempo de uma atualização (o resto fica para a próxima). */
const PRAZO_MS = 40_000;

const f = schema.whatsappFigurinhas;
const pastas = schema.whatsappFigurinhaPastas;
const estado = schema.whatsappFigurinhasEstado;

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

/** O número conectado da pessoa (para a ponte e para baixar figurinhas). */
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

const sha = (b: Buffer) => createHash("sha256").update(b).digest();

export type Figurinhas = {
  /** As 8 últimas que a pessoa mandou, a mais nova primeiro. */
  recentes: Array<{ id: string; guardada: boolean }>;
  /** As guardadas, a mais nova primeiro. */
  minhas: Array<{ id: string; pastaId: string | null; doCelular: boolean }>;
  /** `capaId`: a escolhida, se ainda está na pasta; senão, a mais nova da pasta. */
  pastas: Array<{ id: string; nome: string; capaId: string | null; total: number }>;
};

export const minhasFigurinhas = createServerFn({ method: "GET" }).handler(async (): Promise<Figurinhas> => {
  const personId = await pessoa();
  return withPerson(getPool(), personId, async (db) => {
    const recentes = await db
      .select({ id: f.id, guardada: sql<boolean>`${f.salvaEm} IS NOT NULL` })
      .from(f)
      .where(and(eq(f.personId, personId), isNotNull(f.usadaEm)))
      .orderBy(desc(f.usadaEm), asc(f.id))
      .limit(RECENTES);
    const minhas = await db
      .select({ id: f.id, pastaId: f.pastaId, doCelular: sql<boolean>`${f.celularId} IS NOT NULL` })
      .from(f)
      .where(and(eq(f.personId, personId), isNotNull(f.salvaEm)))
      .orderBy(desc(f.salvaEm), asc(f.id))
      .limit(MAX_FIGURINHAS);
    const lista = await db.select({ id: pastas.id, nome: pastas.nome, capaId: pastas.capaId }).from(pastas).where(eq(pastas.personId, personId)).orderBy(asc(pastas.createdAt), asc(pastas.id));
    return {
      recentes,
      minhas,
      pastas: lista.map((p) => {
        const daPasta = minhas.filter((m) => m.pastaId === p.id);
        return { id: p.id, nome: p.nome, capaId: daPasta.some((m) => m.id === p.capaId) ? p.capaId : (daPasta[0]?.id ?? null), total: daPasta.length };
      }),
    };
  });
});

async function guardadas(db: Db, personId: string): Promise<number> {
  const [c] = await db.select({ n: count() }).from(f).where(and(eq(f.personId, personId), isNotNull(f.salvaEm)));
  return c?.n ?? 0;
}

const cheia = () => new ErroParaTela(`Você já tem ${MAX_FIGURINHAS} figurinhas guardadas. Apague alguma para guardar outra.`);

/** Favoritas do celular que não voltam (apagadas no Omni, sem arquivo no WhatsApp ou animadas). */
async function ignorarDoCelular(db: Db, personId: string, ids: string[]) {
  if (!ids.length) return;
  await db
    .insert(estado)
    .values({ personId, celularIgnoradas: ids })
    .onConflictDoUpdate({
      target: estado.personId,
      set: { celularIgnoradas: sql`(SELECT coalesce(array_agg(x), '{}') FROM (SELECT DISTINCT unnest(${estado.celularIgnoradas} || excluded.celular_ignoradas) AS x LIMIT 2000) s)` },
    });
}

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
    const tipo = tipoDaImagem(r.conteudo);
    if (!tipo) throw new ErroParaTela("Esta figurinha (animada do WhatsApp) ainda não pode ser guardada no Omni.");
    return { conteudo: r.conteudo, mimetype: tipo };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não entregou a figurinha agora. Tente de novo.");
    throw error;
  }
}

const IMAGEM = z.string().max(1_400_000, "Imagem de até 1 MB.").regex(/^[A-Za-z0-9+/]+=*$/, "Imagem inválida.");

/** Guarda nas minhas: uma imagem (PNG, JPEG ou WebP até 1 MB) ou uma figurinha recebida; na pasta, se vier. */
export const guardarFigurinha = createServerFn({ method: "POST" })
  .validator(z.union([z.object({ imagem: IMAGEM, pastaId: z.uuid().nullish() }), z.object({ mensagemId: z.uuid(), pastaId: z.uuid().nullish() })]))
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
        : await daMensagem(personId, data.mensagemId);
    const pastaId = data.pastaId ?? null;
    return withPerson(getPool(), personId, async (db) => {
      if ((await guardadas(db, personId)) >= MAX_FIGURINHAS) throw cheia();
      if (pastaId && !(await db.select({ id: pastas.id }).from(pastas).where(eq(pastas.id, pastaId))).length) throw new ErroParaTela("Pasta não encontrada.");
      const [r] = await db
        .insert(f)
        .values({ personId, imagem: conteudo, mimetype, sha256: sha(conteudo), salvaEm: new Date(), pastaId })
        .onConflictDoUpdate({
          // Já estava (guardada ou só nas Recentes): fica guardada e, se veio a pasta, vai para ela.
          target: [f.personId, f.sha256],
          set: { salvaEm: sql`coalesce(${f.salvaEm}, now())`, pastaId: sql`coalesce(excluded.pasta_id, ${f.pastaId})` },
        })
        .returning({ id: f.id });
      return r!;
    });
  });

/**
 * Tira das minhas. Se está nas Recentes, continua lá até sair da fila; a que veio do celular não é
 * copiada de novo.
 */
export const apagarFigurinha = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const [x] = await db.select({ usadaEm: f.usadaEm, celularId: f.celularId }).from(f).where(eq(f.id, data.id));
      if (!x) return;
      if (x.usadaEm) await db.update(f).set({ salvaEm: null, pastaId: null }).where(eq(f.id, data.id));
      else await db.delete(f).where(eq(f.id, data.id));
      if (x.celularId) await ignorarDoCelular(db, personId, [x.celularId]);
    });
    return { ok: true };
  });

/** Manda uma figurinha (minha ou recente) na conversa; ela vai para o começo das Recentes. */
export const enviarFigurinha = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), id: z.uuid() }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const [x] = await withPerson(getPool(), personId, (db) => db.select({ imagem: f.imagem, mimetype: f.mimetype }).from(f).where(eq(f.id, data.id)));
    if (!x) throw new ErroParaTela("Figurinha não encontrada.");
    const r = await enviarPeloWhatsApp(personId, data.chatId, "", { conteudo: x.imagem, mimetype: x.mimetype, nome: "figurinha.webp", figurinha: true });
    await withPerson(getPool(), personId, (db) => db.update(f).set({ usadaEm: new Date() }).where(eq(f.id, data.id)));
    return r;
  });

// ---------------------------------------------------------------- pastas

const NOME_DA_PASTA = z.string().trim().min(1, "Dê um nome à pasta.").max(40, "Nome de até 40 letras.");

async function nomeLivre(db: Db, personId: string, nome: string, exceto?: string) {
  const [ja] = await db
    .select({ id: pastas.id })
    .from(pastas)
    .where(and(eq(pastas.personId, personId), sql`lower(${pastas.nome}) = lower(${nome})`, exceto ? ne(pastas.id, exceto) : undefined));
  if (ja) throw new ErroParaTela("Você já tem uma pasta com esse nome.");
}

export const criarPastaDeFigurinhas = createServerFn({ method: "POST" })
  .validator(z.object({ nome: NOME_DA_PASTA }))
  .handler(async ({ data }): Promise<{ id: string }> => {
    const personId = await pessoa();
    return withPerson(getPool(), personId, async (db) => {
      const [c] = await db.select({ n: count() }).from(pastas).where(eq(pastas.personId, personId));
      if ((c?.n ?? 0) >= MAX_PASTAS) throw new ErroParaTela(`Você já tem ${MAX_PASTAS} pastas. Apague alguma para criar outra.`);
      await nomeLivre(db, personId, data.nome);
      const [p] = await db.insert(pastas).values({ personId, nome: data.nome }).returning({ id: pastas.id });
      return p!;
    });
  });

export const renomearPastaDeFigurinhas = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid(), nome: NOME_DA_PASTA }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      await nomeLivre(db, personId, data.nome, data.id);
      await db.update(pastas).set({ nome: data.nome }).where(eq(pastas.id, data.id));
    });
    return { ok: true };
  });

/** Apaga a pasta; as figurinhas dela continuam nas minhas, sem pasta. */
export const apagarPastaDeFigurinhas = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, (db) => db.delete(pastas).where(eq(pastas.id, data.id)));
    return { ok: true };
  });

/** Põe a figurinha numa pasta (ou tira de todas). A que estava só nas Recentes passa a ser guardada. */
export const moverFigurinha = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.uuid(), pastaId: z.uuid().nullable() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const [x] = await db.select({ salvaEm: f.salvaEm }).from(f).where(eq(f.id, data.id));
      if (!x) throw new ErroParaTela("Figurinha não encontrada.");
      if (!x.salvaEm && (await guardadas(db, personId)) >= MAX_FIGURINHAS) throw cheia();
      if (data.pastaId && !(await db.select({ id: pastas.id }).from(pastas).where(eq(pastas.id, data.pastaId))).length) throw new ErroParaTela("Pasta não encontrada.");
      await db
        .update(f)
        .set({ salvaEm: sql`coalesce(${f.salvaEm}, now())`, pastaId: data.pastaId })
        .where(eq(f.id, data.id));
    });
    return { ok: true };
  });

/** A figurinha que representa a pasta (precisa estar nela). */
export const capaDaPasta = createServerFn({ method: "POST" })
  .validator(z.object({ pastaId: z.uuid(), figurinhaId: z.uuid() }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, async (db) => {
      const [x] = await db.select({ pastaId: f.pastaId }).from(f).where(eq(f.id, data.figurinhaId));
      if (x?.pastaId !== data.pastaId) throw new ErroParaTela("Escolha uma figurinha que está na pasta.");
      await db.update(pastas).set({ capaId: data.figurinhaId }).where(eq(pastas.id, data.pastaId));
    });
    return { ok: true };
  });

// ---------------------------------------------------------------- celular → Omni

export type Atualizacao = {
  /** Quantas entraram (nas Recentes ou nas minhas). */
  novas: number;
  /** "parcial": o prazo acabou com favoritas por copiar (a tela chama de novo). */
  celular: "copiado" | "em_dia" | "parcial" | "sem_numero" | "sem_ponte" | "indisponivel";
};

const emAndamento = new Map<string, Promise<Atualizacao>>();
/** Favorita que falhou (sem ser 404) em cada tentativa: depois de 3, não é mais pedida à ponte. */
const falhasDoCelular = new Map<string, number>();
const MAX_FALHAS = 3;

/**
 * Traz para o Omni o que a pessoa fez no celular: as figurinhas que ela mandou de lá (Recentes) e as
 * favoritas (Minhas). A tela chama ao abrir o painel; o painel não espera por isto.
 */
export const atualizarFigurinhas = createServerFn({ method: "POST" })
  .validator(z.object({ forcar: z.boolean().optional() }))
  .handler(async ({ data }): Promise<Atualizacao> => {
    const personId = await pessoa();
    let feito = emAndamento.get(personId);
    if (!feito) {
      feito = atualizar(personId, data.forcar === true).finally(() => emAndamento.delete(personId));
      emAndamento.set(personId, feito);
    }
    return feito;
  });

async function atualizar(personId: string, forcar: boolean): Promise<Atualizacao> {
  const n = await meuNumero(personId);
  if (!n) return { novas: 0, celular: "sem_numero" };
  const prazo = Date.now() + PRAZO_MS;
  const [e] = await withPerson(getPool(), personId, (db) => db.select().from(estado).where(eq(estado.personId, personId)));
  const enviadas = await enviadasPeloCelular(personId, e?.enviadasLidasAte ?? null, prazo);
  const favoritas = await favoritasDoCelular(personId, n.telefone, e, forcar, prazo);
  return { novas: enviadas + favoritas.novas, celular: favoritas.celular };
}

/** As figurinhas que a pessoa mandou pelo celular entram nas Recentes (as do Omni já entraram no envio). */
async function enviadasPeloCelular(personId: string, lidasAte: Date | null, prazo: number): Promise<number> {
  const w = getWhatsApp();
  if (!w) return 0;
  const m = schema.whatsappMessages;
  const desde = lidasAte ?? new Date(Date.now() - ENVIADAS_DESDE_MS);
  const candidatas = await withPerson(getPool(), personId, (db) =>
    db
      .select({ waId: m.waId, em: m.sentAt, instancia: schema.whatsappNumbers.instanceName })
      .from(m)
      .innerJoin(schema.whatsappChats, eq(schema.whatsappChats.id, m.chatId))
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      .where(
        and(
          eq(m.kind, "figurinha"),
          eq(m.fromMe, true),
          eq(schema.whatsappNumbers.ownerPersonId, personId),
          gt(m.sentAt, desde),
          isNull(m.deletedAt),
          // As animadas do WhatsApp (Lottie) o Omni ainda não manda; as enviadas pelo Omni já estão.
          sql`NOT coalesce(${m.detail} ? 'lottie', false)`,
          sql`NOT EXISTS (SELECT 1 FROM whatsapp_outbox o WHERE o.chat_id = ${m.chatId} AND o.wa_id = ${m.waId})`,
        ),
      )
      .orderBy(desc(m.sentAt))
      .limit(RECENTES),
  );
  let novas = 0;
  let lidas: Date | null = null;
  for (const c of candidatas.reverse()) {
    if (Date.now() > prazo) break;
    try {
      const r = await w.whatsapp.midia(c.instancia, c.waId, { sinal: AbortSignal.timeout(Math.max(1_000, prazo - Date.now())) });
      const tipo = tipoDaImagem(r.conteudo);
      if (tipo && r.conteudo.length <= MAX_BYTES) {
        await withPerson(getPool(), personId, (db) =>
          db
            .insert(f)
            .values({ personId, imagem: r.conteudo, mimetype: tipo, sha256: sha(r.conteudo), usadaEm: c.em })
            .onConflictDoUpdate({ target: [f.personId, f.sha256], set: { usadaEm: sql`greatest(${f.usadaEm}, excluded.usada_em)` } }),
        );
        novas++;
      }
    } catch (error) {
      // Arquivo que o WhatsApp não entrega mais (ou o prazo acabou): fica de fora, não tenta de novo.
      if (!(error instanceof WhatsAppError)) throw error;
    }
    lidas = c.em;
  }
  if (lidas) {
    const ate = lidas;
    await withPerson(getPool(), personId, (db) =>
      db.insert(estado).values({ personId, enviadasLidasAte: ate }).onConflictDoUpdate({ target: estado.personId, set: { enviadasLidasAte: ate } }),
    );
  }
  return novas;
}

/** As favoritas do celular (app state, pela ponte) são copiadas para as minhas. */
async function favoritasDoCelular(
  personId: string,
  telefone: string,
  e: typeof estado.$inferSelect | undefined,
  forcar: boolean,
  prazo: number,
): Promise<{ novas: number; celular: Atualizacao["celular"] }> {
  const ponte = getPonteDeAcoes();
  if (!ponte) return { novas: 0, celular: "sem_ponte" };
  if (!forcar && e?.celularCopiadoEm && Date.now() - e.celularCopiadoEm.getTime() < COPIA_DO_CELULAR_MS) return { novas: 0, celular: "em_dia" };
  let lista: Awaited<ReturnType<typeof ponte.figurinhas>>;
  try {
    lista = await ponte.figurinhas(telefone, forcar);
  } catch (error) {
    if (error instanceof WhatsAppError) return { novas: 0, celular: "indisponivel" };
    throw error;
  }
  const { ja, vagas } = await withPerson(getPool(), personId, async (db) => ({
    ja: new Set((await db.select({ id: f.celularId }).from(f).where(and(eq(f.personId, personId), isNotNull(f.celularId)))).map((x) => x.id!)),
    vagas: MAX_FIGURINHAS - (await guardadas(db, personId)),
  }));
  const ignoradas = new Set(e?.celularIgnoradas ?? []);
  const faltam = lista.filter((x) => !x.animada && !ja.has(x.id) && !ignoradas.has(x.id)).slice(0, Math.max(0, vagas));
  const naoVoltam: string[] = [];
  let novas = 0;
  let falhou = false;
  let proxima = 0;
  // Três por vez: cada uma é um download do WhatsApp pela ponte.
  const trabalhar = async () => {
    while (proxima < faltam.length && Date.now() < prazo) {
      const x = faltam[proxima++]!;
      try {
        const r = await ponte.figurinha(telefone, x.id);
        const tipo = tipoDaImagem(r.conteudo);
        if (!tipo || r.conteudo.length > MAX_BYTES) {
          naoVoltam.push(x.id);
          continue;
        }
        await withPerson(getPool(), personId, (db) =>
          db
            .insert(f)
            .values({ personId, imagem: r.conteudo, mimetype: tipo, sha256: sha(r.conteudo), salvaEm: new Date(), celularId: x.id })
            .onConflictDoUpdate({ target: [f.personId, f.sha256], set: { salvaEm: sql`coalesce(${f.salvaEm}, now())`, celularId: sql`coalesce(${f.celularId}, excluded.celular_id)` } }),
        );
        novas++;
      } catch (error) {
        if (!(error instanceof WhatsAppError)) throw error;
        // 404: sem arquivo no WhatsApp (vencido) ou fora das favoritas; 413: grande demais. Outra
        // falha da figurinha (o download travou): tenta de novo nas próximas, até 3 vezes. A ponte
        // fora do ar (503, o reinício no deploy) não conta contra a figurinha.
        const chave = `${personId}:${x.id}`;
        const falhas = (falhasDoCelular.get(chave) ?? 0) + (error.status === 503 ? 0 : 1);
        if (error.status === 404 || error.status === 413 || falhas >= MAX_FALHAS) {
          naoVoltam.push(x.id);
          falhasDoCelular.delete(chave);
        } else {
          falhasDoCelular.set(chave, falhas);
          falhou = true;
        }
      }
    }
  };
  await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
  const completo = proxima >= faltam.length && !falhou;
  await withPerson(getPool(), personId, async (db) => {
    await ignorarDoCelular(db, personId, naoVoltam);
    if (completo) await db.insert(estado).values({ personId, celularCopiadoEm: new Date() }).onConflictDoUpdate({ target: estado.personId, set: { celularCopiadoEm: new Date() } });
  });
  return { novas, celular: completo ? "copiado" : falhou && proxima >= faltam.length ? "indisponivel" : "parcial" };
}
