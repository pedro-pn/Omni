import { pessoaDoAparelho } from "./whatsapp-aparelho.ts";

/**
 * Rascunhos dos e-mails (22/12/2026): o que a pessoa está escrevendo é guardado sozinho neste aparelho
 * (IndexedDB, um banco por pessoa), com a formatação, as imagens e os anexos. Trocar de aba do Omni,
 * recarregar ou fechar o navegador não perde nada; sai ao enviar, ao descartar e ao sair do Omni.
 */

/** O e-mail que se começa a escrever. `encaminhar`: o original (vai citado abaixo) e os nomes dos anexos dele, que vão junto. */
export type Rascunho = {
  /** O rascunho guardado; sem ele, o da resposta ou um novo. */
  id?: string;
  missionId?: string;
  para: string;
  cc: string;
  cco: string;
  assunto: string;
  texto: string;
  responderA?: string;
  encaminhar?: { id: string; anexos: string[] };
};
export const tituloDoRascunho = (r: Rascunho) => (r.encaminhar ? "Encaminhar" : r.responderA ? "Responder" : "Novo e-mail");

export type RascunhoGuardado = Omit<Rascunho, "id" | "texto"> & {
  id: string;
  html: string;
  /** Sem texto nem imagem na mensagem. */
  vazia: boolean;
  /** Começo do texto, para a lista. */
  previa: string;
  anexos: File[];
  incluirAssinatura: boolean;
  em: string;
};

const enderecos = (s: string) => s.split(/[,;\s]+/).filter((x) => x.includes("@")).length;

/**
 * Cada resposta e cada encaminhamento têm o próprio rascunho: voltar a "Responder" o mesmo e-mail
 * continua de onde parou. Responder e Responder a todos são rascunhos diferentes (os destinatários mudam).
 */
export function idDoRascunho(r: Rascunho): string {
  if (r.id) return r.id;
  if (r.encaminhar) return `encaminhar:${r.encaminhar.id}`;
  if (r.responderA) return `responder:${enderecos(`${r.para},${r.cc}`) > 1 ? "todos:" : ""}${r.responderA}`;
  return novoId();
}
export const novoId = () => `novo:${crypto.randomUUID()}`;

/** Vale guardar? Nada digitado (só o que o Omni preencheu) não vira rascunho. */
export function temOQueGuardar(r: Pick<RascunhoGuardado, "vazia" | "para" | "cc" | "cco" | "assunto"> & { anexos: readonly unknown[] }, inicial: Rascunho): boolean {
  return !r.vazia || r.anexos.length > 0 || (["para", "cc", "cco", "assunto"] as const).some((c) => r[c].trim() !== inicial[c].trim() && r[c].trim() !== "");
}

const PREFIXO = "omni-emails-";
const LOJA = "rascunhos";
/** Rascunho esquecido sai sozinho. */
const VALIDADE_MS = 90 * 24 * 60 * 60 * 1000;
const AVISO = "omni:rascunhos-email";

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const pessoa = pessoaDoAparelho();
    if (!pessoa || typeof indexedDB === "undefined") return reject(new Error("sem armazenamento"));
    const r = indexedDB.open(`${PREFIXO}${pessoa}`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
/** Uma operação por conexão: nada fica aberto para travar o apagar ao sair. */
async function usar<T>(modo: IDBTransactionMode, fazer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(LOJA, modo);
      const r = fazer(t.objectStore(LOJA));
      t.oncomplete = () => resolve(r.result);
      t.onerror = t.onabort = () => reject(t.error ?? r.error);
    });
  } finally {
    db.close();
  }
}

function avisar() {
  window.dispatchEvent(new Event(AVISO));
  try {
    const c = new BroadcastChannel(AVISO);
    c.postMessage(1);
    c.close();
  } catch {
    // Sem BroadcastChannel: as outras abas veem ao recarregar a lista.
  }
}
/** Chama `f` quando um rascunho muda, nesta aba ou em outra. */
export function aoMudarRascunhos(f: () => void): () => void {
  window.addEventListener(AVISO, f);
  const c = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(AVISO);
  if (c) c.onmessage = f;
  return () => {
    window.removeEventListener(AVISO, f);
    c?.close();
  };
}

// Uma gravação de cada vez, na ordem: a de antes não passa por cima da mais nova nem do apagar.
let fila: Promise<unknown> = Promise.resolve();
const naFila = <T,>(f: () => Promise<T>): Promise<T> => {
  const p = fila.then(f, f);
  fila = p.catch(() => undefined);
  return p;
};

export const guardarRascunho = (r: RascunhoGuardado) => naFila(() => usar("readwrite", (s) => s.put(r))).then(avisar);
export const apagarRascunho = (id: string) => naFila(() => usar("readwrite", (s) => s.delete(id))).then(avisar);
/** Espera o que ainda está gravando (trocar de aba e voltar rápido). */
export const lerRascunho = (id: string) => naFila(() => usar<RascunhoGuardado | undefined>("readonly", (s) => s.get(id)));

export async function listarRascunhos(): Promise<RascunhoGuardado[]> {
  const todos = await naFila(() => usar<RascunhoGuardado[]>("readonly", (s) => s.getAll()));
  const limite = new Date(Date.now() - VALIDADE_MS).toISOString();
  for (const r of todos) if (r.em < limite) void naFila(() => usar("readwrite", (s) => s.delete(r.id))).catch(() => undefined);
  return todos.filter((r) => r.em >= limite).sort((a, b) => b.em.localeCompare(a.em));
}

/** Ao sair do Omni: os de todas as pessoas deste aparelho. */
export async function apagarRascunhosDeEmail() {
  if (typeof indexedDB === "undefined") return;
  await fila;
  const bancos = (await indexedDB.databases?.().catch(() => [])) ?? [];
  for (const { name } of bancos)
    if (name?.startsWith(PREFIXO))
      await new Promise<void>((resolve) => {
        const r = indexedDB.deleteDatabase(name);
        r.onsuccess = r.onerror = r.onblocked = () => resolve();
      });
}
