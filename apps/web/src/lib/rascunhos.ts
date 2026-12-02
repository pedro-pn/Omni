import { useSyncExternalStore } from "react";

/**
 * Rascunho por conversa, como no WhatsApp Web (30/11/2026): o texto não enviado fica na conversa ao
 * trocar de conversa ou recarregar, e a lista mostra "Rascunho:". Só neste aparelho (localStorage),
 * apagado ao sair do Omni junto com o histórico do aparelho; sem armazenamento, fica só na memória.
 * A conversa com rascunho sobe na lista pela hora do rascunho (02/12/2026) e, apagado o rascunho sem
 * enviar, volta ao lugar dela (`comRascunhosNoLugar`).
 * Envio pelo Omni (02/12/2026), por qualquer caminho — caixa, encaminhar, compartilhar contato,
 * figurinha, GIF, enquete, localização, áudio, foto editada —: a conversa sobe na hora (`marcarEnvio`,
 * pelo aviso `whatsapp-envio` do servidor) e fica no alto até a lista trazer a mensagem, que só entra
 * no servidor quando o WhatsApp a confirma pelo webhook.
 */

const PREFIXO = "omni:rascunho:";
const PREFIXO_EM = "omni:rascunho:em:";
const MAX = 4096;
const memoria = new Map<string, string>();
const quando = new Map<string, string>(); // conversa -> hora do rascunho (ISO)
const envios = new Map<string, { em: string; timer: ReturnType<typeof setTimeout> }>(); // conversa -> envio pelo Omni
/** Enquanto a mensagem sai (um arquivo grande pode levar minutos) e depois que saiu (o webhook chega em segundos). */
export const ESPERA_SAINDO_MS = 10 * 60_000;
export const ESPERA_SAIU_MS = 20_000;
let carregouHoras = false;
let foto: Readonly<Record<string, string>> | null = null;
const VAZIO: Readonly<Record<string, string>> = Object.freeze({});
const ouvintes = new Set<() => void>();

function ler(chatId: string): string {
  if (memoria.has(chatId)) return memoria.get(chatId)!;
  let v = "";
  try {
    v = localStorage.getItem(PREFIXO + chatId) ?? "";
  } catch {
    // Sem armazenamento: só a memória.
  }
  memoria.set(chatId, v);
  return v;
}

export function lerRascunho(chatId: string): string {
  return typeof window === "undefined" ? "" : ler(chatId);
}

function notificar() {
  for (const f of ouvintes) f();
}

/**
 * Guarda o texto não enviado. A hora do rascunho (que sobe a conversa na lista) é renovada no máximo a
 * cada 30 s enquanto se escreve, para a lista não se refazer a cada tecla. Ao enviar (`enviado`), o
 * rascunho sai e a conversa fica no alto pelo envio (`marcarEnvio`), sem voltar ao lugar antigo no meio.
 */
export function guardarRascunho(chatId: string, texto: string, opcoes: { enviado?: boolean } = {}) {
  const v = texto.trim() ? texto.slice(0, MAX) : "";
  if (opcoes.enviado) marcarEnvio(chatId, "inicio");
  if (ler(chatId) === v) return;
  memoria.set(chatId, v);
  const antes = quando.get(chatId);
  const agora = new Date().toISOString();
  if (v ? !antes || Date.now() - Date.parse(antes) > 30_000 : antes) {
    if (v) quando.set(chatId, agora);
    else quando.delete(chatId);
    foto = null;
  }
  try {
    if (v) {
      localStorage.setItem(PREFIXO + chatId, v);
      localStorage.setItem(PREFIXO_EM + chatId, quando.get(chatId) ?? agora);
    } else {
      localStorage.removeItem(PREFIXO + chatId);
      localStorage.removeItem(PREFIXO_EM + chatId);
    }
  } catch {
    // Sem armazenamento: só a memória.
  }
  notificar();
}

export type FaseDoEnvio = "inicio" | "enviada" | "erro";

/**
 * Mensagem saindo pelo Omni nesta conversa: sobe na lista na hora (`inicio`) e fica no alto enquanto
 * sai; depois de sair (`enviada`), mais 20 s, até a lista trazer a mensagem; se não saiu (`erro`),
 * volta ao lugar. Não mexe no rascunho da conversa.
 */
