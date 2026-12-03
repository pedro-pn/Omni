import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool, withPerson } from "./client.ts";
import { migrate } from "./migrate.ts";

/** Mensagem de voz não ouvida (0112): só o dono do número marca, só áudio recebido, e o webhook não desfaz. */

const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  app: process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test",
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

describe.skipIf(!available)("mensagem de voz não ouvida", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  const tag = randomUUID().slice(0, 6);
  const instancia = `omni-ouvido${tag}`;
  const CONTATO = "5547900000041@s.whatsapp.net";
  let dono = "";
  let diretora = "";
  let chat = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 3);
    const pessoa = async (nome: string, perfil: string) => {
      const id = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, $2) RETURNING id", [`${nome}-${tag}@ouvido.invalid`, nome])).rows[0].id as string;
      await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, $2)", [id, perfil]);
      return id;
    };
    dono = await pessoa("dono", "operacao");
    diretora = await pessoa("diretora", "diretoria");
    const numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu', 'outro', $2, '5547900000001', 'conectado') RETURNING id", [instancia, dono])).rows[0].id;
    chat = (await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, phone) VALUES ($1, $2, false, '5547900000041') RETURNING id", [numero, CONTATO])).rows[0].id;
    for (const [w, de, tipo] of [["A1", false, "audio"], ["A2", true, "audio"], ["T1", false, "texto"]] as const) {
      await owner.query("INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, author_jid, kind, sent_at) VALUES ($1, $2, $3, $4, $5, now())", [chat, w, de, de ? null : CONTATO, tipo]);
    }
  });
  afterAll(async () => {
    if (owner) {
      await owner.query("DELETE FROM whatsapp_messages WHERE chat_id = $1", [chat]).catch(() => undefined);
      await owner.query("DELETE FROM whatsapp_chats WHERE id = $1", [chat]).catch(() => undefined);
      await owner.query("DELETE FROM whatsapp_numbers WHERE instance_name = $1", [instancia]).catch(() => undefined);
      await owner.query("UPDATE people SET active = false WHERE email LIKE $1", [`%-${tag}@ouvido.invalid`]);
    }
    await Promise.all([owner?.end(), app?.end()]);
  });

  const id = async (wa: string) => (await owner.query("SELECT id FROM whatsapp_messages WHERE chat_id = $1 AND wa_id = $2", [chat, wa])).rows[0].id as string;
  const ouvido = async (wa: string) => (await owner.query("SELECT heard_at FROM whatsapp_messages WHERE chat_id = $1 AND wa_id = $2", [chat, wa])).rows[0].heard_at as Date | null;
  const marcar = async (quem: string, wa: string) =>
    withPerson(app, quem, async (db) => (await db.execute<{ ok: boolean }>(sql`SELECT app.whatsapp_marcar_audio_ouvido(${await id(wa)}::uuid) AS ok`)).rows[0]!.ok);

  it("só o dono do número marca, e só o áudio recebido (uma vez)", async () => {
    expect(await marcar(diretora, "A1")).toBe(false);
    expect(await ouvido("A1")).toBeNull();
    expect(await marcar(dono, "T1")).toBe(false);
    expect(await marcar(dono, "A2")).toBe(false);
    expect(await ouvido("A2")).toBeNull();
    expect(await marcar(dono, "A1")).toBe(true);
    expect(await ouvido("A1")).toBeInstanceOf(Date);
    expect(await marcar(dono, "A1")).toBe(false);
  });

  it("áudio novo pelo webhook chega não ouvido; repetido não desfaz o ouvido", async () => {
    const registrar = () =>
      app.query("SELECT app.whatsapp_registrar_mensagem($1, $2, NULL, false, NULL, 'A3', false, $2, 'Contato', 'audio', NULL, NULL, now(), NULL, NULL, NULL, false)", [instancia, CONTATO]);
    await registrar();
    expect(await ouvido("A3")).toBeNull();
    expect(await marcar(dono, "A3")).toBe(true);
    await registrar();
    expect(await ouvido("A3")).toBeInstanceOf(Date);
  });

  it("a tela não muda o campo direto", async () => {
    await expect(withPerson(app, dono, (db) => db.execute(sql`UPDATE whatsapp_messages SET heard_at = NULL WHERE chat_id = ${chat}::uuid`))).rejects.toThrow();
  });
});
