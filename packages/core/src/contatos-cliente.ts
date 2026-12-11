import { telefoneCanonico } from "./contatos.ts";
import type { LadoParticipante, OrigemParticipante } from "./participantes.ts";

/**
 * Contatos do cliente na missão (aba Contatos, 11/12/2026): as pessoas que o Prisma liga à
 * missão (contato principal e pessoas das oportunidades, participantes enviados pelo Omni)
 * juntas com os participantes do lado do cliente que o Omni achou nos e-mails e nos grupos do
 * WhatsApp da missão. Junta só pelo mesmo e-mail ou pelo mesmo telefone, nunca pelo nome.
 */

/** Papéis da pessoa na oportunidade, como o Prisma mostra (`stakeholderRoleOptions`). */
const PAPEIS: Record<string, string> = {
  requester: "Requisitante",
  buyer: "Comprador",
  contract_manager: "Gestor do contrato",
  commissioning_manager: "Gerente de comissionamento",
  commissioning_supervisor: "Supervisor de comissionamento",
  technical_specifier: "Especificador técnico",
  decision_maker: "Decisor",
  end_user: "Usuário do serviço",
  other: "Outro papel",
};

/** Nome do papel; "ainda não mapeado" e desconhecidos ficam de fora. */
export const nomeDoPapel = (papel: string): string | null => PAPEIS[papel] ?? null;

export type OrigemContatoCliente = "oportunidade" | "pessoa" | "participante" | "emails" | "whatsapp";

export type ContatoDoPrisma = {
  contactId: string;
  nome: string | null;
  cargo: string | null;
  empresa: string | null;
  emails: string[];
  telefones: string[];
  origem: "oportunidade" | "pessoa" | "participante";
  papeis: string[];
};

export type ParticipanteParaContato = {
  chave: string;
  nome: string | null;
  cargo: string | null;
  empresa: string | null;
  email: string | null;
  telefone: string | null;
  lado: LadoParticipante;
  setor: boolean;
  oculto: boolean;
  origens: OrigemParticipante[];
  /** Contato do Prisma em que este participante foi enviado (Enviar ao Prisma, 0047). */
  prismaId?: string | null;
};

export type ContatoDoCliente = {
  /** `prisma:<id>` ou a chave do participante (`email:…`, `wa:…`). */
  chave: string;
  nome: string | null;
  cargo: string | null;
  empresa: string | null;
  /** Nomes dos papéis nas oportunidades (Prisma). */
  papeis: string[];
  /** Telefones na forma única (`telefoneCanonico`). */
  telefones: string[];
  emails: string[];
  /** Contatos do Prisma juntados aqui (mais de um quando o CRM tem a pessoa repetida). */
  prismaIds: string[];
  origens: OrigemContatoCliente[];
  /** E-mail de setor (compras@, financeiro@…), não de uma pessoa. */
  setor: boolean;
};

const ORDEM_ORIGEM: OrigemContatoCliente[] = ["oportunidade", "pessoa", "participante", "emails", "whatsapp"];
const ORDEM_PAPEL = Object.values(PAPEIS);

const juntar = <T>(lista: T[], novos: Iterable<T>) => {
  for (const n of novos) if (!lista.includes(n)) lista.push(n);
};

