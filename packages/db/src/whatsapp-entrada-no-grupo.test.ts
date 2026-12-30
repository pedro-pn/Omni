import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool } from "./client.ts";
import { migrate } from "./migrate.ts";

/** Adicionado a um grupo (0130): a conversa nasce na hora, com quem adicionou, sem esperar a primeira mensagem. */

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

describe.skipIf(!available)("entrada num grupo do WhatsApp", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  const tag = randomUUID().slice(0, 6);
  const instancia = `omni-entr${tag}`;
  const EU = "5547900000001@s.whatsapp.net";
  const ANA = "5547900000011@s.whatsapp.net";
  let numero = "";
  let missao = "";
  const codigo = String(1000 + Math.floor(Math.random() * 8999));

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 2);
    const dono = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`dono-${tag}@entrada.invalid`])).rows[0].id;
    numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu', 'outro', $2, '5547900000001', 'conectado') RETURNING id", [instancia, dono])).rows[0].id;
    await owner.query("INSERT INTO whatsapp_contacts (number_id, jid, lid, phone, saved_name) VALUES ($1, $2, '999001@lid', '5547900000011', 'Ana (obra)')", [numero, ANA]);
    missao = (await owner.query("INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at) VALUES ($1, $2, 'Cliente Fictício', true, now()) ON CONFLICT (code) DO UPDATE SET is_active = true RETURNING id", [codigo, `entr-${tag}`])).rows[0].id;
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await owner?.query("DELETE FROM missions WHERE filtroapp_project_id = $1", [`entr-${tag}`]);
    await owner?.query("UPDATE people SET active = false WHERE email = $1", [`dono-${tag}@entrada.invalid`]);
    await Promise.all([owner?.end(), app?.end()]);
  });

  let seq = 0;
  const entrar = async (p: { nome?: string; autor?: string | null; lid?: string | null; criador?: string | null; jid?: string }) => {
    const jid = p.jid ?? `12036300000000${1000 + ++seq}@g.us`;
    const { rows } = await app.query("SELECT app.whatsapp_entrada_no_grupo($1, $2, $3, $4, $5, $6) AS ok", [instancia, jid, p.nome ?? "Obra", p.autor ?? null, p.lid ?? null, p.criador ?? null]);
    const c = (await owner.query("SELECT id, name, last_message_at AS em, last_preview AS previa FROM whatsapp_chats WHERE number_id = $1 AND jid = $2", [numero, jid])).rows[0];
    const ms = c ? (await owner.query("SELECT kind, body, from_me FROM whatsapp_messages WHERE chat_id = $1", [c.id])).rows : [];
    return { ok: rows[0].ok as boolean, jid, c, ms };
  };

  it("cria a conversa com o nome e quem adicionou, não lida; o evento repetido não duplica; liga à missão", async () => {
    const r = await entrar({ nome: `Missão ${codigo} - Cliente`, autor: ANA, lid: "999001@lid", criador: ANA });
    expect(r.ok).toBe(true);
    expect(r.c).toMatchObject({ name: `Missão ${codigo} - Cliente`, previa: "Ana (obra) adicionou você ao grupo" });
    expect(r.c.em).not.toBeNull();
    expect(r.ms).toEqual([{ kind: "aviso", body: "Ana (obra) adicionou você ao grupo", from_me: false }]);
    expect((await owner.query("SELECT mission_id FROM whatsapp_chat_missions WHERE chat_id = $1", [r.c.id])).rows).toEqual([{ mission_id: missao }]);
    const outra = await entrar({ jid: r.jid, nome: `Missão ${codigo} - Cliente`, autor: ANA });
    expect(outra.ok).toBe(false);
    expect(outra.ms).toHaveLength(1);
  });

  it("quem adicionou só pelo @lid, desconhecido, sem autor, e o grupo que eu criei", async () => {
    expect((await entrar({ lid: "999001@lid" })).c.previa).toBe("Ana (obra) adicionou você ao grupo");
    expect((await entrar({ autor: "5547900000099@s.whatsapp.net" })).c.previa).toBe("Adicionaram você ao grupo");
    expect((await entrar({})).c.previa).toBe("Você entrou no grupo");
    // O que eu mesmo fiz não conta como não lida nem notifica.
    expect((await entrar({ autor: EU, criador: EU })).ms).toEqual([{ kind: "aviso", body: "Você criou o grupo", from_me: true }]);
    expect((await entrar({ autor: EU, criador: ANA })).ms).toEqual([{ kind: "aviso", body: "Você entrou no grupo", from_me: true }]);
  });

  it("número desconhecido ou conversa que não é grupo: nada", async () => {
    expect((await entrar({ jid: ANA })).ok).toBe(false);
    expect((await app.query("SELECT app.whatsapp_entrada_no_grupo('omni-naoexiste', '120363000000009999@g.us', 'X', NULL, NULL, NULL) AS ok")).rows[0].ok).toBe(false);
  });
});
