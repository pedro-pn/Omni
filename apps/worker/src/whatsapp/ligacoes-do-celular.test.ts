import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate } from "@omni/db";
import { WhatsAppError, type LigacaoDoCelular } from "@omni/integrations/whatsapp";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lerLigacoesDoCelular } from "./ligacoes-do-celular.ts";

/** Ligações do celular (0108): o telefone de quem veio só pelo @lid e a gravação pelo banco. */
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

describe.skipIf(!available)("ligações do celular no worker", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  const tag = randomUUID().replaceAll("-", "").slice(0, 8);
  const linha = `55479${tag.replace(/\D/g, "3").padEnd(8, "3").slice(0, 8)}`;
  let numero = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
    const dono = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`lig-${tag}@omni.invalid`])).rows[0]!.id;
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Linha', 'outro', $2, $3, 'conectado') RETURNING id", [`omni-l${tag}`, dono, linha])).rows[0]!.id;
    // O @lid da conversa já tem o telefone; o da agenda também.
    await owner.query("INSERT INTO whatsapp_chats (number_id, jid, lid, is_group, phone) VALUES ($1, '5547900000031@s.whatsapp.net', '333333333333331@lid', false, '5547900000031')", [numero]);
    await owner.query("INSERT INTO whatsapp_contacts (number_id, jid, lid, phone, saved_name) VALUES ($1, '5547900000032@s.whatsapp.net', '333333333333332@lid', '5547900000032', 'Bia')", [numero]);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await Promise.all([owner?.end(), worker?.end()]);
  });

  it("acha o telefone do @lid (conversa, agenda, ponte) e grava cada ligação uma vez", async () => {
    const ligacoes: LigacaoDoCelular[] = [
      { callId: "L1", jid: "5547900000030@s.whatsapp.net", recebida: true, video: false, resultado: "perdida", inicio: 1764100000, duracao: 0 },
      { callId: "L2", jid: "333333333333331@lid", recebida: false, video: false, resultado: "atendida", inicio: 1764100100, duracao: 60 },
      { callId: "L3", jid: "333333333333332@lid", recebida: true, video: true, resultado: "atendida", inicio: 1764100200, duracao: 30 },
      { callId: "L4", jid: "333333333333333@lid", recebida: true, video: false, resultado: "recusada", inicio: 1764100300, duracao: 0 },
      { callId: "L5", jid: "333333333333334@lid", recebida: true, video: false, resultado: "perdida", inicio: 1764100400, duracao: 0 },
    ].map((l) => ({ ...l, callId: `${l.callId}-${tag}` }) as LigacaoDoCelular);
    const perguntados: string[][] = [];
    const ponte = {
      ligacoes: async (tel: string) => {
        if (tel !== linha) throw new WhatsAppError("linha", 409);
        return { ligacoes, doHistorico: 3 };
      },
      lids: async (_tel: string, lids: string[]) => {
        perguntados.push(lids);
        return { mapa: Object.fromEntries(lids.map((l) => [l, l === "333333333333333@lid" ? "5547900000033" : null])) };
      },
    };
    const r = await lerLigacoesDoCelular(createWorkerDb(worker), ponte, { numberId: numero });
    expect(r).toMatchObject({ numeros: 1, lidas: 5, gravadas: 5, semTelefone: 1, erros: 0 });
    // Só os @lid que a conversa e a agenda não resolveram vão à ponte.
    expect(perguntados).toEqual([["333333333333333@lid", "333333333333334@lid"]]);
    const linhas = (await owner.query("SELECT call_id, peer_phone, video FROM whatsapp_call_log WHERE number_id = $1 ORDER BY call_id", [numero])).rows;
    expect(linhas.map((l) => [l.call_id.split("-")[0], l.peer_phone])).toEqual([
      ["L1", "5547900000030"],
      ["L2", "5547900000031"],
      ["L3", "5547900000032"],
      ["L4", "5547900000033"],
      ["L5", null],
    ]);
    // De novo: nada a gravar.
    expect((await lerLigacoesDoCelular(createWorkerDb(worker), ponte, { numberId: numero })).gravadas).toBe(0);
  });
});
