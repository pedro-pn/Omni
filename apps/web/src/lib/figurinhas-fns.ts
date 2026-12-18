import { createHash } from "node:crypto";

import { schema, withPerson, type Db } from "@omni/db";
import { WhatsAppError, type FigurinhaNaMensagem } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, count, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getPonteDeAcoes, getWhatsApp } from "../server/whatsapp.ts";
import { enviarPeloWhatsApp } from "../server/whatsapp-envio.ts";
import { ErroParaTela } from "./erros.ts";
import { conferirSom, type TipoDoSom } from "./figurinha-com-som.ts";

/**
 * Figurinhas (08/12/2026; 0095, 0119): tudo guardado no Omni, só a pessoa vê.
 * - Minhas: as que ela guardou (criadas de uma imagem, guardadas de uma recebida) e as favoritas do
 *   celular, copiadas para cá por `atualizarFigurinhas` (o arquivo no WhatsApp vence; a cópia não).
 * - Recentes: as 8 últimas que ela mandou, pelo Omni ou pelo celular (fila: o gatilho da 0119 tira
 *   a mais antiga que não está guardada).
 * - Pastas: cada figurinha guardada pode estar numa pasta; a capa é escolhida entre as da pasta.
 * Enviar passa pelo mesmo caminho das mensagens (limite, registro, ensaio/real).
 * - Com som (18/12/2026; 0125): a figurinha guarda também o som (até 1 MB e 30 s). A mesma imagem com
 *   e sem som são figurinhas diferentes; a com som sai pela ponte, como o WhatsApp manda.
 */

const MAX_FIGURINHAS = 500;
const MAX_PASTAS = 50;
const RECENTES = 8;
const MAX_BYTES = 1024 * 1024;
/** Favoritas do celular: copiadas no máximo a cada 10 min (a ponte também guarda a lista por 10 min). */
const COPIA_DO_CELULAR_MS = 10 * 60_000;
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

/** O som de uma figurinha com som, já conferido (formato, tamanho e duração do WhatsApp). */
type Som = { conteudo: Buffer; tipo: TipoDoSom; segundos: number };

/** A identidade da figurinha: a imagem e, na com som, também o som (as duas versões ficam separadas). */
const identidade = (imagem: Buffer, som?: Som | null) => (som ? sha(Buffer.concat([imagem, Buffer.from("\0som\0"), som.conteudo])) : sha(imagem));

/** Os campos do som para gravar (sem som, os três vazios). */
const camposDoSom = (som?: Som | null) => ({ som: som?.conteudo ?? null, somMimetype: som?.tipo ?? null, somSegundos: som?.segundos ?? null });

function somOuNada(conteudo: Buffer, segundos?: number | null): Som | null {
  const r = conferirSom(conteudo, segundos);
  return "erro" in r ? null : { conteudo, tipo: r.tipo, segundos: r.segundos };
}

export type Figurinhas = {
  /** As 8 últimas que a pessoa mandou, a mais nova primeiro. `som`: segundos do som (null: sem som). */
  recentes: Array<{ id: string; guardada: boolean; som: number | null }>;
  /** As guardadas, a mais nova primeiro. */
  minhas: Array<{ id: string; pastaId: string | null; doCelular: boolean; som: number | null }>;
  /** `capaId`: a escolhida, se ainda está na pasta; senão, a mais nova da pasta. */
  pastas: Array<{ id: string; nome: string; capaId: string | null; total: number }>;
};

