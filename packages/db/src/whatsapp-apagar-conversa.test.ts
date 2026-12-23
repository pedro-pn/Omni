import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool, withPerson } from "./client.ts";
import { migrate } from "./migrate.ts";

/** Apagar conversa (0126): só o dono, só com pessoa; o que é de antes não volta por nenhum caminho. */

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

describe.skipIf(!available)("apagar conversa do WhatsApp", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  const tag = randomUUID().slice(0, 6);
  const instancia = `omni-apagar${tag}`;
  const CONTATO = "5547900000051@s.whatsapp.net";
  const LID = "555555555555551@lid";
  let dono = "";
  let diretora = "";
  let numero = "";
  let chat = "";
  let grupo = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 3);
    const pessoa = async (nome: string, perfil: string) => {
      const id = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, $2) RETURNING id", [`${nome}-${tag}@apagar.invalid`, nome])).rows[0].id as string;
      await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, $2)", [id, perfil]);
      return id;
    };
    dono = await pessoa("dono", "operacao");
    diretora = await pessoa("diretora", "diretoria");
    numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu', 'outro', $2, '5547900000001', 'conectado') RETURNING id", [instancia, dono])).rows[0].id;
    await chega("M1", "2026-12-01T10:00:00Z");
    await chega("M2", "2026-12-01T11:00:00Z");
    chat = (await owner.query("SELECT id FROM whatsapp_chats WHERE number_id = $1 AND jid = $2", [numero, CONTATO])).rows[0].id;
    grupo = (await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, last_message_at) VALUES ($1, '120363000000000051@g.us', true, now()) RETURNING id", [numero])).rows[0].id;
    await owner.query("INSERT INTO whatsapp_outbox (chat_id, person_id, body, file_name, file_mime, file_size, mode, status, created_at) VALUES ($1, $2, 'segredo', 'medicao.pdf', 'application/pdf', 10, 'real', 'enviada', '2026-12-01T10:30:00Z')", [chat, dono]);
    await owner.query("INSERT INTO whatsapp_reactions (chat_id, wa_id, reactor, emoji, reacted_at) VALUES ($1, 'M1', 'me', '👍', now())", [chat]);
    await owner.query("INSERT INTO whatsapp_chat_pins (person_id, chat_id) VALUES ($1, $2)", [dono, chat]);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_chats WHERE number_id = $1", [numero]).catch(() => undefined);
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]).catch(() => undefined);
    await owner?.query("UPDATE people SET active = false WHERE email LIKE $1", [`%-${tag}@apagar.invalid`]);
    await Promise.all([owner?.end(), app?.end()]);
  });

  /** Como o webhook grava. */
  const chega = async (id: string, em: string) =>
    (await app.query("SELECT app.whatsapp_registrar_mensagem($1, $2, NULL, false, '5547900000051', $3, false, NULL, 'Contato', 'texto', $3, NULL, $4) AS nova", [instancia, CONTATO, id, em])).rows[0].nova as boolean;
  const apagar = (quem: string, qual: string, ate: string | null) =>
    withPerson(app, quem, async (db) => (await db.execute<{ ok: boolean }>(sql`SELECT app.whatsapp_apagar_conversa(${qual}::uuid, ${ate}::timestamptz) AS ok`)).rows[0]!.ok);
  const mensagens = async () => (await owner.query("SELECT wa_id FROM whatsapp_messages WHERE chat_id = $1 ORDER BY sent_at", [chat])).rows.map((r) => r.wa_id as string);
  const conversa = async () => (await owner.query("SELECT last_message_at AS em, last_preview AS previa, cleared_at AS apagada FROM whatsapp_chats WHERE id = $1", [chat])).rows[0] as { em: Date | null; previa: string | null; apagada: Date | null };

  it("só o dono do número, e só conversa com pessoa", async () => {
    expect(await apagar(diretora, chat, null)).toBe(false);
    expect(await apagar(dono, grupo, null)).toBe(false);
    expect(await mensagens()).toEqual(["M1", "M2"]);
  });

  it("mensagem que chegou depois do pedido fica; a conversa continua na lista", async () => {
    expect(await apagar(dono, chat, "2026-12-01T10:00:00Z")).toBe(true);
    expect(await mensagens()).toEqual(["M2"]);
    expect((await conversa()).previa).toBe("M2");
    expect((await owner.query("SELECT 1 FROM whatsapp_reactions WHERE chat_id = $1", [chat])).rowCount).toBe(0);
  });

  it("apagada: sai da lista, perde o fixado e o envio registrado fica sem o texto", async () => {
    expect(await apagar(dono, chat, "2026-12-01T11:00:00Z")).toBe(true);
    expect(await mensagens()).toEqual([]);
    expect(await conversa()).toEqual({ em: null, previa: null, apagada: new Date("2026-12-01T11:00:00Z") });
    expect((await owner.query("SELECT 1 FROM whatsapp_chat_pins WHERE chat_id = $1", [chat])).rowCount).toBe(0);
    expect((await owner.query("SELECT body, file_name, file_size::int FROM whatsapp_outbox WHERE chat_id = $1", [chat])).rows).toEqual([{ body: "[conversa apagada]", file_name: "[arquivo]", file_size: 10 }]);
  });

  it("a releitura e o histórico não trazem de volta; mensagem nova traz só ela", async () => {
    expect(await chega("M2", "2026-12-01T11:00:00Z")).toBe(false);
    await withPerson(app, dono, (db) => db.execute(sql`SELECT app.whatsapp_conversa_do_dono(${numero}::uuid, ${CONTATO}, NULL, false, '5547900000051', NULL, '2026-12-01T11:00:00Z'::timestamptz, 'M2')`));
    expect((await conversa()).em).toBeNull();
    expect(await chega("M3", "2026-12-01T12:00:00Z")).toBe(true);
    expect(await mensagens()).toEqual(["M3"]);
    expect((await conversa()).previa).toBe("M3");
  });

  it("a conversa do @lid que se junta à do número leva a marca de apagada", async () => {
    await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, cleared_at) VALUES ($1, $2, false, '2026-12-02T00:00:00Z')", [numero, LID]);
    await owner.query("SELECT app.whatsapp_conversa($1, $2, $3, false, '5547900000051', NULL)", [numero, CONTATO, LID]);
    expect((await conversa()).apagada).toEqual(new Date("2026-12-02T00:00:00Z"));
    expect(await mensagens()).toEqual(["M3"]);
  });
});
