import { telefoneCanonico } from "@omni/core";

import { semAcento } from "./contatos-whatsapp.ts";
import { montarAgenda, nomeSalvo } from "./nomes-whatsapp.ts";

/**
 * Busca do campo de ligar em Chamadas (03/12/2026): o campo aceitava só números. Agora acha pelo
 * nome (sem acento, cada palavra em qualquer ordem) ou por parte do número, nas conversas com
 * pessoa do número e na agenda do celular (0088), como a busca de contatos do WhatsApp.
 */
export type ContatoParaLigar = {
  /** Telefone como o WhatsApp guarda (o mesmo das conversas e das ligações recentes). */
  telefone: string;
  nome: string | null;
  /** Tem conversa no Omni (vem antes na lista, pela mais recente). */
  conversa: boolean;
  recente: string | null;
};

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const telefoneDoJid = (jid: string) => (jid.endsWith("@s.whatsapp.net") ? soDigitos(jid.split("@")[0]) : "");
const telefoneValido = (t: string) => /^\d{8,15}$/.test(t);

/** Junta conversas e agenda por telefone; o nome salvo na agenda vale mais que o de perfil, e o nome dado no Omni vale mais que tudo. */
export function juntarParaLigar(
  agenda: Array<{ jid: string; lid: string | null; phone: string | null; savedName: string }>,
  conversas: Array<{ jid: string; lid: string | null; telefone: string | null; nome: string | null; nomeManual: boolean; em: string | null }>,
): ContatoParaLigar[] {
  const salvos = montarAgenda(agenda);
  const porTelefone = new Map<string, ContatoParaLigar>();
  for (const c of conversas) {
    const telefone = soDigitos(c.telefone) || telefoneDoJid(c.jid);
    if (!telefoneValido(telefone)) continue;
    const nome = (c.nomeManual && c.nome) || nomeSalvo(salvos, c.jid, c.lid, telefone) || c.nome || null;
    const ja = porTelefone.get(telefone);
    if (!ja || (c.em ?? "") > (ja.recente ?? "")) porTelefone.set(telefone, { telefone, nome: nome ?? ja?.nome ?? null, conversa: true, recente: c.em ?? ja?.recente ?? null });
  }
  for (const a of agenda) {
    const telefone = soDigitos(a.phone) || telefoneDoJid(a.jid);
    if (!telefoneValido(telefone) || porTelefone.has(telefone)) continue;
    porTelefone.set(telefone, { telefone, nome: a.savedName.trim() || null, conversa: false, recente: null });
  }
  return [...porTelefone.values()];
}

/**
 * Contatos que batem com o que foi digitado: cada palavra no nome, sem acento, ou, com 3 dígitos
 * ou mais, parte do número. Primeiro quem tem conversa (a mais recente antes), depois a agenda
 * de A a Z.
 */
export function buscarParaLigar(contatos: ContatoParaLigar[], termo: string, limite = 8): ContatoParaLigar[] {
  const palavras = semAcento(termo.trim()).split(/\s+/).filter(Boolean);
  const digitos = soDigitos(termo);
  const comLetras = /\p{L}/u.test(termo);
  if (!palavras.length || (comLetras ? semAcento(termo.trim()).length < 2 : digitos.length < 3)) return [];
  const bate = (c: ContatoParaLigar) => {
    const nome = semAcento(c.nome ?? "");
    if (comLetras) return palavras.every((p) => nome.includes(p));
    return c.telefone.includes(digitos) || (telefoneCanonico(c.telefone) ?? "").includes(digitos);
  };
  return contatos
    .filter(bate)
    .sort(
      (a, b) =>
        Number(b.conversa) - Number(a.conversa) ||
        (b.recente ?? "").localeCompare(a.recente ?? "") ||
        (a.nome ?? "~").localeCompare(b.nome ?? "~", "pt-BR", { sensitivity: "base" }),
    )
    .slice(0, limite);
}

/**
 * Número digitado (sem letras): só dígitos com DDI (sem DDI, com DDD, é do Brasil). Se for o de
 * um contato conhecido, vale o telefone dele como o WhatsApp guarda (o celular antigo sem o 9),
 * para a ligação aparecer com o nome nas recentes.
 */
export function numeroParaLigar(termo: string, contatos: ContatoParaLigar[]): string | null {
  if (/\p{L}/u.test(termo)) return null;
  const canonico = telefoneCanonico(termo);
  if (!canonico) return null;
  return contatos.find((c) => telefoneCanonico(c.telefone) === canonico)?.telefone ?? canonico;
}
