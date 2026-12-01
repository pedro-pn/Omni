/**
 * Contatos para escolher (nova conversa, novo grupo, enviar contato), 01/12/2026: os da Evolution
 * pelo telefone — também os que vêm pelo @lid com o telefone em `outro` (patch-lid) — e a agenda
 * salva no celular (0088), cujo nome vale mais. Sem telefone, fica de fora (o @lid sozinho não dá
 * para chamar).
 */
export type ContatoWhatsApp = { jid: string; telefone: string; nome: string | null };

export function juntarContatosDoWhatsApp(
  daEvolution: Array<{ jid: string; nome: string | null; outro: string | null }>,
  agenda: Array<{ jid: string; phone: string | null; nome: string | null }>,
): ContatoWhatsApp[] {
  const porTelefone = new Map<string, ContatoWhatsApp>();
  for (const c of daEvolution) {
    const pn = c.jid.endsWith("@s.whatsapp.net") ? c.jid : c.outro?.endsWith("@s.whatsapp.net") ? c.outro : null;
    const telefone = pn?.split("@")[0];
    if (!telefone || !/^\d{8,15}$/.test(telefone)) continue;
    const ja = porTelefone.get(telefone);
    if (!ja) porTelefone.set(telefone, { jid: `${telefone}@s.whatsapp.net`, telefone, nome: c.nome });
    else if (!ja.nome && c.nome) ja.nome = c.nome;
  }
  for (const a of agenda) {
    const telefone = (a.phone ?? "").replace(/\D/g, "") || (a.jid.endsWith("@s.whatsapp.net") ? a.jid.split("@")[0]! : "");
    if (!/^\d{8,15}$/.test(telefone)) continue;
    porTelefone.set(telefone, { jid: `${telefone}@s.whatsapp.net`, telefone, nome: a.nome?.trim() || porTelefone.get(telefone)?.nome || null });
  }
  // Com nome primeiro (A–Z), depois só número. ("~" não servia: na ordem do português os símbolos
  // vêm antes das letras, e os sem nome tomavam o começo da lista.)
  return [...porTelefone.values()].sort(
    (a, b) => Number(!a.nome) - Number(!b.nome) || (a.nome && b.nome ? a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }) : 0) || a.telefone.localeCompare(b.telefone),
  );
}
