import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Presença de quem está nas conversas, como no WhatsApp Web (30/11/2026): chega pelo SSE (evento
 * "presenca") e pela leitura ao abrir a conversa; fica só na memória da aba. "digitando" e
 * "gravando" valem 25 s sem novo aviso (o WhatsApp manda "pausado" ao parar, mas pode não mandar).
 */

export type EstadoPresenca = "digitando" | "gravando" | "online" | "offline" | "pausado";
export type Presenca = { quem: string; estado: EstadoPresenca; visto: string | null; em: number };

export const ESCREVENDO_MS = 25_000;
const ONLINE_MS = 30 * 60_000;

const porConversa = new Map<string, Map<string, Presenca>>();
const fotos = new Map<string, Presenca[]>();
const ouvintes = new Set<() => void>();

function avisar(chatId: string) {
  fotos.delete(chatId);
  for (const f of ouvintes) f();
}

/** Uma presença nova (do SSE ou da leitura ao abrir). A mais antiga não passa por cima da mais nova. */
export function receberPresenca(chatId: string, p: Presenca) {
  let m = porConversa.get(chatId);
  if (!m) porConversa.set(chatId, (m = new Map()));
  const antes = m.get(p.quem);
  if (antes && antes.em > p.em) return;
  m.set(p.quem, { ...p, visto: p.visto ?? antes?.visto ?? null });
  avisar(chatId);
}

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

function foto(chatId: string): Presenca[] {
  let f = fotos.get(chatId);
  if (!f) fotos.set(chatId, (f = [...(porConversa.get(chatId)?.values() ?? [])]));
  return f;
}

const VAZIO: Presenca[] = [];

/** As presenças da conversa; volta a desenhar quando "digitando" vence. */
export function usePresencas(chatId: string | null): Presenca[] {
  const lista = useSyncExternalStore(
    assinar,
    () => (chatId ? foto(chatId) : VAZIO),
    () => VAZIO,
  );
  const [, setRelogio] = useState(0);
  useEffect(() => {
    const vence = lista.filter(escrevendo(Date.now())).map((p) => p.em + ESCREVENDO_MS);
    if (!vence.length) return;
    const t = setTimeout(() => setRelogio((n) => n + 1), Math.max(0, Math.min(...vence) - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [lista]);
  return lista;
}

const escrevendo = (agora: number) => (p: Presenca) => (p.estado === "digitando" || p.estado === "gravando") && agora - p.em < ESCREVENDO_MS;

const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dia = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** "hoje às 14:32", "ontem às 09:10" ou "em 28/11 às 18:00" (dias de Brasília). */
export function quandoFoiVisto(visto: Date, agora: Date): string {
  const d = dia(visto);
  if (d === dia(agora)) return `hoje às ${hora(visto)}`;
  if (d === dia(new Date(agora.getTime() - 24 * 3600_000))) return `ontem às ${hora(visto)}`;
  return `em ${d} às ${hora(visto)}`;
}

export type TextoDaPresenca = { texto: string; escrevendo: boolean };

/**
 * O que o alto da conversa mostra, como o WhatsApp: "digitando…"/"gravando áudio…" (no grupo, com
 * quem), "online" ou "visto por último …" (só conversa com pessoa); null mantém o texto normal.
 */
export function textoDaPresenca(lista: Presenca[], grupo: boolean, nomeDe: (jid: string) => string | null, agora = Date.now()): TextoDaPresenca | null {
  const ativos = lista.filter(escrevendo(agora)).sort((a, b) => a.em - b.em);
  if (ativos.length) {
    const gravando = ativos.every((p) => p.estado === "gravando");
    const acao = gravando ? "gravando áudio…" : "digitando…";
    if (!grupo) return { texto: acao, escrevendo: true };
    const nomes = ativos.map((p) => nomeDe(p.quem) ?? "Alguém");
    const quem = nomes.length === 1 ? `${nomes[0]} está` : nomes.length === 2 ? `${nomes[0]} e ${nomes[1]} estão` : `${nomes.length} pessoas estão`;
    return { texto: `${quem} ${acao}`, escrevendo: true };
  }
  if (grupo) return null;
  const ultima = [...lista].sort((a, b) => b.em - a.em)[0];
  if (!ultima) return null;
  if (ultima.estado === "offline") return ultima.visto ? { texto: `visto por último ${quandoFoiVisto(new Date(ultima.visto), new Date(agora))}`, escrevendo: false } : null;
  // online, pausado (parou de escrever) ou o "digitando" que venceu: ainda online, por um tempo.
  return agora - ultima.em < ONLINE_MS ? { texto: "online", escrevendo: false } : null;
}
