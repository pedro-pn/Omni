import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate, withPerson } from "@omni/db";
import { cifrarChaveDoGatilho } from "@omni/integrations/gatilhos";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { avisarGatilhos } from "./gatilhos.ts";

/** Gatilhos de automação (0128): quem avisa, quando, o que vai no aviso e quem pode cadastrar. */
const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  app: process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test",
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
const MESTRA = "ab".repeat(32);
const URL_ROBO = "https://api2.cursor.sh/automations/webhook/teste";

describe.skipIf(!(await disponivel()))("gatilhos de automação", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  let worker: pg.Pool;
  const tag = randomUUID().slice(0, 8);
  let dono = "";
  let outra = "";
  let numero = "";
  let grupo = "";
  let fora = "";
  const gatilho = randomUUID();
  const chamar = vi.fn<(url: string, chave: string, corpo: object) => Promise<{ ok: true } | { ok: false; erro: string }>>();

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 2);
    worker = createPool(urls.worker, 3);
    const pessoa = async (n: string) => {
      const id = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, $2) RETURNING id", [`${n}-${tag}@omni.invalid`, n])).rows[0].id as string;
      await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, 'operacao')", [id]);
      return id;
    };
    dono = await pessoa("dono");
    outra = await pessoa("outra");
    numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Meu', 'outro', $2, 'conectado') RETURNING id", [`omni-gat${tag}`, dono])).rows[0].id;
    const conversa = async (jid: string) => (await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, true, 'Segredo') RETURNING id", [numero, jid])).rows[0].id as string;
    grupo = await conversa("120363000000000061@g.us");
    fora = await conversa("120363000000000062@g.us");
  });
  beforeEach(async () => {
    chamar.mockReset().mockResolvedValue({ ok: true });
    await owner.query("DELETE FROM whatsapp_messages WHERE chat_id IN ($1, $2)", [grupo, fora]);
    await owner.query("DELETE FROM whatsapp_outbox WHERE chat_id = $1", [grupo]);
    await owner.query("DELETE FROM whatsapp_gatilhos WHERE person_id = $1", [dono]);
    await owner.query("INSERT INTO whatsapp_gatilhos (id, person_id, nome, url, chave_cifrada) VALUES ($1, $2, 'Robô', $3, $4)", [gatilho, dono, URL_ROBO, cifrarChaveDoGatilho("chave-de-teste", MESTRA, gatilho)]);
    await owner.query("INSERT INTO whatsapp_gatilho_conversas (gatilho_id, chat_id, avisado_ate) VALUES ($1, $2, now() - interval '1 hour')", [gatilho, grupo]);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM notifications WHERE person_id = $1", [dono]);
    await owner?.query("DELETE FROM whatsapp_gatilhos WHERE person_id = $1", [dono]);
    await owner?.query("DELETE FROM whatsapp_outbox WHERE chat_id = $1", [grupo]);
    await owner?.query("DELETE FROM whatsapp_messages WHERE chat_id IN ($1, $2)", [grupo, fora]);
    await owner?.query("DELETE FROM whatsapp_chats WHERE number_id = $1", [numero]);
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await owner?.query("UPDATE people SET active = false WHERE id IN ($1, $2)", [dono, outra]);
    await Promise.all([owner?.end(), app?.end(), worker?.end()]);
  });

  const chega = (id: string, { ha = 30, enviadaHa = ha, minha = false, chat = grupo, tipo = "texto" }: { ha?: number; enviadaHa?: number; minha?: boolean; chat?: string; tipo?: string } = {}) =>
    owner.query(
      "INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, body, sent_at, created_at) VALUES ($1, $2, $3, $4, 'texto sigiloso', now() - make_interval(secs => $5), now() - make_interval(secs => $6))",
      [chat, id, minha, tipo, enviadaHa, ha],
    );
  const rodar = (modo: "real" | "ensaio" = "real") => avisarGatilhos(createWorkerDb(worker), { modo, mestra: MESTRA, app: "https://omni.exemplo.com", chamar });
  const estado = async () => (await owner.query("SELECT falhas, ultimo_erro, tentar_em, avisado_em FROM whatsapp_gatilhos WHERE id = $1", [gatilho])).rows[0];

  it("junta as mensagens num aviso só, sem texto nem nome, e não repete", async () => {
    await chega("A1", { ha: 40 });
    await chega("A2", { ha: 20 });
    await chega("F1", { chat: fora });
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(1);
    const [url, chave, corpo] = chamar.mock.calls[0]!;
    expect([url, chave]).toEqual([URL_ROBO, "chave-de-teste"]);
    expect(corpo).toMatchObject({ evento: "whatsapp.mensagem_nova", conversas: [{ id: grupo, link: `https://omni.exemplo.com/?conversa=${grupo}`, mensagens_novas: 2 }] });
    expect(JSON.stringify(corpo)).not.toMatch(/sigiloso|Segredo|@g\.us/);
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(1);
    await chega("A3", { ha: 16 });
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(2);
  });

  it("espera a conversa parar, mas no máximo 1 min", async () => {
    await chega("B1", { ha: 5 });
    await rodar();
    expect(chamar).not.toHaveBeenCalled();
    await chega("B0", { ha: 65 });
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(1);
  });

  it("mensagem antiga, sem conteúdo ou gatilho desligado: não avisa", async () => {
    await chega("C1", { enviadaHa: 3 * 3600 });
    await chega("C2", { tipo: "outro" });
    await rodar();
    await chega("C3");
    await owner.query("UPDATE whatsapp_gatilhos SET ativo = false WHERE id = $1", [gatilho]);
    await rodar();
    expect(chamar).not.toHaveBeenCalled();
  });

  it("as minhas pelo celular só se eu pedir; as que saíram pelo Omni, nunca", async () => {
    await chega("D1", { minha: true });
    await rodar();
    expect(chamar).not.toHaveBeenCalled();
    await owner.query("UPDATE whatsapp_gatilhos SET incluir_minhas = true WHERE id = $1", [gatilho]);
    // Envio pelo Omni ainda sem o id do WhatsApp: espera.
    const saida = (await owner.query("INSERT INTO whatsapp_outbox (chat_id, person_id, body, mode, status) VALUES ($1, $2, 'x', 'real', 'registrada') RETURNING id", [grupo, dono])).rows[0].id;
    await rodar();
    expect(chamar).not.toHaveBeenCalled();
    // Era esta: não avisa.
    await owner.query("UPDATE whatsapp_outbox SET wa_id = 'D1', status = 'enviada' WHERE id = $1", [saida]);
    await rodar();
    expect(chamar).not.toHaveBeenCalled();
    await chega("D2", { minha: true });
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(1);
    expect(chamar.mock.calls[0]![2]).toMatchObject({ conversas: [{ mensagens_novas: 1 }] });
  });

  it("em ensaio não chama ninguém", async () => {
    await chega("E1");
    expect(await rodar("ensaio")).toMatchObject({ ensaio: 1, avisados: 0 });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("falhou: guarda o motivo, espera e tenta de novo; na quinta, avisa no sino", async () => {
    await chega("G1");
    chamar.mockResolvedValue({ ok: false, erro: "O Grok não respondeu." });
    await rodar();
    expect(await estado()).toMatchObject({ falhas: 1, ultimo_erro: "O Grok não respondeu.", avisado_em: null });
    await rodar();
    expect(chamar).toHaveBeenCalledTimes(1);
    const avisos = async () => (await owner.query("SELECT count(*)::int AS n FROM notifications WHERE person_id = $1 AND kind = 'gatilho_falhou'", [dono])).rows[0].n;
    expect(await avisos()).toBe(0);
    await owner.query("UPDATE whatsapp_gatilhos SET falhas = 4, tentar_em = NULL WHERE id = $1", [gatilho]);
    await rodar();
    expect(await avisos()).toBe(1);
    chamar.mockResolvedValue({ ok: true });
    await owner.query("UPDATE whatsapp_gatilhos SET tentar_em = NULL WHERE id = $1", [gatilho]);
    await rodar();
    expect(await estado()).toMatchObject({ falhas: 0, ultimo_erro: null, tentar_em: null, avisado_em: expect.any(Date) });
  });

  it("a nova tentativa leva o mesmo id; com mensagem nova, outro", async () => {
    const id = (n: number) => (chamar.mock.calls[n]![2] as { event_id: string }).event_id;
    const denovo = () => owner.query("UPDATE whatsapp_gatilhos SET tentar_em = NULL WHERE id = $1", [gatilho]).then(() => rodar());
    chamar.mockResolvedValue({ ok: false, erro: "Sem resposta." });
    await chega("H1", { ha: 40 });
    await rodar();
    await denovo();
    expect(id(0)).toMatch(/^[0-9a-f]{64}$/);
    expect(id(1)).toBe(id(0));
    await chega("H2", { ha: 20 });
    await denovo();
    expect(id(2)).not.toBe(id(0));
  });

  it("cada pessoa só vê os seus e só escolhe conversas do próprio número; os dados exportados vão sem a chave", async () => {
    const lista = (quem: string) => withPerson(app, quem, async (db) => (await db.execute(sql`SELECT id FROM whatsapp_gatilhos`)).rows.length);
    expect(await lista(dono)).toBe(1);
    expect(await lista(outra)).toBe(0);
    const dela = randomUUID();
    await withPerson(app, outra, (db) => db.execute(sql`INSERT INTO whatsapp_gatilhos (id, person_id, nome, url, chave_cifrada) VALUES (${dela}, ${outra}, 'Dela', ${URL_ROBO}, ${Buffer.alloc(40)})`));
    const recusa = (p: Promise<unknown>) => expect(p.catch((e: Error & { cause?: Error }) => Promise.reject(e.cause ?? e))).rejects.toThrow(/row-level security/);
    await recusa(withPerson(app, outra, (db) => db.execute(sql`INSERT INTO whatsapp_gatilho_conversas (gatilho_id, chat_id) VALUES (${dela}, ${grupo})`)));
    await recusa(withPerson(app, outra, (db) => db.execute(sql`INSERT INTO whatsapp_gatilho_conversas (gatilho_id, chat_id) VALUES (${gatilho}, ${grupo})`)));
    await withPerson(app, dono, (db) => db.execute(sql`INSERT INTO whatsapp_gatilho_conversas (gatilho_id, chat_id) VALUES (${gatilho}, ${fora})`));
    const d = (await withPerson(app, dono, (db) => db.execute<{ d: { gatilhos_de_automacao: unknown[] } }>(sql`SELECT app.meus_dados() AS d`))).rows[0]!.d;
    expect(d.gatilhos_de_automacao).toEqual([expect.objectContaining({ nome: "Robô", conversas: expect.arrayContaining([grupo, fora]) })]);
    expect(JSON.stringify(d)).not.toContain("chave_cifrada");
    // Desativou a pessoa: o gatilho sai na hora.
    await owner.query("UPDATE people SET active = false WHERE id = $1", [outra]);
    expect((await owner.query("SELECT 1 FROM whatsapp_gatilhos WHERE id = $1", [dela])).rowCount).toBe(0);
  });
});
