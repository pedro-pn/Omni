import { schema, type Db } from "@omni/db";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { nomeDaMencao, type Agenda, type Mencao } from "../lib/nomes-whatsapp.ts";
import { getPonteDeAcoes, getWhatsApp } from "./whatsapp.ts";

/**
 * Marcações nos grupos: o texto traz "@<id>", muitas vezes o @lid (um número que não é o
 * telefone). O telefone vem do que o Omni já sabe (agenda, conversas) e, para o resto, do
 * mapeamento que a sessão do número guarda (ponte de ações) — com cache, e sem atrasar a tela
 * quando a ponte não responde.
 */

const CACHE = new Map<string, { tel: string | null; ate: number }>();
const DIA = 24 * 3600_000;
let ponteFalhouAte = 0;
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

async function telefonesDosLids(db: Db, numero: { id: string; phone: string | null }, lids: string[]): Promise<{ mapa: Map<string, string | null>; eu: string | null }> {
  const mapa = new Map<string, string | null>();
  let eu: string | null = (CACHE.get(`${numero.id}|eu`)?.tel ?? null) || null;
  if (!lids.length) return { mapa, eu };
  const [contatos, conversas] = await Promise.all([
    db
      .select({ lid: schema.whatsappContacts.lid, phone: schema.whatsappContacts.phone, jid: schema.whatsappContacts.jid })
      .from(schema.whatsappContacts)
      .where(and(eq(schema.whatsappContacts.numberId, numero.id), inArray(schema.whatsappContacts.lid, lids))),
    db
      .select({ lid: schema.whatsappChats.lid, phone: schema.whatsappChats.phone, jid: schema.whatsappChats.jid })
      .from(schema.whatsappChats)
      .where(and(eq(schema.whatsappChats.numberId, numero.id), eq(schema.whatsappChats.isGroup, false), inArray(schema.whatsappChats.lid, lids))),
  ]);
  for (const x of [...contatos, ...conversas]) {
    const tel = digitos(x.phone) || (x.jid.endsWith("@s.whatsapp.net") ? digitos(x.jid.split("@")[0]) : "");
    if (x.lid && /^\d{8,15}$/.test(tel)) mapa.set(x.lid, tel);
  }
  const agora = Date.now();
  const faltam: string[] = [];
  for (const lid of lids) {
    if (mapa.has(lid)) continue;
    const c = CACHE.get(`${numero.id}|${lid}`);
    if (c && c.ate > agora) mapa.set(lid, c.tel);
    else faltam.push(lid);
  }
  const ponte = getPonteDeAcoes();
  if ((faltam.length || !CACHE.has(`${numero.id}|eu`)) && ponte && numero.phone && ponteFalhouAte < agora) {
    try {
      const r = await ponte.lids(numero.phone, faltam);
      for (const lid of faltam) {
        const tel = r.mapa[lid] ?? null;
        mapa.set(lid, tel);
        CACHE.set(`${numero.id}|${lid}`, { tel, ate: agora + (tel ? DIA : 10 * 60_000) });
      }
      eu = r.eu;
      CACHE.set(`${numero.id}|eu`, { tel: r.eu ?? "", ate: agora + DIA });
    } catch {
      ponteFalhouAte = agora + 60_000;
    }
    if (CACHE.size > 20_000) CACHE.clear();
  }
  return { mapa, eu };
}

/**
 * O telefone de cada @lid pelos participantes do grupo (a Evolution manda o phoneNumber de cada
 * um): cobre quem a sessão ainda não mapeou (01/12/2026). Cache de 10 min por grupo; a tela espera
 * no máximo ESPERA_MS — se a Evolution demorar, a lista chega para a próxima abertura.
 */
const GRUPOS = new Map<string, { ate: number; mapa: Promise<Map<string, string>> }>();
const ESPERA_MS = 2500;
async function lidsDoGrupo(numero: { id: string; instancia: string }, grupoJid: string, esperaMs = ESPERA_MS): Promise<Map<string, string>> {
  const w = getWhatsApp();
  if (!w) return new Map();
  const chave = `${numero.id}|${grupoJid}`;
  const agora = Date.now();
  let c = GRUPOS.get(chave);
  if (!c || c.ate < agora) {
    const mapa = w.whatsapp.dadosDoGrupo(numero.instancia, grupoJid).then(
      (g) => new Map((g?.participantes ?? []).flatMap((p) => (p.jid.endsWith("@lid") && p.telefone ? [[semAparelho(p.jid), p.telefone] as const] : []))),
      () => {
        // Evolution fora: tenta de novo em 2 minutos.
        GRUPOS.set(chave, { ate: Date.now() + 2 * 60_000, mapa: Promise.resolve(new Map()) });
        return new Map<string, string>();
      },
    );
    c = { ate: agora + 10 * 60_000, mapa };
    GRUPOS.set(chave, c);
    if (GRUPOS.size > 2000) GRUPOS.clear();
  }
  return Promise.race([c.mapa, new Promise<Map<string, string>>((ok) => setTimeout(() => ok(new Map()), esperaMs))]);
}
const semAparelho = (jid: string) => jid.replace(/:\d+@/, "@");

