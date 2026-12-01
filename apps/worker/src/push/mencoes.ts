import { formatarTelefone } from "@omni/core";
import { schema, type Db } from "@omni/db";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

/**
 * Marcações no texto da notificação do WhatsApp (01/12/2026): "@<id>" (muitas vezes o @lid, um
 * número que não é o telefone) vira o nome, só pelo banco: telefone do @lid pela agenda e pelas
 * conversas do número; nome pela agenda, pela conversa com a pessoa ou pelo nome de perfil de
 * quem já escreveu na conversa. Sem nada, fica como veio.
 */
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

export async function trocarMencoes(db: Db, numberId: string, chatId: string, texto: string, mencoes: string[]): Promise<string> {
  if (!mencoes.length || !/@\d{5,20}/.test(texto)) return texto;
  const lids = mencoes.filter((j) => j.endsWith("@lid"));
  const telDoLid = new Map<string, string>();
  if (lids.length) {
    const [contatos, conversas] = await Promise.all([
      db
        .select({ lid: schema.whatsappContacts.lid, phone: schema.whatsappContacts.phone })
        .from(schema.whatsappContacts)
        .where(and(eq(schema.whatsappContacts.numberId, numberId), inArray(schema.whatsappContacts.lid, lids))),
      db
        .select({ lid: schema.whatsappChats.lid, phone: schema.whatsappChats.phone })
        .from(schema.whatsappChats)
        .where(and(eq(schema.whatsappChats.numberId, numberId), eq(schema.whatsappChats.isGroup, false), inArray(schema.whatsappChats.lid, lids))),
    ]);
    for (const x of [...contatos, ...conversas]) if (x.lid && /^\d{8,15}$/.test(digitos(x.phone))) telDoLid.set(x.lid, digitos(x.phone));
  }
  const telefoneDe = (jid: string) => (jid.endsWith("@lid") ? (telDoLid.get(jid) ?? null) : digitos(jid.split("@")[0]) || null);
  const telefones = [...new Set(mencoes.map(telefoneDe).filter((t): t is string => Boolean(t)))];
  const jidsDosAutores = [...new Set([...telefones.map((t) => `${t}@s.whatsapp.net`), ...lids])];
  const [agenda, conversas, autores] = await Promise.all([
    telefones.length
      ? db
          .select({ phone: schema.whatsappContacts.phone, nome: schema.whatsappContacts.savedName })
          .from(schema.whatsappContacts)
          .where(and(eq(schema.whatsappContacts.numberId, numberId), inArray(schema.whatsappContacts.phone, telefones)))
      : [],
    telefones.length
      ? db
          .select({ phone: schema.whatsappChats.phone, nome: schema.whatsappChats.name })
          .from(schema.whatsappChats)
          .where(and(eq(schema.whatsappChats.numberId, numberId), eq(schema.whatsappChats.isGroup, false), inArray(schema.whatsappChats.phone, telefones)))
      : [],
    jidsDosAutores.length
      ? db
          .selectDistinctOn([schema.whatsappMessages.authorJid], { jid: schema.whatsappMessages.authorJid, nome: schema.whatsappMessages.authorName })
          .from(schema.whatsappMessages)
          .where(and(eq(schema.whatsappMessages.chatId, chatId), inArray(schema.whatsappMessages.authorJid, jidsDosAutores), isNotNull(schema.whatsappMessages.authorName)))
          .orderBy(schema.whatsappMessages.authorJid, desc(schema.whatsappMessages.sentAt))
      : [],
  ]);
  const porTelefone = new Map<string, string>();
  for (const c of conversas) if (c.phone && c.nome) porTelefone.set(digitos(c.phone), c.nome);
  // A agenda do celular vale mais que o nome da conversa.
  for (const c of agenda) if (c.phone && c.nome) porTelefone.set(digitos(c.phone), c.nome);
  const perfil = new Map<string, string>();
  for (const a of autores) if (a.jid && a.nome) perfil.set(digitos(a.jid.split("@")[0]), a.nome);
  const nomes = new Map<string, string>();
  for (const jid of mencoes) {
    const chave = jid.split("@")[0]!;
    const tel = telefoneDe(jid);
    const nome = (tel && porTelefone.get(tel)) || (tel && perfil.get(tel) ? `~ ${perfil.get(tel)}` : null) || (perfil.get(chave) ? `~ ${perfil.get(chave)}` : null) || (tel ? formatarTelefone(tel) : null);
    if (nome) nomes.set(chave, nome);
  }
  return texto.replace(/@(\d{5,20})/g, (todo, chave: string) => (nomes.has(chave) ? `@${nomes.get(chave)}` : todo));
}