export function marcarEnvio(chatId: string, fase: FaseDoEnvio) {
  const antes = envios.get(chatId);
  if (antes) clearTimeout(antes.timer);
  if (fase === "erro") {
    if (!antes) return;
    envios.delete(chatId);
  } else {
    const em = fase === "inicio" || !antes ? new Date().toISOString() : antes.em;
    const timer: ReturnType<typeof setTimeout> = setTimeout(
      () => {
        if (envios.get(chatId)?.timer !== timer) return;
        envios.delete(chatId);
        foto = null;
        notificar();
      },
      fase === "inicio" ? ESPERA_SAINDO_MS : ESPERA_SAIU_MS,
    );
    envios.set(chatId, { em, timer });
  }
  foto = null;
  notificar();
}

/** Ao sair do Omni: nenhum rascunho fica no aparelho. */
export function apagarRascunhos() {
  memoria.clear();
  quando.clear();
  for (const e of envios.values()) clearTimeout(e.timer);
  envios.clear();
  foto = null;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIXO)) localStorage.removeItem(k);
  } catch {
    // Sem armazenamento: nada guardado.
  }
  notificar();
}

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

/** O rascunho da conversa (para a lista). */
export function useRascunho(chatId: string): string {
  return useSyncExternalStore(assinar, () => ler(chatId), () => "");
}

/**
 * Conversa -> hora que a sobe na lista: a do rascunho guardado neste aparelho (os de antes de 02/12/2026
 * não têm hora: não sobem) ou a do envio pelo Omni, a mais nova.
 */
export function horasDosRascunhos(): Readonly<Record<string, string>> {
  if (!carregouHoras) {
    carregouHoras = true;
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(PREFIXO_EM)) continue;
        const id = k.slice(PREFIXO_EM.length);
        const em = localStorage.getItem(k);
        if (em && !quando.has(id) && ler(id)) quando.set(id, em);
      }
    } catch {
      // Sem armazenamento: só a memória.
    }
  }
  if (!foto) {
    const r: Record<string, string> = Object.fromEntries(quando);
    for (const [id, e] of envios) if (!r[id] || e.em > r[id]) r[id] = e.em;
    foto = Object.freeze(r);
  }
  return foto;
}

/** Conversa -> hora do rascunho ou do envio pelo Omni, para ordenar a lista. */
export function useHorasDosRascunhos(): Readonly<Record<string, string>> {
  return useSyncExternalStore(assinar, horasDosRascunhos, () => VAZIO);
}

const instante = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** A hora que vale para ordenar: a do rascunho, se for mais nova que a última mensagem. */
export function horaComRascunho(ultimaEm: string | null, rascunhoEm: string | undefined): string {
  return rascunhoEm && instante(rascunhoEm) > instante(ultimaEm) ? new Date(instante(rascunhoEm)).toISOString() : (ultimaEm ?? "");
}

/**
 * Como no WhatsApp Web: a conversa com rascunho entra na lista pela hora do rascunho (acima das
 * mensagens mais antigas que ele); as outras ficam na ordem em que vieram. Sem o rascunho (ou com
 * uma mensagem mais nova que ele), a conversa volta ao lugar dela.
 */
export function comRascunhosNoLugar<T extends { id: string; ultimaEm: string | null }>(lista: T[], horasDosRascunhos: Readonly<Record<string, string>>): T[] {
  const chave = (c: T) => {
    const r = instante(horasDosRascunhos[c.id]);
    return r > instante(c.ultimaEm) ? r : 0;
  };
  const sobem = lista.filter((c) => chave(c) > 0).sort((a, b) => chave(b) - chave(a));
  if (!sobem.length) return lista;
  const resto = lista.filter((c) => chave(c) === 0);
  const r: T[] = [];
  let i = 0;
  for (const c of resto) {
    while (i < sobem.length && chave(sobem[i]!) > instante(c.ultimaEm)) r.push(sobem[i++]!);
    r.push(c);
  }
  return [...r, ...sobem.slice(i)];
}