export const minhasFigurinhas = createServerFn({ method: "GET" }).handler(async (): Promise<Figurinhas> => {
  const personId = await pessoa();
  return withPerson(getPool(), personId, async (db) => {
    const recentes = await db
      .select({ id: f.id, guardada: sql<boolean>`${f.salvaEm} IS NOT NULL`, som: f.somSegundos })
      .from(f)
      .where(and(eq(f.personId, personId), isNotNull(f.usadaEm)))
      .orderBy(desc(f.usadaEm), asc(f.id))
      .limit(RECENTES);
    const minhas = await db
      .select({ id: f.id, pastaId: f.pastaId, doCelular: sql<boolean>`${f.celularId} IS NOT NULL`, som: f.somSegundos })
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

/** Bytes de uma figurinha recebida (a mensagem que a pessoa vê, pelo número dela) e, na com som, o som. */
async function daMensagem(personId: string, mensagemId: string): Promise<{ conteudo: Buffer; mimetype: string; som: Som | null }> {
  const [m] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ waId: schema.whatsappMessages.waId, tipo: schema.whatsappMessages.kind, instancia: schema.whatsappNumbers.instanceName, detalhe: schema.whatsappMessages.detail })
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
    let som: Som | null = null;
    if (m.detalhe?.som) {
      const s = await w.whatsapp.midia(m.instancia, m.waId, { som: true });
      som = somOuNada(s.conteudo, m.detalhe.som.segundos);
      if (!som) throw new ErroParaTela("O som desta figurinha está num formato que o Omni não guarda.");
    }
    return { conteudo: r.conteudo, mimetype: tipo, som };
  } catch (error) {
    if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não entregou a figurinha agora. Tente de novo.");
    throw error;
  }
}

const IMAGEM = z.string().max(1_400_000, "Imagem de até 1 MB.").regex(/^[A-Za-z0-9+/]+=*$/, "Imagem inválida.");
/** O som preparado pela tela (a ponte já converteu): Ogg Opus ou MP4/M4A, até 1 MB e 30 s. */
const SOM = z.object({
  base64: z.string().max(1_400_000, "Som de até 1 MB.").regex(/^[A-Za-z0-9+/]+=*$/, "Som inválido."),
  segundos: z.number().int().min(1).max(30).optional(),
});

function somDaTela(som: z.infer<typeof SOM>): Som {
  const b = Buffer.from(som.base64, "base64");
  const r = conferirSom(b, som.segundos);
  if ("erro" in r) throw new ErroParaTela(r.erro);
  return { conteudo: b, tipo: r.tipo, segundos: r.segundos };
}

/**
 * Guarda nas minhas: uma imagem (PNG, JPEG ou WebP até 1 MB), com som ou sem; uma figurinha recebida
 * (com o som, se tem); ou uma das minhas com um som novo (vira outra figurinha, a original fica).
 * Na pasta, se vier.
 */
export const guardarFigurinha = createServerFn({ method: "POST" })
  .validator(
    z.union([
      z.object({ imagem: IMAGEM, som: SOM.optional(), pastaId: z.uuid().nullish() }),
      z.object({ mensagemId: z.uuid(), pastaId: z.uuid().nullish() }),
      z.object({ figurinhaId: z.uuid(), som: SOM, pastaId: z.uuid().nullish() }),
    ]),
  )
  .handler(async ({ data }): Promise<{ id: string }> => {
    const personId = await pessoa();
    const { conteudo, mimetype, som } =
      "imagem" in data
        ? (() => {
            const b = Buffer.from(data.imagem, "base64");
            const t = tipoDaImagem(b);
            if (!t || b.length > MAX_BYTES) throw new ErroParaTela("Use uma imagem PNG, JPG ou WebP de até 1 MB.");
            return { conteudo: b, mimetype: t, som: data.som ? somDaTela(data.som) : null };
          })()
        : "figurinhaId" in data
          ? await (async () => {
              const [x] = await withPerson(getPool(), personId, (db) => db.select({ imagem: f.imagem, mimetype: f.mimetype }).from(f).where(eq(f.id, data.figurinhaId)));
              if (!x) throw new ErroParaTela("Figurinha não encontrada.");
              return { conteudo: x.imagem, mimetype: x.mimetype, som: somDaTela(data.som) };
            })()
          : await daMensagem(personId, data.mensagemId);
    const pastaId = data.pastaId ?? null;
    return withPerson(getPool(), personId, async (db) => {
      if ((await guardadas(db, personId)) >= MAX_FIGURINHAS) throw cheia();
      if (pastaId && !(await db.select({ id: pastas.id }).from(pastas).where(eq(pastas.id, pastaId))).length) throw new ErroParaTela("Pasta não encontrada.");
      const [r] = await db
        .insert(f)
        .values({ personId, imagem: conteudo, mimetype, sha256: identidade(conteudo, som), salvaEm: new Date(), pastaId, ...camposDoSom(som) })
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

/** Manda uma figurinha (minha ou recente) na conversa, com o som se ela tem; ela vai para o começo das Recentes. */
export const enviarFigurinha = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), id: z.uuid() }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    const [x] = await withPerson(getPool(), personId, (db) =>
      db.select({ imagem: f.imagem, mimetype: f.mimetype, som: f.som, somSegundos: f.somSegundos }).from(f).where(eq(f.id, data.id)),
    );
    if (!x) throw new ErroParaTela("Figurinha não encontrada.");
    const r = await enviarPeloWhatsApp(personId, data.chatId, "", {
      conteudo: x.imagem,
      mimetype: x.mimetype,
      nome: "figurinha.webp",
      figurinha: true,
      ...(x.som && x.somSegundos ? { som: { conteudo: x.som, segundos: x.somSegundos } } : {}),
    });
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
/** Favorita que o celular não reenviou (ou outra falha da ponte) em cada tentativa: depois de 3, não volta. */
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
  const enviadas = await enviadasPeloCelular(personId, n.instancia, e?.enviadasLidasAte ?? null, prazo);
  const favoritas = await favoritasDoCelular(personId, n, e, forcar, prazo);
  return { novas: enviadas + favoritas.novas, celular: favoritas.celular };
}

/**
 * As figurinhas das mensagens guardadas na Evolution (08/12/2026): o histórico do pareamento e as que
 * chegaram depois. O Omni guarda só as conversas — o histórico das mensagens fica no aparelho do dono
 * e na Evolution —, então é daqui que vêm as que a pessoa mandou antes de conectar e a mensagem por
 * onde o celular reenvia a favorita cujo arquivo saiu do servidor do WhatsApp. Guardadas por 5 min:
 * o painel chama várias vezes seguidas.
 */
const DAS_MENSAGENS_MS = 5 * 60_000;
const dasMensagens = new Map<string, { em: number; lista: Promise<FigurinhaNaMensagem[]> }>();
function figurinhasDasMensagens(instancia: string): Promise<FigurinhaNaMensagem[]> {
  const w = getWhatsApp();
  if (!w) return Promise.resolve([]);
  const guardada = dasMensagens.get(instancia);
  if (guardada && Date.now() - guardada.em < DAS_MENSAGENS_MS) return guardada.lista;
  const lista = w.whatsapp.figurinhasDasMensagens(instancia).catch((error: unknown) => {
    dasMensagens.delete(instancia);
    throw error;
  });
  dasMensagens.set(instancia, { em: Date.now(), lista });
  return lista;
}

/**
 * As figurinhas que a pessoa mandou pelo celular entram nas Recentes (as do Omni já entraram no envio),
 * também as de antes de conectar: das mais novas, uma por figurinha, até as 8.
 */
async function enviadasPeloCelular(personId: string, instancia: string, lidasAte: Date | null, prazo: number): Promise<number> {
  const w = getWhatsApp();
  if (!w) return 0;
  let todas: FigurinhaNaMensagem[];
  try {
    todas = await figurinhasDasMensagens(instancia);
  } catch (error) {
    if (error instanceof WhatsAppError) return 0;
    throw error;
  }
  const vistas = new Set<string>();
  const minhas: FigurinhaNaMensagem[] = [];
  for (const x of todas) {
    if (!x.deMim || x.lottie || (lidasAte && x.em <= lidasAte) || vistas.has(x.sha256)) continue;
    vistas.add(x.sha256);
    minhas.push(x);
    if (minhas.length >= RECENTES * 3) break;
  }
  if (!minhas.length) return 0;
  // As animadas do WhatsApp (Lottie) o Omni ainda não manda; as enviadas pelo Omni já estão.
  const doOmni = new Set(
    await withPerson(getPool(), personId, async (db) =>
      (
        await db
          .select({ waId: schema.whatsappOutbox.waId })
          .from(schema.whatsappOutbox)
          .where(inArray(schema.whatsappOutbox.waId, minhas.map((x) => x.waId)))
      ).map((x) => x.waId),
    ),
  );
  const candidatas = minhas.filter((x) => !doOmni.has(x.waId)).slice(0, RECENTES);
  let novas = 0;
  let lidas: Date | null = null;
  for (const c of candidatas.reverse()) {
    if (Date.now() > prazo) break;
    try {
      const r = await w.whatsapp.midia(instancia, c.waId, { sinal: AbortSignal.timeout(Math.max(1_000, prazo - Date.now())) });
      const tipo = tipoDaImagem(r.conteudo);
      // Com som: o som também (sem ele, a figurinha não é a mesma que a pessoa mandou).
      const som = c.som ? somOuNada((await w.whatsapp.midia(instancia, c.waId, { som: true, sinal: AbortSignal.timeout(Math.max(1_000, prazo - Date.now())) })).conteudo) : null;
      if (tipo && r.conteudo.length <= MAX_BYTES && (!c.som || som)) {
        await withPerson(getPool(), personId, (db) =>
          db
            .insert(f)
            .values({ personId, imagem: r.conteudo, mimetype: tipo, sha256: identidade(r.conteudo, som), usadaEm: c.em, ...camposDoSom(som) })
            .onConflictDoUpdate({ target: [f.personId, f.sha256], set: { usadaEm: sql`greatest(${f.usadaEm}, excluded.usada_em)` } }),
        );
        novas++;
      }
    } catch (error) {
      // Arquivo que nem o celular reenvia (ou o prazo acabou): fica de fora, não tenta de novo.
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

/**
 * O arquivo de uma favorita do celular. Pela ponte, do servidor do WhatsApp; se ele já saiu de lá
 * (404, o mais comum nas favoritas antigas), pela mensagem em que a figurinha veio, com o mesmo
 * SHA-256: a Evolution pede ao celular que a envie de novo (patch-reenvio-pedido da imagem).
 * "nao_volta": sem arquivo em lugar nenhum (ou grande demais); "falhou": tentar de novo depois;
 * "sem_contar": a ponte fora do ar ou o prazo acabou, não conta contra a figurinha.
 */
async function baixarFavorita(
  ponte: NonNullable<ReturnType<typeof getPonteDeAcoes>>,
  n: { instancia: string; telefone: string },
  x: { id: string; som: boolean },
  prazo: number,
): Promise<{ imagem: Buffer; som: Som | null } | "nao_volta" | "falhou" | "sem_contar"> {
  const id = x.id;
  let daPonte: Buffer | null = null;
  try {
    const r = await ponte.figurinha(n.telefone, id);
    const som = r.som ? somOuNada(r.som.conteudo, r.som.segundos) : null;
    // Favorita com som: o som veio junto (ou o arquivo dele saiu do WhatsApp; tenta pela mensagem).
    if (!x.som || som) return { imagem: r.conteudo, som };
    daPonte = r.conteudo;
  } catch (error) {
    if (!(error instanceof WhatsAppError)) throw error;
    if (error.status === 413) return "nao_volta";
    if (error.status === 503) return "sem_contar";
    if (error.status !== 404) return "falhou";
  }
  const w = getWhatsApp();
  const semOSom = daPonte ? { imagem: daPonte, som: null } : null;
  if (!w) return semOSom ?? "nao_volta";
  let mensagens: FigurinhaNaMensagem[];
  try {
    mensagens = (await figurinhasDasMensagens(n.instancia)).filter((m) => m.sha256 === id && !m.lottie && (!daPonte || m.som)).slice(0, 2);
  } catch (error) {
    if (error instanceof WhatsAppError) return semOSom ?? "sem_contar";
    throw error;
  }
  if (!mensagens.length) return semOSom ?? "nao_volta";
  for (const m of mensagens) {
    if (Date.now() > prazo) return semOSom ?? "sem_contar";
    try {
      const sinal = () => AbortSignal.timeout(Math.max(1_000, prazo - Date.now()));
      const imagem = daPonte ?? (await w.whatsapp.midia(n.instancia, m.waId, { sinal: sinal() })).conteudo;
      const som = m.som ? somOuNada((await w.whatsapp.midia(n.instancia, m.waId, { som: true, sinal: sinal() })).conteudo) : null;
      return { imagem, som };
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
    }
  }
  if (semOSom) return semOSom;
  // O celular não reenviou (sem o arquivo, fora do ar ou em segundo plano): de novo na próxima, até 3 vezes.
  return Date.now() > prazo ? "sem_contar" : "falhou";
}

/** As favoritas do celular (app state, pela ponte) são copiadas para as minhas. */
async function favoritasDoCelular(
  personId: string,
  n: { instancia: string; telefone: string },
  e: typeof estado.$inferSelect | undefined,
  forcar: boolean,
  prazo: number,
): Promise<{ novas: number; celular: Atualizacao["celular"] }> {
  const ponte = getPonteDeAcoes();
  if (!ponte) return { novas: 0, celular: "sem_ponte" };
  if (!forcar && e?.celularCopiadoEm && Date.now() - e.celularCopiadoEm.getTime() < COPIA_DO_CELULAR_MS) return { novas: 0, celular: "em_dia" };
  let lista: Awaited<ReturnType<typeof ponte.figurinhas>>;
  try {
    lista = await ponte.figurinhas(n.telefone, forcar);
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
  // Três por vez: cada uma é um download do WhatsApp (ou um pedido ao celular).
  const trabalhar = async () => {
    while (proxima < faltam.length && Date.now() < prazo) {
      const x = faltam[proxima++]!;
      const chave = `${personId}:${x.id}`;
      const r = await baixarFavorita(ponte, n, x, prazo);
      if (typeof r === "object") {
        falhasDoCelular.delete(chave);
        const tipo = tipoDaImagem(r.imagem);
        if (!tipo || r.imagem.length > MAX_BYTES) {
          naoVoltam.push(x.id);
          continue;
        }
        await withPerson(getPool(), personId, (db) =>
          db
            .insert(f)
            .values({ personId, imagem: r.imagem, mimetype: tipo, sha256: identidade(r.imagem, r.som), salvaEm: new Date(), celularId: x.id, ...camposDoSom(r.som) })
            .onConflictDoUpdate({ target: [f.personId, f.sha256], set: { salvaEm: sql`coalesce(${f.salvaEm}, now())`, celularId: sql`coalesce(${f.celularId}, excluded.celular_id)` } }),
        );
        novas++;
        continue;
      }
      if (r === "nao_volta") {
        falhasDoCelular.delete(chave);
        naoVoltam.push(x.id);
        continue;
      }
      if (r === "sem_contar") {
        falhou = true;
        continue;
      }
      const falhas = (falhasDoCelular.get(chave) ?? 0) + 1;
      if (falhas >= MAX_FALHAS) {
        naoVoltam.push(x.id);
        falhasDoCelular.delete(chave);
      } else {
        falhasDoCelular.set(chave, falhas);
        falhou = true;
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
