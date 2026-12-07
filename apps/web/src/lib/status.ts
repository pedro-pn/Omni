import { nomeDoAutor, type Agenda } from "./nomes-whatsapp.ts";

/**
 * Status do WhatsApp agrupados por quem postou (0101), como no WhatsApp Web: os meus à parte e os
 * dos contatos com os não vistos primeiro. Cada contato leva a conversa com ele (pelo número ou
 * pelo @lid), para o anel verde na foto; o mesmo contato que chegou uma vez pelo número e outra
 * pelo @lid fica num grupo só quando a conversa liga os dois.
 */

export type StatusNaTela = { id: string; tipo: "texto" | "imagem" | "video" | "audio" | "outro"; texto: string | null; fundo: string | null; em: string; visto: boolean };
export type StatusDeAlguem = {
  chave: string;
  nome: string;
  meu: boolean;
  status: StatusNaTela[];
  ultimaEm: string;
  naoVistos: number;
  /** A conversa com quem postou (pelo número ou pelo @lid), para o anel verde na foto; null sem conversa. */
  conversaId: string | null;
};

export type LinhaDeStatus = {
  id: string;
  numberId: string;
  fromMe: boolean;
  authorJid: string | null;
  authorName: string | null;
  kind: StatusNaTela["tipo"];
  body: string | null;
  background: string | null;
  postedAt: Date;
  seenAt: Date | null;
};
export type ConversaDoAutor = { id: string; numberId: string; jid: string; lid: string | null };

/** `linhas` em ordem de postagem (a mais antiga primeiro). */
export function agruparStatus(linhas: LinhaDeStatus[], conversas: ConversaDoAutor[], agenda: Agenda | null): { meus: StatusDeAlguem | null; contatos: StatusDeAlguem[] } {
  // Autor (número ou @lid, em cada número) → conversa com ele.
  const conversaDe = new Map<string, string>();
  for (const c of conversas) {
    conversaDe.set(`${c.numberId}|${c.jid}`, c.id);
    if (c.lid) conversaDe.set(`${c.numberId}|${c.lid}`, c.id);
  }
  const porAutor = new Map<string, StatusDeAlguem>();
  for (const l of linhas) {
    if (!l.fromMe && !l.authorJid) continue;
    const conversaId = l.fromMe ? null : (conversaDe.get(`${l.numberId}|${l.authorJid}`) ?? null);
    const chave = l.fromMe ? "eu" : conversaId ? `c:${conversaId}` : `${l.numberId}|${l.authorJid}`;
    const n = l.fromMe ? null : nomeDoAutor(l.authorJid, l.authorName, agenda);
    const g = porAutor.get(chave) ?? {
      chave,
      nome: l.fromMe ? "Meu status" : (n?.perfil ?? n?.autor ?? "Contato"),
      meu: l.fromMe,
      status: [],
      ultimaEm: "",
      naoVistos: 0,
      conversaId,
    };
    g.status.push({ id: l.id, tipo: l.kind, texto: l.body, fundo: l.background, em: l.postedAt.toISOString(), visto: Boolean(l.seenAt) || l.fromMe });
    g.ultimaEm = l.postedAt.toISOString();
    if (!l.seenAt && !l.fromMe) g.naoVistos += 1;
    porAutor.set(chave, g);
  }
  const contatos = [...porAutor.values()].filter((g) => !g.meu).sort((a, b) => Number(b.naoVistos > 0) - Number(a.naoVistos > 0) || b.ultimaEm.localeCompare(a.ultimaEm));
  return { meus: porAutor.get("eu") ?? null, contatos };
}
