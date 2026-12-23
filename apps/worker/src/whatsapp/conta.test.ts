import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apagarTemporariasVencidas, lerContas } from "./conta.ts";

const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  worker: process.env.TEST_DATABASE_URL_WORKER ?? "postgres://omni_worker:omni_worker_dev@localhost:5433/omni_test",
};

async function disponivel(): Promise<boolean> {
  const client = new pg.Client({ connectionString: urls.owner, connectionTimeoutMillis: 1500 });
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    if (process.env.CI) throw new Error("Banco de teste indisponível no CI");
    return false;
  }
}
const available = await disponivel();

/** Silenciadas e bloqueados vindos do celular (0098), e a limpeza das temporárias vencidas. */
describe.skipIf(!available)("controle da conversa vindo do celular", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  let numero: string;
  let telefone: string;
  const jid = (n: number) => `55479${String(n).padStart(8, "0")}@s.whatsapp.net`;
  const chats: Record<string, string> = {};
  const base = Math.floor(Math.random() * 1e6) * 100;

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
    const pessoa = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dona da linha') RETURNING id", [`conta-${randomUUID().slice(0, 8)}@omni.invalid`])).rows[0]!.id;
    telefone = `5547${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status, phone) VALUES ($1, 'Linha', 'outro', $2, 'conectado', $3) RETURNING id", [`omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`, pessoa, telefone])).rows[0]!.id;
    for (const [nome, n] of [["a", base + 1], ["b", base + 2], ["c", base + 3]] as const) {
      chats[nome] = (await owner.query<{ id: string }>("INSERT INTO whatsapp_chats (number_id, jid, is_group) VALUES ($1, $2, false) RETURNING id", [numero, jid(n)])).rows[0]!.id;
    }
    // "c" estava silenciada e bloqueada; no celular deixou de estar.
    await owner.query("UPDATE whatsapp_chats SET muted_until = 'infinity', blocked_at = now() WHERE id = $1", [chats.c]);
  });

  afterAll(async () => {
    await Promise.all([owner?.end(), worker?.end()]);
  });

  const estado = async (nome: string) =>
    (await owner.query("SELECT coalesce(muted_until = 'infinity', false) AS sempre, muted_until IS NOT NULL AS silenciada, blocked_at IS NOT NULL AS bloqueada FROM whatsapp_chats WHERE id = $1", [chats[nome]])).rows[0];

  it("lista completa: silencia e bloqueia o que o celular diz; tira de quem saiu", async () => {
    const ate = Date.now() + 8 * 3600_000;
    // Outros números do banco de teste: a "linha" deles não responde (nada muda neles).
    const soEste = (t: string) => {
      if (t !== telefone) throw Object.assign(new Error("linha_indisponivel"), { code: "linha_indisponivel" });
    };
    const r = await lerContas(createWorkerDb(worker), {
      silenciadas: async (t) => (soEste(t), { silenciadas: [{ jid: jid(base + 1), ate: -1 }, { jid: jid(base + 2), ate }], completa: true }),
      bloqueados: async (t) => (soEste(t), [jid(base + 2)]),
    });
    expect(r.numeros - r.erros).toBe(1);
    expect(await estado("a")).toEqual({ sempre: true, silenciada: true, bloqueada: false });
    expect(await estado("b")).toEqual({ sempre: false, silenciada: true, bloqueada: true });
    expect(await estado("c")).toEqual({ sempre: false, silenciada: false, bloqueada: false });
  });

  it("lista incompleta (coleção não veio): só acrescenta, não tira o silêncio de ninguém", async () => {
    const soEste = (t: string) => {
      if (t !== telefone) throw Object.assign(new Error("linha_indisponivel"), { code: "linha_indisponivel" });
    };
    await lerContas(createWorkerDb(worker), {
      silenciadas: async (t) => (soEste(t), { silenciadas: [], completa: false }),
      bloqueados: async (t) => (soEste(t), [jid(base + 2)]),
    });
    expect((await estado("a")).silenciada).toBe(true);
    expect((await estado("b")).silenciada).toBe(true);
  });

  it("temporárias vencidas somem; as que ainda valem ficam", async () => {
    await owner.query(
      "INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, body, sent_at, expires_at) VALUES ($1, 'V1', false, 'texto', 'vencida', now() - interval '2 days', now() - interval '1 day'), ($1, 'V2', false, 'texto', 'vale', now(), now() + interval '1 day')",
      [chats.a],
    );
    const r = await apagarTemporariasVencidas(createWorkerDb(worker));
    expect(r.apagadas).toBeGreaterThanOrEqual(1);
    expect((await owner.query("SELECT wa_id FROM whatsapp_messages WHERE chat_id = $1 ORDER BY wa_id", [chats.a])).rows.map((x) => x.wa_id)).toEqual(["V2"]);
    expect((await owner.query("SELECT last_preview FROM whatsapp_chats WHERE id = $1", [chats.a])).rows[0].last_preview).toBe("vale");
  });

  it("temporária vencida que era um arquivo enviado pelo Omni também some (0127); o registro fica sem o texto e o nome", async () => {
    await owner.query(
      "INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, file_name, sent_at, expires_at) VALUES ($1, 'V3', true, 'documento', 'medicao.pdf', now() - interval '2 days', now() - interval '1 day')",
      [chats.a],
    );
    await owner.query(
      `INSERT INTO whatsapp_outbox (chat_id, person_id, body, file_name, file_mime, file_size, mode, status, wa_id)
       SELECT c.id, n.owner_person_id, 'Segue a medição', 'medicao.pdf', 'application/pdf', 10, 'real', 'enviada', 'V3' FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id WHERE c.id = $1`,
      [chats.a],
    );
    await apagarTemporariasVencidas(createWorkerDb(worker));
    expect((await owner.query("SELECT 1 FROM whatsapp_messages WHERE chat_id = $1 AND wa_id = 'V3'", [chats.a])).rowCount).toBe(0);
    expect((await owner.query("SELECT body, file_name, file_size::int FROM whatsapp_outbox WHERE chat_id = $1 AND wa_id = 'V3'", [chats.a])).rows).toEqual([
      { body: "[mensagem temporária]", file_name: "[arquivo]", file_size: 10 },
    ]);
  });
});
