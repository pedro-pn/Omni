import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { trocarMencoes } from "./mencoes.ts";

/** Marcações no texto da notificação do WhatsApp: "@<id>" vira o nome, só pelo banco. */
const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  worker: process.env.TEST_DATABASE_URL_WORKER ?? "postgres://omni_worker:omni_worker_dev@localhost:5433/omni_test",
};
async function disponivel() {
  const c = new pg.Client({ connectionString: urls.owner, connectionTimeoutMillis: 1500 });
  try {
    await c.connect();
    await c.end();
    return true;
  } catch {
    if (process.env.CI) throw new Error("Banco de teste indisponível no CI");
    return false;
  }
}
const available = await disponivel();

describe.skipIf(!available)("marcações na notificação do WhatsApp", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  const tag = randomUUID().replaceAll("-", "").slice(0, 10);
  let numero = "";
  let grupo = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
    const dono = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`dono-${tag}@omni.invalid`])).rows[0]!.id;
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Linha', 'outro', $2, 'conectado') RETURNING id", [`omni-${tag}`, dono])).rows[0]!.id;
    grupo = (await owner.query<{ id: string }>("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, true, 'Obra') RETURNING id", [numero, `1203630${tag.replace(/\D/g, "1").slice(0, 8)}@g.us`])).rows[0]!.id;
    // Agenda: a Ana salva, com o @lid ligado ao telefone.
    await owner.query("INSERT INTO whatsapp_contacts (number_id, jid, lid, phone, saved_name) VALUES ($1, '5547900000021@s.whatsapp.net', '111222333444555@lid', '5547900000021', 'Ana Salva')", [numero]);
    // O Messias só escreveu no grupo, pelo @lid (sem telefone conhecido).
    await owner.query("INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, author_jid, author_name, kind, body, sent_at) VALUES ($1, 'MEN1', false, '999888777666555@lid', 'Messias Campo', 'texto', 'oi', now())", [grupo]);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await Promise.all([owner?.end(), worker?.end()]);
  });

  it("pela agenda, pelo nome de perfil de quem escreveu e pelo telefone; o desconhecido fica como veio", async () => {
    const db = createWorkerDb(worker);
    const texto = "@111222333444555 e @999888777666555 conferem? @5547900000099 também. @123456789012345 não.";
    const r = await trocarMencoes(db, numero, grupo, texto, ["111222333444555@lid", "999888777666555@lid", "5547900000099@s.whatsapp.net", "123456789012345@lid"]);
    expect(r).toBe("@Ana Salva e @~ Messias Campo conferem? @(47) 90000-0099 também. @123456789012345 não.");
    // Sem marcações, o texto não muda (e nada é consultado).
    expect(await trocarMencoes(db, numero, grupo, "sem marcação", [])).toBe("sem marcação");
  });
});
