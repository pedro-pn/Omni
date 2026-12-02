import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool, withPerson } from "./client.ts";
import { migrate } from "./migrate.ts";

/** Ligações do celular (0108): o worker grava sem duplicar; só o dono do número lê; meus dados e retenção. */

const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  app: process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test",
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

describe.skipIf(!available)("ligações do celular", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  let worker: pg.Pool;
  const tag = randomUUID().slice(0, 6);
  let dono = "";
  let outro = "";
  let numero = "";
  const ligacao = (callId: string, extra: Record<string, unknown> = {}) => ({
    call_id: callId,
    peer_jid: "5547900000011@s.whatsapp.net",
    peer_phone: "5547900000011",
    incoming: true,
    video: false,
    result: "perdida",
    started_at: "2025-06-01T12:00:00Z",
    duration_s: 0,
    ...extra,
  });
  const registrar = (lista: unknown[]) =>
    worker.query<{ n: number }>("SELECT app.whatsapp_registrar_ligacoes_do_celular($1::uuid, $2::jsonb) AS n", [numero, JSON.stringify(lista)]).then((r) => r.rows[0]!.n);

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 2);
    worker = createPool(urls.worker, 2);
    const pessoa = async (nome: string) => {
      const id = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, $2) RETURNING id", [`${nome}-${tag}@ligacoes.invalid`, nome])).rows[0].id as string;
      await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, 'operacao')", [id]);
      return id;
    };
    dono = await pessoa("dono");
    outro = await pessoa("outro");
    numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu', 'outro', $2, '5547900000001', 'conectado') RETURNING id", [`omni-lig${tag}`, dono])).rows[0].id;
  });
  afterAll(async () => {
    if (owner) {
      await owner.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    }
    await Promise.all([owner?.end(), app?.end(), worker?.end()]);
  });

  it("o worker grava; a mesma ligação não duplica e o telefone achado depois completa", async () => {
    expect(await registrar([ligacao("CALL01"), ligacao("CALL02", { peer_jid: "222222222222222@lid", peer_phone: null, incoming: false, result: "atendida", duration_s: 125 })])).toBe(2);
    // De novo, igual: nada muda. Com o telefone do @lid e o resultado atualizado: completa.
    expect(await registrar([ligacao("CALL01")])).toBe(0);
    expect(await registrar([ligacao("CALL02", { peer_jid: "222222222222222@lid", peer_phone: "5547900000022", incoming: false, result: "atendida", duration_s: 125 })])).toBe(1);
    const linhas = (await owner.query("SELECT call_id, peer_phone, result, duration_s FROM whatsapp_call_log WHERE number_id = $1 ORDER BY call_id", [numero])).rows;
    expect(linhas).toEqual([
      { call_id: "CALL01", peer_phone: "5547900000011", result: "perdida", duration_s: 0 },
      { call_id: "CALL02", peer_phone: "5547900000022", result: "atendida", duration_s: 125 },
    ]);
    // Dado fora do formato não entra.
    await expect(registrar([ligacao("CALL03", { result: "qualquer" })])).rejects.toThrow();
    await expect(registrar([ligacao("x")])).rejects.toThrow();
  });

  it("RLS: só o dono do número lê; a tela não grava", async () => {
    const ler = (quem: string) => withPerson(app, quem, (db) => db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM whatsapp_call_log WHERE number_id = ${numero}::uuid`)).then((r) => r.rows[0]!.n);
    expect(await ler(dono)).toBe(2);
    expect(await ler(outro)).toBe(0);
    await expect(
      withPerson(app, dono, (db) => db.execute(sql`INSERT INTO whatsapp_call_log (number_id, call_id, peer_jid, incoming, result, started_at) VALUES (${numero}::uuid, 'TELA01', '5547900000011@s.whatsapp.net', true, 'perdida', now())`)),
    ).rejects.toThrow();
    await expect(withPerson(app, dono, (db) => db.execute(sql`SELECT app.whatsapp_registrar_ligacoes_do_celular(${numero}::uuid, '[]'::jsonb)`))).rejects.toThrow();
  });

  it("baixar meus dados traz as ligações do dono; a retenção conta as de mais de 5 anos", async () => {
    const dados = await withPerson(app, dono, (db) => db.execute<{ d: Record<string, unknown> }>(sql`SELECT app.meus_dados() AS d`)).then((r) => r.rows[0]!.d);
    expect((dados.ligacoes_do_celular as { contato: string }[]).map((l) => l.contato).sort()).toEqual(["5547900000011", "5547900000022"]);
    const deOutro = await withPerson(app, outro, (db) => db.execute<{ d: Record<string, unknown> }>(sql`SELECT app.meus_dados() AS d`)).then((r) => r.rows[0]!.d);
    expect(deOutro.ligacoes_do_celular).toEqual([]);
    await registrar([ligacao("VELHA1", { started_at: "2019-01-01T00:00:00Z" })]);
    const ensaio = (await worker.query<{ r: Record<string, number> }>("SELECT app.aplicar_retencao(false) AS r")).rows[0]!.r;
    expect(ensaio.whatsapp_ligacoes_do_celular).toBeGreaterThanOrEqual(1);
  });
});
