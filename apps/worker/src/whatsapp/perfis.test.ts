import { randomUUID } from "node:crypto";

import { createPool, createWorkerDb, migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { atualizarPerfis, conferirNomesDosGrupos } from "./perfis.ts";

/** Nome dos grupos (whatsapp-perfis): o grupo sem nome pega o nome pelos dados do grupo. */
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

describe.skipIf(!available)("nome dos grupos", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  const tag = randomUUID().replaceAll("-", "").slice(0, 10);
  const instancia = `omni-${tag}`;
  const semNome = `12036300${tag.replace(/\D/g, "7").padEnd(10, "7").slice(0, 10)}@g.us`;
  const comNome = `12036311${tag.replace(/\D/g, "8").padEnd(10, "8").slice(0, 10)}@g.us`;
  let numero = "";

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
    const dono = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`dono-${tag}@omni.invalid`])).rows[0]!.id;
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Linha', 'outro', $2, 'conectado') RETURNING id", [instancia, dono])).rows[0]!.id;
    await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, true, NULL), ($1, $3, true, 'Já tem nome')", [numero, semNome, comNome]);
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await Promise.all([owner?.end(), worker?.end()]);
  });

  it("o grupo sem nome pega o nome pelos dados do grupo; o que já tem nome não é consultado", async () => {
    const consultados: string[] = [];
    const fonte = {
      conversas: async () => [],
      contatos: async () => [],
      dadosDoGrupo: async (inst: string, jid: string) => {
        if (inst !== instancia) return null;
        consultados.push(jid);
        return { nome: "Missão 1234 - Cliente", descricao: null, foto: null, dono: null, criadoEm: null, soAdminsEditam: false, soAdminsEnviam: false, participantes: [] };
      },
    };
    await atualizarPerfis(createWorkerDb(worker), fonte);
    expect(consultados).toEqual([semNome]);
    const nomes = (await owner.query<{ jid: string; name: string | null }>("SELECT jid, name FROM whatsapp_chats WHERE number_id = $1 ORDER BY jid", [numero])).rows;
    expect(Object.fromEntries(nomes.map((n) => [n.jid, n.name]))).toEqual({ [semNome]: "Missão 1234 - Cliente", [comNome]: "Já tem nome" });
  });

  it("número recém-conectado: só ele, e todos os grupos sem nome numa leitura só", async () => {
    // Outro número conectado no banco de teste não é consultado.
    const lidos: string[] = [];
    const outroGrupo = `12036322${tag.replace(/\D/g, "9").padEnd(10, "9").slice(0, 10)}@g.us`;
    await owner.query("UPDATE whatsapp_chats SET name = NULL WHERE number_id = $1 AND jid = $2", [numero, semNome]);
    await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, true, NULL)", [numero, outroGrupo]);
    let porGrupo = 0;
    const fonte = {
      conversas: async (inst: string) => {
        lidos.push(inst);
        return [];
      },
      contatos: async () => [],
      dadosDoGrupo: async () => {
        porGrupo += 1;
        return null;
      },
      nomesDosGrupos: async (inst: string) =>
        inst === instancia
          ? [
              { jid: semNome, nome: "Obra A" },
              { jid: outroGrupo, nome: "Obra B" },
              { jid: comNome, nome: "Não troca por aqui" },
            ]
          : [],
    };
    const r = await atualizarPerfis(createWorkerDb(worker), fonte, { numberId: numero, todosOsGrupos: true });
    expect(lidos).toEqual([instancia]);
    expect(r.gruposDeUmaVez).toBe(2);
    // Todos ganharam nome: nenhum precisou da leitura grupo a grupo.
    expect(porGrupo).toBe(0);
    const nomes = (await owner.query<{ jid: string; name: string | null }>("SELECT jid, name FROM whatsapp_chats WHERE number_id = $1", [numero])).rows;
    expect(Object.fromEntries(nomes.map((n) => [n.jid, n.name]))).toEqual({ [semNome]: "Obra A", [outroGrupo]: "Obra B", [comNome]: "Já tem nome" });
  });

  it("grupo renomeado no WhatsApp: a lista antiga não vale por cima; a conferência diária acerta (0129)", async () => {
    const db = createWorkerDb(worker);
    const nome = async (jid: string) => (await owner.query<{ name: string }>("SELECT name FROM whatsapp_chats WHERE number_id = $1 AND jid = $2", [numero, jid])).rows[0]!.name;
    await owner.query("UPDATE whatsapp_chats SET name = 'Obra antiga' WHERE number_id = $1", [numero]);
    const r = await conferirNomesDosGrupos(db, {
      nomesDosGrupos: async (inst: string) => {
        if (inst !== instancia) return [];
        // Trocado enquanto a leitura corria: o nome da leitura já é velho.
        await owner.query("UPDATE whatsapp_chats SET name = 'Trocado agora' WHERE number_id = $1 AND jid = $2", [numero, comNome]);
        return [{ jid: semNome, nome: "Obra nova" }, { jid: comNome, nome: "Leitura velha" }];
      },
    });
    expect(r.renomeados).toBe(1);
    expect(await nome(semNome)).toBe("Obra nova");
    expect(await nome(comNome)).toBe("Trocado agora");
    // A lista de conversas da Evolution segue com o nome de quando a conversa foi criada.
    await atualizarPerfis(db, {
      conversas: async (inst: string) => (inst === instancia ? [{ jid: semNome, grupo: true, nome: "Obra antiga", foto: null, ultimaEm: null }] : []),
      contatos: async () => [],
    });
    expect(await nome(semNome)).toBe("Obra nova");
  });

  it("nome novo avisa a tela do dono na hora (08/12/2026); sem mudança, não avisa", async () => {
    const ouvinte = new pg.Client({ connectionString: urls.owner });
    await ouvinte.connect();
    const avisos: Array<{ numberId?: string; nomes?: boolean; chatId?: string }> = [];
    ouvinte.on("notification", (m) => {
      if (m.channel !== "omni_whatsapp" || !m.payload) return;
      const x = JSON.parse(m.payload) as { numberId?: string; nomes?: boolean; chatId?: string };
      if (x.numberId === numero) avisos.push(x);
    });
    await ouvinte.query("LISTEN omni_whatsapp");
    try {
      const contato = `5547900${tag.replace(/\D/g, "3").padEnd(6, "3").slice(0, 6)}@s.whatsapp.net`;
      const fonte = {
        conversas: async (inst: string) => (inst === instancia ? [{ jid: contato, grupo: false, nome: "Cliente da obra", foto: null, ultimaEm: null }] : []),
        contatos: async () => [],
      };
      const esperar = async (n: number) => {
        for (let i = 0; i < 50 && avisos.length < n; i++) await new Promise((r) => setTimeout(r, 20));
      };
      await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name) VALUES ($1, $2, false, NULL)", [numero, contato]);
      const r = await atualizarPerfis(createWorkerDb(worker), fonte, { numberId: numero });
      expect(r.atualizadas).toBeGreaterThan(0);
      await esperar(1);
      expect(avisos.filter((x) => x.nomes)).toEqual([{ numberId: numero, nomes: true }]);
      // Rodada seguinte, nada mudou: nenhum aviso novo.
      avisos.length = 0;
      expect((await atualizarPerfis(createWorkerDb(worker), fonte, { numberId: numero })).atualizadas).toBe(0);
      await new Promise((r) => setTimeout(r, 200));
      expect(avisos.filter((x) => x.nomes)).toEqual([]);
    } finally {
      await ouvinte.end();
    }
  });
});