export function juntarContatosDoCliente(e: { prisma: ContatoDoPrisma[]; participantes: ParticipanteParaContato[] }): ContatoDoCliente[] {
  const contatos: ContatoDoCliente[] = [];
  const porEmail = new Map<string, ContatoDoCliente>();
  const porTelefone = new Map<string, ContatoDoCliente>();
  const porPrisma = new Map<string, ContatoDoCliente>();

  const indexar = (c: ContatoDoCliente) => {
    for (const x of c.emails) porEmail.set(x, c);
    for (const t of c.telefones) porTelefone.set(t, c);
    for (const id of c.prismaIds) porPrisma.set(id, c);
  };
  const achar = (emails: string[], telefones: string[]) =>
    emails.map((x) => porEmail.get(x)).find(Boolean) ?? telefones.map((t) => porTelefone.get(t)).find(Boolean);
  const completar = (c: ContatoDoCliente, d: { nome: string | null; cargo: string | null; empresa: string | null }) => {
    c.nome ??= d.nome;
    c.cargo ??= d.cargo;
    c.empresa ??= d.empresa;
  };
  const emailsDe = (lista: Array<string | null>) => [...new Set(lista.map((x) => x?.trim().toLowerCase() ?? "").filter((x) => x.includes("@")))];
  const telefonesDe = (lista: Array<string | null>) => [...new Set(lista.map((t) => telefoneCanonico(t)).filter((t): t is string => Boolean(t)))];

  // 1. Prisma: um por contato; a mesma pessoa repetida no CRM (mesmo e-mail ou telefone) fica num só.
  for (const p of e.prisma) {
    const emails = emailsDe(p.emails);
    const telefones = telefonesDe(p.telefones);
    const papeis = p.papeis.map(nomeDoPapel).filter((x): x is string => Boolean(x));
    let c = porPrisma.get(p.contactId) ?? achar(emails, telefones);
    if (!c) {
      c = { chave: `prisma:${p.contactId}`, nome: p.nome, cargo: p.cargo, empresa: p.empresa, papeis: [], telefones: [], emails: [], prismaIds: [], origens: [], setor: false };
      contatos.push(c);
    }
    completar(c, p);
    juntar(c.prismaIds, [p.contactId]);
    juntar(c.emails, emails);
    juntar(c.telefones, telefones);
    juntar(c.papeis, papeis);
    juntar(c.origens, [p.origem]);
    indexar(c);
  }

  // 2. Participantes: os do cliente entram; os outros só completam quem o Prisma já disse ser do cliente.
  for (const p of e.participantes) {
    if (p.oculto || p.lado === "filtrovali") continue;
    const emails = emailsDe([p.email]);
    const telefones = telefonesDe([p.telefone]);
    const origens: OrigemContatoCliente[] = p.origens.includes("whatsapp") ? ["whatsapp"] : [];
    if (p.origens.some((o) => o !== "whatsapp")) origens.unshift("emails");
    let c = (p.prismaId ? porPrisma.get(p.prismaId) : undefined) ?? achar(emails, telefones);
    if (!c) {
      if (p.lado !== "cliente") continue;
      c = { chave: p.chave, nome: p.nome, cargo: p.cargo, empresa: p.empresa, papeis: [], telefones: [], emails: [], prismaIds: [], origens: [], setor: p.setor };
      contatos.push(c);
    }
    completar(c, p);
    juntar(c.emails, emails);
    juntar(c.telefones, telefones);
    juntar(c.origens, origens);
    indexar(c);
  }

  for (const c of contatos) {
    c.origens.sort((a, b) => ORDEM_ORIGEM.indexOf(a) - ORDEM_ORIGEM.indexOf(b));
    c.papeis.sort((a, b) => ORDEM_PAPEL.indexOf(a) - ORDEM_PAPEL.indexOf(b));
  }
  // Pessoas antes dos e-mails de setor; as do Prisma primeiro; depois pelo nome.
  return contatos.sort(
    (a, b) =>
      Number(a.setor) - Number(b.setor) ||
      Number(!a.prismaIds.length) - Number(!b.prismaIds.length) ||
      (a.nome ?? a.emails[0] ?? "").localeCompare(b.nome ?? b.emails[0] ?? "", "pt-BR", { sensitivity: "base" }),
  );
}

/** Telefones do mesmo número como o WhatsApp pode guardar: o celular brasileiro também sem o 9. */
export function variantesDoTelefone(canonico: string): string[] {
  const m = canonico.match(/^(55[1-9][1-9])9(\d{8})$/);
  return m ? [canonico, `${m[1]}${m[2]}`] : [canonico];
}

/** Envio para vários pelo WhatsApp (ADR 0004: sem disparo em massa): até 5 conversas por vez. */
export const MAX_CONTATOS_EM_LOTE = 5;
/** Arquivos por envio em lote (cada um sobe uma vez por conversa). */
export const MAX_ARQUIVOS_EM_LOTE = 5;
