import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool } from "./client.ts";
import { migrate } from "./migrate.ts";

/** Grupo "Missão XXXX" se liga sozinho à missão (0093), nos dois sentidos, e a recusa vale. */
const urls = { owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test" };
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

describe.skipIf(!available)("grupo da missão pelo nome", () => {
  let owner: pg.Pool;
  const tag = randomUUID().slice(0, 6);
  let numero = "";
  let dono = "";
  const codigo = () => String(1000 + Math.floor(Math.random() * 8999));
  const codigos: string[] = [];

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    dono = (await owner.query("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`dono-${tag}@grupos.invalid`])).rows[0].id;
    numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Meu', 'outro', $2, 'conectado') RETURNING id", [`omni-grp${tag}`, dono])).rows[0].id;
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    if (codigos.length) await owner?.query("DELETE FROM missions WHERE code = ANY($1)", [codigos]);
    await owner?.end();
  });

  const missao = async () => {
    let c = codigo();
    while ((await owner.query("SELECT 1 FROM missions WHERE code = $1", [c])).rowCount) c = codigo();
    codigos.push(c);
    const id = (await owner.query("INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at) VALUES ($1, $2, 'Cliente Fictício', true, now()) RETURNING id", [c, `grp-${tag}-${c}`])).rows[0].id as string;
    return { id, code: c };
  };
  const grupo = async (nome: string) =>
    (await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, true, $3) RETURNING id", [numero, `120363${Date.now()}${Math.floor(Math.random() * 1000)}@g.us`, nome])).rows[0].id as string;
  const ligadas = async (chat: string) => (await owner.query("SELECT mission_id FROM whatsapp_chat_missions WHERE chat_id = $1", [chat])).rows.map((r) => r.mission_id);

  it("liga ao chegar, ao renomear e quando a missão chega depois; só pelo começo do nome; a recusa vale", async () => {
    const m1 = await missao();
    const g1 = await grupo(`Missão ${m1.code} - Cliente Fictício`);
    expect(await ligadas(g1)).toEqual([m1.id]);
    // Número no meio do nome não liga sozinho (fica a sugestão).
    const g2 = await grupo(`Obra ${m1.code}`);
    expect(await ligadas(g2)).toEqual([]);
    // Renomeado para "MISSÃO XXXX": liga.
    await owner.query("UPDATE whatsapp_chats SET name = $2 WHERE id = $1", [g2, `MISSÃO ${m1.code}`]);
    expect(await ligadas(g2)).toEqual([m1.id]);
    // O grupo antes da missão: liga quando a missão chega do filtroAPP.
    let c3 = codigo();
    while ((await owner.query("SELECT 1 FROM missions WHERE code = $1", [c3])).rowCount || c3 === m1.code) c3 = codigo();
    const g3 = await grupo(`Missao ${c3}/Itaporã`);
    expect(await ligadas(g3)).toEqual([]);
    codigos.push(c3);
    const m3 = (await owner.query("INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at) VALUES ($1, $2, 'Outro Cliente', true, now()) RETURNING id", [c3, `grp-${tag}-${c3}`])).rows[0].id;
    expect(await ligadas(g3)).toEqual([m3]);
    // Desligado à mão (com a recusa): renomear de novo não religa.
    await owner.query("DELETE FROM whatsapp_chat_missions WHERE chat_id = $1", [g1]);
    await owner.query("INSERT INTO whatsapp_link_dismissals (chat_id, mission_id, dismissed_by) VALUES ($1, $2, $3)", [g1, m1.id, dono]);
    await owner.query("UPDATE whatsapp_chats SET name = $2 WHERE id = $1", [g1, `Missão ${m1.code} (novo nome)`]);
    expect(await ligadas(g1)).toEqual([]);
    // Conversa com pessoa não entra.
    const pessoa = (await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, '5547900000099@s.whatsapp.net', false, $2) RETURNING id", [numero, `Missão ${m1.code}`])).rows[0].id;
    expect(await ligadas(pessoa)).toEqual([]);
  });

  it("renomeado para outra missão: a ligação automática antiga sai, a feita à mão fica (0129)", async () => {
    const [velha, nova, aMao] = [await missao(), await missao(), await missao()];
    const g = await grupo(`Missão ${velha.code} - Cliente Fictício`);
    await owner.query("INSERT INTO whatsapp_chat_missions (chat_id, mission_id, linked_by) VALUES ($1, $2, $3)", [g, aMao.id, dono]);
    const jid = (await owner.query("SELECT jid FROM whatsapp_chats WHERE id = $1", [g])).rows[0].jid;
    const renomear = async (nome: string, instancia = `omni-grp${tag}`) =>
      (await owner.query("SELECT app.whatsapp_grupo_renomeado($1, $2, $3) AS mudou", [instancia, jid, nome])).rows[0].mudou;
    // Nome sem número de missão não desliga nada.
    expect(await renomear("Obra do cliente")).toBe(true);
    expect((await ligadas(g)).sort()).toEqual([velha.id, aMao.id].sort());
    expect(await renomear(`Missão ${nova.code} - Cliente Fictício`)).toBe(true);
    expect((await ligadas(g)).sort()).toEqual([nova.id, aMao.id].sort());
    // Mesmo nome, nome vazio e outro número: nada muda.
    expect(await renomear(`Missão ${nova.code} - Cliente Fictício`)).toBe(false);
    expect(await renomear("  ")).toBe(false);
    expect(await renomear("Outro", "omni-inexistente")).toBe(false);
    // Já ligado à mão à missão do nome novo: a ligação à mão continua, sem duplicar.
    expect(await renomear(`Missão ${aMao.code}`)).toBe(true);
    expect((await owner.query("SELECT mission_id, linked_by FROM whatsapp_chat_missions WHERE chat_id = $1", [g])).rows).toEqual([{ mission_id: aMao.id, linked_by: dono }]);
  });
});