/** As marcações de cada mensagem (pelo id da mensagem no Omni), com o nome a mostrar. */
export async function mencoesDasMensagens(
  db: Db,
  conversa: { id?: string; numberId: string; jid?: string; grupo?: boolean },
  linhas: Array<{ id: string; mentions: string[]; authorJid: string | null; authorName: string | null }>,
  agenda: Agenda | null,
  /** Na lista de conversas, não espera a Evolution: usa os participantes já em cache (e busca para a próxima). */
  opcoes: { esperarGrupo?: boolean } = {},
): Promise<Map<string, Mencao[]>> {
  const r = new Map<string, Mencao[]>();
  const jids = [...new Set(linhas.flatMap((x) => x.mentions))];
  if (!jids.length) return r;
  const [numero] = await db
    .select({ id: schema.whatsappNumbers.id, phone: schema.whatsappNumbers.phone, instancia: schema.whatsappNumbers.instanceName })
    .from(schema.whatsappNumbers)
    .where(eq(schema.whatsappNumbers.id, conversa.numberId));
  if (!numero) return r;
  const lids = jids.filter((j) => j.endsWith("@lid"));
  const { mapa, eu } = await telefonesDosLids(db, numero, lids);
  // O que a sessão não sabe: pelos participantes do grupo.
  const semTelefone = lids.filter((l) => !mapa.get(l) && l !== eu);
  if (semTelefone.length && conversa.grupo && conversa.jid) {
    const doGrupo = await lidsDoGrupo(numero, conversa.jid, opcoes.esperarGrupo === false ? 0 : ESPERA_MS);
    for (const lid of semTelefone) {
      const tel = doGrupo.get(lid);
      if (tel) {
        mapa.set(lid, tel);
        CACHE.set(`${numero.id}|${lid}`, { tel, ate: Date.now() + DIA });
      }
    }
  }
  const telefoneDe = (jid: string) => (jid.endsWith("@lid") ? (mapa.get(jid) ?? null) : digitos(jid.split("@")[0]) || null);
  const telefones = [...new Set(jids.map(telefoneDe).filter((t): t is string => Boolean(t)))];
  const conversas = telefones.length
    ? await db
        .select({ phone: schema.whatsappChats.phone, name: schema.whatsappChats.name, manual: schema.whatsappChats.nameManual })
        .from(schema.whatsappChats)
        .where(and(eq(schema.whatsappChats.numberId, conversa.numberId), eq(schema.whatsappChats.isGroup, false), inArray(schema.whatsappChats.phone, telefones)))
    : [];
  const nomes = new Map(conversas.map((c) => [c.phone, c]));
  // Nome de perfil de quem já escreveu nesta conversa (pelo telefone ou pelo @lid do autor), também
  // fora das mensagens da página.
  const perfis = new Map<string, string>();
  const autores = [...new Set([...telefones.map((t) => `${t}@s.whatsapp.net`), ...lids])];
  if (conversa.id && autores.length) {
    const m = schema.whatsappMessages;
    const escritos = await db
      .selectDistinctOn([m.authorJid], { jid: m.authorJid, nome: m.authorName })
      .from(m)
      .where(and(eq(m.chatId, conversa.id), inArray(m.authorJid, autores), isNotNull(m.authorName)))
      .orderBy(m.authorJid, desc(m.sentAt));
    for (const x of escritos) if (x.jid && x.nome) perfis.set(digitos(x.jid.split("@")[0]), x.nome);
  }
  for (const x of linhas) if (x.authorJid && x.authorName) perfis.set(digitos(x.authorJid.split("@")[0]), x.authorName);
  const meu = digitos(numero.phone);
  const porJid = new Map<string, Mencao | null>();
  for (const jid of jids) {
    const telefone = telefoneDe(jid);
    const c = telefone ? nomes.get(telefone) : undefined;
    porJid.set(
      jid,
      nomeDaMencao(
        {
          jid,
          telefone,
          eu: jid === eu || (Boolean(meu) && telefone === meu),
          nomeDaConversa: c?.name ?? null,
          nomeManual: c?.manual ?? false,
          perfil: (telefone ? perfis.get(telefone) : undefined) ?? perfis.get(digitos(jid.split("@")[0])) ?? null,
        },
        agenda,
      ),
    );
  }
  for (const x of linhas) {
    const ms = x.mentions.flatMap((j) => {
      const m = porJid.get(j);
      return m ? [m] : [];
    });
    if (ms.length) r.set(x.id, ms);
  }
  return r;
}

/**
 * A prévia das conversas (lista, Tudo, missões) com as marcações pelo nome (01/12/2026): a prévia é o
 * texto cru da última mensagem ("@<id>"); as marcações vêm da mensagem mais recente que tem alguma.
 */
export async function previasComNomes(
  db: Db,
  itens: Array<{ id: string; numberId: string; jid: string; grupo: boolean; previa: string | null; agenda: Agenda | null }>,
): Promise<Map<string, string>> {
  const r = new Map<string, string>();
  const alvo = itens.filter((i) => i.previa && /@\d{5,20}/.test(i.previa)).slice(0, 100);
  if (!alvo.length) return r;
  const m = schema.whatsappMessages;
  const ultimas = await db
    .selectDistinctOn([m.chatId], { chatId: m.chatId, mentions: m.mentions })
    .from(m)
    .where(and(inArray(m.chatId, alvo.map((i) => i.id)), sql`cardinality(${m.mentions}) > 0`))
    .orderBy(m.chatId, desc(m.sentAt));
  const porChat = new Map(ultimas.map((u) => [u.chatId, u.mentions]));
  await Promise.all(
    alvo.map(async (i) => {
      const mentions = porChat.get(i.id);
      if (!mentions?.length) return;
      const ms = (await mencoesDasMensagens(db, i, [{ id: i.id, mentions, authorJid: null, authorName: null }], i.agenda, { esperarGrupo: false })).get(i.id) ?? [];
      const nomes = new Map(ms.map((x) => [x.chave, x.nome]));
      r.set(i.id, i.previa!.replace(/@(\d{5,20})/g, (todo, chave: string) => (nomes.has(chave) ? `@${nomes.get(chave)}` : todo)));
    }),
  );
  return r;
}
