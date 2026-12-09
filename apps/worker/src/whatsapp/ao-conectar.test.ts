import { randomUUID } from "node:crypto";

import { migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agendarAoConectar, FILA_AO_CONECTAR, ouvirConexoesDoWhatsApp, RODADAS_AO_CONECTAR } from "./ao-conectar.ts";

describe("rodadas ao conectar", () => {
  it("agenda as rodadas do número, cada uma única na janela de 2 min", async () => {
    const enviados: Array<{ nome: string; dados: object; opcoes: { startAfter: number; singletonKey: string; singletonSeconds: number } }> = [];
    const chaves = new Set<string>();
    const fila = {
      send: async (nome: string, dados: object, opcoes: { startAfter: number; singletonKey: string; singletonSeconds: number }) => {
        // Como o pg-boss: a mesma chave na mesma janela não entra de novo.
        if (chaves.has(opcoes.singletonKey)) return null;
        chaves.add(opcoes.singletonKey);
        enviados.push({ nome, dados, opcoes });
        return randomUUID();
      },
    };
    const numero = randomUUID();
    expect(await agendarAoConectar(fila, numero)).toBe(RODADAS_AO_CONECTAR.length);
    expect(RODADAS_AO_CONECTAR[0]).toBeLessThanOrEqual(20);
    expect(enviados.every((e) => e.opcoes.singletonSeconds === 120)).toBe(true);
    expect(enviados.map((e) => [e.nome, e.opcoes.startAfter])).toEqual(RODADAS_AO_CONECTAR.map((s) => [FILA_AO_CONECTAR, s]));
    expect(enviados.every((e) => (e.dados as { numberId: string }).numberId === numero)).toBe(true);
    // Oscilou dentro da janela: nada de novo.
    expect(await agendarAoConectar(fila, numero)).toBe(0);
  });
});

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

describe.skipIf(!available)("aviso de número conectado (0106)", () => {
  let owner: pg.Pool;
  const tag = randomUUID().replaceAll("-", "").slice(0, 10);
  let numero = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = new pg.Pool({ connectionString: urls.owner, max: 2 });
    const dono = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`conecta-${tag}@omni.invalid`])).rows[0]!.id;
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Linha', 'outro', $2, 'conectando') RETURNING id", [`omni-${tag}`, dono])).rows[0]!.id;
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await owner?.end();
  });

  it("avisa o worker só quando o número passa a conectado", async () => {
    const recebidos: string[] = [];
    const parar = ouvirConexoesDoWhatsApp(urls.worker, (id) => recebidos.push(id));
    const esperar = async (cond: () => boolean) => {
      for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 100));
    };
    try {
      // O ouvinte precisa estar escutando antes da mudança.
      await new Promise((r) => setTimeout(r, 700));
      await owner.query("UPDATE whatsapp_numbers SET status = 'conectado' WHERE id = $1", [numero]);
      await esperar(() => recebidos.includes(numero));
      expect(recebidos.filter((x) => x === numero)).toHaveLength(1);
      // Continua conectado (só outro campo muda): sem aviso.
      await owner.query("UPDATE whatsapp_numbers SET status = 'conectado', profile_name = 'Outro' WHERE id = $1", [numero]);
      await owner.query("UPDATE whatsapp_numbers SET status = 'desconectado' WHERE id = $1", [numero]);
      await new Promise((r) => setTimeout(r, 500));
      expect(recebidos.filter((x) => x === numero)).toHaveLength(1);
      // Reconectou: aviso de novo.
      await owner.query("UPDATE whatsapp_numbers SET status = 'conectado' WHERE id = $1", [numero]);
      await esperar(() => recebidos.filter((x) => x === numero).length === 2);
      expect(recebidos.filter((x) => x === numero)).toHaveLength(2);
    } finally {
      await parar();
    }
  });
});
