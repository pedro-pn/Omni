import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { conferirAtraso } from "./atraso.ts";

/** Alerta de atraso das mensagens recebidas (instâncias "omni-wkrat…" são deste arquivo). */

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

describe.skipIf(!available)("atraso das mensagens recebidas", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  const sufixo = randomUUID().replaceAll("-", "").slice(0, 8);
  const inst = (n: string) => `omni-wkrat${n}${sufixo}`;
  const agora = new Date("2026-12-07T18:00:00Z");

  /** Mensagens recebidas: [minutos antes de `agora` em que entrou no Omni, atraso em minutos]. */
  async function numero(nome: string, status: string, mensagens: [number, number][], deMim = false) {
    const id = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, status, phone) VALUES ($1, 'Linha', 'outro', $2, NULL) RETURNING id", [inst(nome), status])).rows[0]!.id;
    const chat = (await owner.query<{ id: string }>("INSERT INTO whatsapp_chats (number_id, jid, is_group) VALUES ($1, '5547900000099@s.whatsapp.net', false) RETURNING id", [id])).rows[0]!.id;
    for (const [i, [entrou, atraso]] of mensagens.entries()) {
      const criada = new Date(agora.getTime() - entrou * 60_000);
      await owner.query("INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, body, sent_at, created_at) VALUES ($1, $2, $3, 'texto', 'oi', $4, $5)", [
        chat,
        `M${i}`,
        deMim,
        new Date(criada.getTime() - atraso * 60_000),
        criada,
      ]);
    }
  }
  const erro = async (n: string) =>
    (await owner.query<{ message: string; source: string; location: string }>("SELECT message, source, location FROM system_errors WHERE fingerprint = $1", [`operacao|whatsapp-atraso|${inst(n)}`])).rows[0];

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
    // Chegando com ~22 h de atraso, uma a cada 20 min nas últimas 2 h: o caso da produção.
    await numero("preso", "conectado", [0, 20, 40, 60, 80, 100, 120].map((m) => [m, 22 * 60] as [number, number]));
    // Em dia: chegam na hora.
    await numero("emdia", "conectado", [0, 20, 40, 60, 80, 100, 120].map((m) => [m, 1] as [number, number]));
    // Reconexão: o lote de 2 h fora do ar chega todo em 5 min.
    await numero("lote", "conectado", [0, 1, 2, 3, 4, 5, 5, 5].map((m) => [m, 90 + m] as [number, number]));
    // Poucas atrasadas: abaixo do mínimo.
    await numero("poucas", "conectado", [0, 70, 120].map((m) => [m, 300] as [number, number]));
    // Atrasadas, mas entraram há mais de 3 h: o problema passou.
    await numero("antigo", "conectado", [200, 220, 240, 260, 280, 300].map((m) => [m, 600] as [number, number]));
    // Desconectado: o aviso é outro (Conversas mostra que o WhatsApp está desconectado).
    await numero("fora", "desconectado", [0, 20, 40, 60, 80, 100].map((m) => [m, 600] as [number, number]));
    // As minhas (enviadas pelo celular) não contam.
    await numero("minhas", "conectado", [0, 20, 40, 60, 80, 100].map((m) => [m, 600] as [number, number]), true);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM system_errors WHERE fingerprint LIKE $1", [`operacao|whatsapp-atraso|omni-wkrat%${sufixo}`]);
    await owner?.query("DELETE FROM whatsapp_numbers WHERE instance_name LIKE $1", [`omni-wkrat%${sufixo}`]);
    await Promise.all([owner?.end(), worker?.end()]);
  });

  it("acusa só o número que segue recebendo com atraso e registra erro do sistema sem dado pessoal", async () => {
    const r = await conferirAtraso(createWorkerDb(worker), agora);
    const meus = r.atrasados.filter((a) => a.instancia.endsWith(sufixo));
    expect(meus).toEqual([{ instancia: inst("preso"), mensagens: 7, atrasoHoras: 22 }]);
    const e = await erro("preso");
    expect(e).toMatchObject({ source: "operacao", location: "whatsapp" });
    expect(e?.message).toContain(inst("preso"));
    expect(e?.message).toContain("22 h depois");
    expect(e?.message).not.toMatch(/5547|@s\.whatsapp\.net/);
    for (const n of ["emdia", "lote", "poucas", "antigo", "fora", "minhas"]) expect(await erro(n)).toBeUndefined();
  });

  it("de novo, o mesmo erro só soma ocorrência (o aviso a quem administra segue a regra das 6 h)", async () => {
    await conferirAtraso(createWorkerDb(worker), agora);
    const { rows } = await owner.query<{ n: number; occurrences: number }>("SELECT count(*)::int AS n, max(occurrences)::int AS occurrences FROM system_errors WHERE fingerprint = $1", [
      `operacao|whatsapp-atraso|${inst("preso")}`,
    ]);
    expect(rows[0]).toEqual({ n: 1, occurrences: 2 });
  });
});
