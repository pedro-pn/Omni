import { createHash, randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import * as callSchema from "./schema.ts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPool, withPerson } from "./client.ts";
import { migrate } from "./migrate.ts";
import {
  auditLog,
  emailSignatureImages,
  emailSignatures,
  functionAssignments,
  missionResponsibles,
  missions,
  people,
  personProfiles,
  prismaCredentials,
  syncRuns,
  whatsappChatFavorites,
  whatsappPollVotes,
  whatsappStatuses,
  whatsappTranscriptions,
  whatsappFigurinhas,
  whatsappFigurinhaPastas,
  whatsappFigurinhasEstado,
  whatsappFundoImagens,
  whatsappFundos,
  novidadesVistas,
} from "./schema.ts";
import { hashSessionToken, login, logout, resolveSession } from "./sessions.ts";

/**
 * Testes de permissão no banco real (omni_test). Em CI rodam sempre; localmente
 * são pulados se o Postgres do docker-compose.dev.yml não estiver de pé.
 */

const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  app: process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test",
  worker: process.env.TEST_DATABASE_URL_WORKER ?? "postgres://omni_worker:omni_worker_dev@localhost:5433/omni_test",
};

async function databaseAvailable(): Promise<boolean> {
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

const available = await databaseAvailable();
if (!available) console.warn("[rls] Postgres de teste indisponível — rode `npm run db:up`. Testes de RLS pulados.");

/** O Drizzle embrulha o erro do Postgres; a mensagem original fica em `cause`. */
async function expectDbError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e as Error & { cause?: Error },
  );
  expect(error, "a operação deveria ter sido recusada").not.toBeNull();
  expect(`${error?.message} | ${error?.cause?.message ?? ""}`).toMatch(pattern);
}

describe.skipIf(!available)("RLS e sessões", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  let worker: pg.Pool;
  let adminId: string;
  let commonId: string;

  const email = (tag: string) => `${tag}-${randomUUID().slice(0, 8)}@filtrovali.com.br`;

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 4);
    worker = createPool(urls.worker, 2);

    const admin = await owner.query<{ id: string }>(
      "INSERT INTO people (email, display_name) VALUES ($1, 'Admin de teste') RETURNING id",
      [email("admin")],
    );
    adminId = admin.rows[0]!.id;
    await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, 'admin')", [adminId]);

    const common = await owner.query<{ id: string }>(
      "INSERT INTO people (email, display_name) VALUES ($1, 'Pessoa comum') RETURNING id",
      [email("comum")],
    );
    commonId = common.rows[0]!.id;
  });

  afterAll(async () => {
    await Promise.all([owner?.end(), app?.end(), worker?.end()]);
  });

  it("chamadas: somente o dono controla a linha; gravações exigem compartilhamento explícito até para gestão", async () => {
    const createPerson = async (profile: string) => {
      const id = (await owner.query<{ id: string }>("insert into people(email,display_name) values($1,'Pessoa de teste de chamadas') returning id", [email("calls")])).rows[0]!.id;
      await owner.query("insert into person_profiles(person_id,profile) values($1,$2)", [id, profile]); return id;
    };
    const a = await createPerson("operacao"), b = await createPerson("operacao"), director = await createPerson("diretoria");
    const number = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id) values($1,'Linha de teste','outro',$2) returning id", [`omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`, a])).rows[0]!.id;
    await owner.query("insert into whatsapp_number_members(number_id,person_id) values($1,$2)", [number, b]);
    for (const [person, expected] of [[a, true], [b, false], [adminId, false], [director, false]] as const) {
      const check = await withPerson(app, person, db => db.execute<{ ok: boolean }>(sql`select app.pode_usar_linha_chamada(${number}::uuid) as ok`));
      expect(check.rows[0]?.ok).toBe(expected);
    }
    await expectDbError(withPerson(app, a, db => db.insert(callSchema.whatsappCallPermissions).values({ personId: a, canRecord: true })), /row-level security/);
    await withPerson(app, adminId, db => db.insert(callSchema.whatsappCallPermissions).values({ personId: a, canRecord: true, updatedBy: adminId }));
    const record = randomUUID().replaceAll("-", "");
    const register = async (person: string, key = record) => (await app.query<{ ok: boolean }>(
      "select app.chamada_registrar($1,$2,$3,'5511999990000','saida','encerrada',now(),now(),now(),true,true,false,now()+interval '1 day') as ok", [number, person, key])).rows[0]!.ok;
    expect(await register(b)).toBe(false);
    expect(await register(a)).toBe(true);
    const call = (await owner.query<{ id: string }>("select id from whatsapp_calls where recording_id=$1", [record])).rows[0]!.id;
    // Retenção de 5 anos (0050): o banco aceita o vencimento informado pelo serviço de voz, com teto de 10 anos.
    const longa = randomUUID().replaceAll("-", ""), outra = randomUUID().replaceAll("-", "");
    await app.query("select app.chamada_registrar($1,$2,$3,'5511999990000','saida','encerrada',now(),now(),now(),true,true,false,now()+interval '5 years')", [number, a, longa]);
    await app.query("select app.chamada_registrar($1,$2,$3,'5511999990000','saida','encerrada',now(),now(),now(),true,true,false,now()+interval '50 years')", [number, a, outra]);
    const anos = (await owner.query<{ recording_id: string; anos: number }>("select recording_id, round(extract(epoch from expires_at - created_at) / 31557600)::int as anos from whatsapp_calls where recording_id in ($1, $2)", [longa, outra])).rows;
    expect(Object.fromEntries(anos.map((r) => [r.recording_id === longa ? "cinco" : "teto", r.anos]))).toEqual({ cinco: 5, teto: 10 });
    // Motivo do fim (0114): gravado só quando a ligação acaba, primeiro motivo fica; fora do formato, sem motivo.
    const semResposta = randomUUID().replaceAll("-", ""), estranho = randomUUID().replaceAll("-", "");
    const evento = (key: string, estado: string, fim: boolean, motivo: string | null) => app.query(
      `select app.chamada_registrar($1,$2,$3,'5511999990000','saida',$4,now(),null,${fim ? "now()" : "null"},false,false,false,now()+interval '1 day',$5)`, [number, a, key, estado, motivo]);
    await evento(semResposta, "tocando", false, "tempo_sem_resposta");
    expect((await owner.query("select end_reason from whatsapp_calls where recording_id=$1", [semResposta])).rows[0]!.end_reason).toBeNull();
    await evento(semResposta, "encerrada", true, "tempo_sem_resposta");
    await evento(semResposta, "encerrada", true, "encerrada_pelo_operador");
    await evento(estranho, "encerrada", true, "Ignore'; drop");
    const motivos = (await owner.query<{ recording_id: string; end_reason: string | null }>("select recording_id, end_reason from whatsapp_calls where recording_id in ($1, $2, $3)", [semResposta, estranho, longa])).rows;
    expect(Object.fromEntries(motivos.map((r) => [r.recording_id === semResposta ? "semResposta" : r.recording_id === estranho ? "estranho" : "antiga", r.end_reason]))).toEqual({ semResposta: "tempo_sem_resposta", estranho: null, antiga: null });
    const visible = (person: string) => withPerson(app, person, db => db.select().from(callSchema.whatsappCalls).where(eq(callSchema.whatsappCalls.id, call)));
    expect(await visible(a)).toHaveLength(1);
    for (const person of [b, adminId, director]) expect(await visible(person)).toHaveLength(0);
    await expectDbError(withPerson(app, b, db => db.insert(callSchema.whatsappCallShares).values({ callId: call, personId: director, sharedBy: b })), /row-level security/);
    await withPerson(app, a, db => db.insert(callSchema.whatsappCallShares).values({ callId: call, personId: b, sharedBy: a }));
    expect(await visible(b)).toHaveLength(1);
    expect(await visible(adminId)).toHaveLength(0);
    await expectDbError(withPerson(app, b, db => db.insert(callSchema.whatsappCallShares).values({ callId: call, personId: director, sharedBy: b })), /row-level security/);
    await withPerson(app, b, db => db.delete(callSchema.whatsappCallShares).where(eq(callSchema.whatsappCallShares.callId, call)));
    expect(await visible(b)).toHaveLength(1); // destinatário não revoga nem administra compartilhamentos
    await withPerson(app, a, db => db.delete(callSchema.whatsappCallShares).where(eq(callSchema.whatsappCallShares.callId, call)));
    expect(await visible(b)).toHaveLength(0);
    await owner.query("update whatsapp_numbers set owner_person_id=$2 where id=$1", [number, b]);
    expect(await visible(a)).toHaveLength(1); expect(await visible(b)).toHaveLength(0); // troca da linha não transfere gravações
    expect(await register(a, randomUUID().replaceAll("-", ""))).toBe(false);
    expect(await register(a)).toBe(true); // replay final idempotente da chamada do dono anterior
    await withPerson(app, a, db => db.insert(callSchema.whatsappCallShares).values({ callId: call, personId: b, sharedBy: a }));
    // Resumo pela IA só a pedido do dono (0039): quem recebeu o compartilhamento não manda o áudio à OpenAI.
    const pedir = (person: string) => withPerson(app, person, db => db.execute<{ ok: boolean }>(sql`select app.pedir_resumo_chamada(${call}::uuid) as ok`)).then(r => r.rows[0]?.ok);
    expect(await pedir(b)).toBe(false);
    expect(await pedir(director)).toBe(false);
    expect(await pedir(a)).toBe(true);
    expect((await visible(a))[0]?.summaryStatus).toBe("pendente");
    expect(await pedir(a)).toBe(false); // já pedido: não volta para a fila
    await expectDbError(withPerson(app, a, db => db.update(callSchema.whatsappCalls).set({ summaryStatus: "pendente" }).where(eq(callSchema.whatsappCalls.id, call))), /permission denied/);
    // Transcrição (0062): o worker grava; vê quem ouve a gravação; resumida sem transcrição pode ser pedida de novo.
    await owner.query("update whatsapp_calls set summary_status='resumida', summary='{}'::jsonb, transcript=NULL where id=$1", [call]);
    expect(await pedir(a)).toBe(true);
    await owner.query("update whatsapp_calls set summary_status='resumida', transcript='Olá, tudo bem? Combinado amanhã.' where id=$1", [call]);
    expect(await pedir(a)).toBe(false); // já tem transcrição
    expect((await visible(b))[0]?.transcript).toBe("Olá, tudo bem? Combinado amanhã.");
    expect(await visible(director)).toHaveLength(0);
    await expectDbError(withPerson(app, a, db => db.update(callSchema.whatsappCalls).set({ transcript: "x" }).where(eq(callSchema.whatsappCalls.id, call))), /permission denied/);
    const refused = await withPerson(app, b, db => db.execute<{ ok: boolean }>(sql`select app.excluir_gravacao(${call}::uuid) as ok`));
    expect(refused.rows[0]?.ok).toBe(false);
    await withPerson(app, a, db => db.execute(sql`select app.excluir_gravacao(${call}::uuid)`));
    expect(await visible(b)).toHaveLength(0);
    expect((await visible(a))[0]?.audio).toBe(false);
    expect((await visible(a))[0]?.transcript).toBeNull(); // excluir apaga a transcrição junto
    expect((await visible(a))[0]?.summary).toBeNull();
  });

  it("os papéis do web e do worker não têm BYPASSRLS nem superusuário", async () => {
    const { rows } = await owner.query<{ rolname: string; rolbypassrls: boolean; rolsuper: boolean }>(
      "SELECT rolname, rolbypassrls, rolsuper FROM pg_roles WHERE rolname IN ('omni_app', 'omni_worker')",
    );
    expect(rows).toHaveLength(2);
    for (const role of rows) {
      expect(role.rolbypassrls).toBe(false);
      expect(role.rolsuper).toBe(false);
    }
  });

  it("nenhuma função do esquema app fica aberta a PUBLIC (só GRANT explícito)", async () => {
    const { rows } = await owner.query<{ f: string }>(
      `SELECT p.proname AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'app' AND (p.proacl IS NULL OR EXISTS (
          SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))`,
    );
    expect(rows.map((r) => r.f)).toEqual([]);
  });

  it("toda tabela do esquema public tem RLS ligado (fora o controle das migrations)", async () => {
    const { rows } = await owner.query<{ t: string }>(
      `SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity AND c.relname <> 'schema_migrations'`,
    );
    expect(rows.map((r) => r.t)).toEqual([]);
  });

  it("sem pessoa na transação, o web não vê ninguém", async () => {
    const rows = await withPerson(app, null, (db) => db.select().from(people));
    expect(rows).toHaveLength(0);
  });

  it("com pessoa logada, o web vê o diretório", async () => {
    const rows = await withPerson(app, commonId, (db) => db.select({ id: people.id }).from(people));
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([adminId, commonId]));
  });

  it("o web não lê a tabela de sessões", async () => {
    await expect(app.query("SELECT * FROM sessions")).rejects.toThrow(/permission denied/);
  });

  it("o web não vê nem mexe na fila de arquivos da retenção (0081)", async () => {
    await expect(app.query("SELECT * FROM arquivos_para_apagar")).rejects.toThrow(/permission denied/);
    await expect(app.query("INSERT INTO arquivos_para_apagar (sp_drive_id, sp_item_id, origem) VALUES ('d', 'i', 'canal')")).rejects.toThrow(/permission denied/);
  });

  it("pessoa comum não concede perfil; admin concede", async () => {
    await expectDbError(
      withPerson(app, commonId, (db) =>
        db.insert(personProfiles).values({ personId: commonId, profile: "diretoria", grantedBy: commonId }),
      ),
      /row-level security/,
    );

    await withPerson(app, adminId, (db) =>
      db.insert(personProfiles).values({ personId: commonId, profile: "gerente", grantedBy: adminId }),
    );
    const { rows } = await owner.query("SELECT 1 FROM person_profiles WHERE person_id = $1 AND profile = 'gerente'", [
      commonId,
    ]);
    expect(rows).toHaveLength(1);
  });

  it("diretoria não concede o perfil admin", async () => {
    const directorId = (
      await owner.query<{ id: string }>(
        "INSERT INTO people (email, display_name) VALUES ($1, 'Diretoria de teste') RETURNING id",
        [email("dir")],
      )
    ).rows[0]!.id;
    await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, 'diretoria')", [directorId]);

    await expectDbError(
      withPerson(app, directorId, (db) =>
        db.insert(personProfiles).values({ personId: commonId, profile: "admin", grantedBy: directorId }),
      ),
      /row-level security/,
    );
  });

  it("só quem administra configura funções da empresa", async () => {
    await expectDbError(
      withPerson(app, commonId, (db) =>
        db.insert(functionAssignments).values({ functionCode: "qualidade", personId: commonId, startsOn: "2026-10-26" }),
      ),
      /row-level security/,
    );

    await withPerson(app, adminId, (db) =>
      db.insert(functionAssignments).values({ functionCode: "qualidade", personId: commonId, startsOn: "2026-10-26" }),
    );
  });

  it("auditoria: só inserção, com o próprio autor, e leitura restrita", async () => {
    await withPerson(app, commonId, (db) => db.insert(auditLog).values({ actorPersonId: commonId, action: "teste" }));

    await expectDbError(
      withPerson(app, commonId, (db) => db.insert(auditLog).values({ actorPersonId: adminId, action: "falsificado" })),
      /row-level security/,
    );

    const visibleToCommon = await withPerson(app, commonId, (db) => db.select().from(auditLog));
    expect(visibleToCommon).toHaveLength(0);

    await expect(owner.query("UPDATE audit_log SET action = 'x'")).rejects.toThrow(/somente inserção/);
    await expect(owner.query("DELETE FROM audit_log")).rejects.toThrow(/somente inserção/);
  });

  it("login cria a pessoa e a sessão; logout revoga", async () => {
    const mail = email("login");
    const { personId, token } = await login(app, {
      entraOid: randomUUID(),
      email: mail,
      displayName: "Pessoa Nova",
      userAgent: "vitest",
      ip: "127.0.0.1",
    });
    expect(await resolveSession(app, token)).toBe(personId);

    const fresh = await withPerson(app, personId, (db) => db.select().from(people).where(eq(people.id, personId)));
    expect(fresh[0]?.email).toBe(mail);

    await logout(app, token);
    expect(await resolveSession(app, token)).toBeNull();
  });

  it("a sessão vale 30 dias contados do login", async () => {
    const { personId, token } = await login(app, { entraOid: randomUUID(), email: email("trinta"), displayName: "Trinta" });
    const hash = hashSessionToken(token);
    const { rows } = await owner.query("SELECT expires_at - created_at = interval '30 days' AS ok FROM sessions WHERE token_hash = $1", [hash]);
    expect(rows).toEqual([{ ok: true }]);
    const passar = (dias: number) => owner.query("UPDATE sessions SET expires_at = created_at + interval '30 days' - make_interval(days => $2) WHERE token_hash = $1", [hash, dias]);
    await passar(29);
    expect(await resolveSession(app, token)).toBe(personId);
    await passar(31);
    expect(await resolveSession(app, token)).toBeNull();
  });

  it("e-mail já ligado a outra conta Microsoft é recusado", async () => {
    const mail = email("dup");
    await login(app, { entraOid: randomUUID(), email: mail, displayName: "A" });
    await expect(login(app, { entraOid: randomUUID(), email: mail, displayName: "B" })).rejects.toThrow(
      /outra conta Microsoft/,
    );
  });

  it("pessoa desativada perde a sessão e não entra de novo", async () => {
    const mail = email("off");
    const { personId, token } = await login(app, { entraOid: null, email: mail, displayName: "Sai" });
    await owner.query("UPDATE people SET active = false WHERE id = $1", [personId]);
    expect(await resolveSession(app, token)).toBeNull();
    await expect(login(app, { entraOid: null, email: mail, displayName: "Sai" })).rejects.toThrow(/desativada/);
  });

  it("token inválido não resolve", async () => {
    expect(await resolveSession(app, "nao-existe")).toBeNull();
    expect(await resolveSession(app, "")).toBeNull();
  });

  it("o worker lê pessoas sem precisar de pessoa na transação", async () => {
    const { rows } = await worker.query("SELECT id FROM people WHERE id = $1", [adminId]);
    expect(rows).toHaveLength(1);
  });

  it("credencial do Prisma: cada pessoa só vê e grava a própria", async () => {
    const credencial = (personId: string) => ({
      personId,
      environment: "sandbox" as const,
      tokenCiphertext: Buffer.from("cifrado"),
      scopes: ["feedback.write"],
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await withPerson(app, commonId, (db) => db.insert(prismaCredentials).values(credencial(commonId)));

    const doAdmin = await withPerson(app, adminId, (db) => db.select().from(prismaCredentials));
    expect(doAdmin.find((c) => c.personId === commonId)).toBeUndefined();
    const propria = await withPerson(app, commonId, (db) => db.select().from(prismaCredentials));
    expect(propria).toHaveLength(1);

    await expectDbError(
      withPerson(app, adminId, (db) => db.insert(prismaCredentials).values(credencial(commonId))),
      /row-level security/,
    );
  });

  describe("missões (espelho do filtroAPP)", () => {
    // Códigos 9xxx são deste teste; o teste do sync usa 8xxx.
    beforeAll(async () => {
      await owner.query("DELETE FROM missions WHERE code LIKE '9%'");
      await worker.query(
        `INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at)
         VALUES ('9001', 'rls-9001', 'Cliente RLS', true, now())`,
      );
      await worker.query(
        `INSERT INTO mission_responsibles (mission_id, role, name, email, filtroapp_updated_at)
         SELECT id, 'LEADER', 'Líder RLS', 'lider.rls@filtrovali.com.br', now() FROM missions WHERE code = '9001'`,
      );
    });

    it("pessoa sem perfil não vê missões; com perfil vê", async () => {
      const semPerfil = (
        await owner.query<{ id: string }>(
          "INSERT INTO people (email, display_name) VALUES ($1, 'Recém-chegado') RETURNING id",
          [email("novo")],
        )
      ).rows[0]!.id;
      const nenhuma = await withPerson(app, semPerfil, (db) => db.select().from(missions).where(eq(missions.code, "9001")));
      expect(nenhuma).toHaveLength(0);
      const semResponsaveis = await withPerson(app, semPerfil, (db) => db.select().from(missionResponsibles));
      expect(semResponsaveis).toHaveLength(0);

      const vistas = await withPerson(app, adminId, (db) => db.select().from(missions).where(eq(missions.code, "9001")));
      expect(vistas).toHaveLength(1);
      const responsaveis = await withPerson(app, adminId, (db) =>
        db.select().from(missionResponsibles).where(eq(missionResponsibles.missionId, vistas[0]!.id)),
      );
      expect(responsaveis).toHaveLength(1);
    });

    it("o web não escreve em missões (só o worker)", async () => {
      await expectDbError(
        withPerson(app, adminId, (db) =>
          db.insert(missions).values({ code: "9002", filtroappProjectId: "rls-9002", clientName: "X", isActive: true, filtroappUpdatedAt: new Date() }),
        ),
        /permission denied/,
      );
      await expectDbError(
        withPerson(app, adminId, (db) => db.update(missions).set({ stage: "FINISHED" }).where(eq(missions.code, "9001"))),
        /permission denied/,
      );
    });

    it("histórico de sincronizações só para quem administra", async () => {
      await worker.query("INSERT INTO sync_runs (source, resource, status) VALUES ('teste', 'rls', 'ok')");
      const comum = await withPerson(app, commonId, (db) => db.select().from(syncRuns));
      expect(comum).toHaveLength(0);
      const admin = await withPerson(app, adminId, (db) => db.select().from(syncRuns));
      expect(admin.length).toBeGreaterThan(0);
    });
  });

  describe("presença na conversa (0096)", () => {
    it("avisa a conversa certa por pg_notify, sem guardar; ignora conversa de fora e estado estranho; só o omni_app executa", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha de presença','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const contato = `55479${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}@s.whatsapp.net`;
      const chat = (await owner.query<{ id: string }>("insert into whatsapp_chats(number_id,jid,is_group,lid) values($1,$2,false,'98765432109876@lid') returning id", [numero, contato])).rows[0]!.id;
      const ouvinte = new pg.Client({ connectionString: urls.app });
      await ouvinte.connect();
      const avisos: Array<Record<string, unknown>> = [];
      ouvinte.on("notification", (n) => n.channel === "omni_whatsapp_presenca" && avisos.push(JSON.parse(n.payload ?? "{}")));
      await ouvinte.query("LISTEN omni_whatsapp_presenca");
      try {
        const avisar = (jid: string, quem: string, estado: string) => app.query("select app.whatsapp_avisar_presenca($1,$2,$3,$4,$5)", [instancia, jid, quem, estado, null]);
        await avisar(contato, contato, "digitando");
        await avisar("98765432109876@lid", "98765432109876@lid", "online"); // pelo @lid
        await avisar("5547000000000@s.whatsapp.net", contato, "online"); // conversa que não existe
        await avisar(contato, contato, "invisivel");
        await avisar(contato, "x@broadcast", "online");
        await new Promise((r) => setTimeout(r, 200));
        expect(avisos).toEqual([
          { chatId: chat, quem: contato, estado: "digitando", visto: null },
          { chatId: chat, quem: "98765432109876@lid", estado: "online", visto: null },
        ]);
        await expectDbError(worker.query("select app.whatsapp_avisar_presenca($1,$2,$3,'online',null)", [instancia, contato, contato]), /permission denied/);
      } finally {
        await ouvinte.end();
      }
    });
  });

  describe("conversas favoritas e detalhe da mensagem (0097)", () => {
    it("favorita só a própria pessoa e só conversa que ela vê; o detalhe entra com a mensagem", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha favoritas','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const grupo = `120363${Date.now()}@g.us`;
      const chat = (await owner.query<{ id: string }>("insert into whatsapp_chats(number_id,jid,is_group,name) values($1,$2,true,'Grupo de teste') returning id", [numero, grupo])).rows[0]!.id;
      await withPerson(app, commonId, (db) => db.insert(whatsappChatFavorites).values({ personId: commonId, chatId: chat }));
      // O admin não vê o WhatsApp dos outros (0054): nem favorita a conversa, nem vê a favorita.
      await expectDbError(withPerson(app, adminId, (db) => db.insert(whatsappChatFavorites).values({ personId: adminId, chatId: chat })), /row-level security/);
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappChatFavorites).where(eq(whatsappChatFavorites.chatId, chat)))).toHaveLength(0);
      const dados = await withPerson(app, commonId, (db) => db.execute<{ d: { whatsapp_conversas_favoritas: Array<{ conversa: string }> } }>(sql`select app.meus_dados() as d`));
      expect(dados.rows[0]!.d.whatsapp_conversas_favoritas.map((f) => f.conversa)).toContain(chat);
      // Mensagem com detalhe: guarda e a prévia diz o que é (visualização única não mostra o conteúdo).
      const registrar = (id: string, tipo: string, detalhe: unknown) =>
        app.query("select app.whatsapp_registrar_mensagem($1,$2,null,true,null,$3,false,'5547900000011@s.whatsapp.net','Ana',$4,null,null,now(),null,null,null,false,'{}',$5)", [instancia, grupo, id, tipo, JSON.stringify(detalhe)]);
      await registrar("LOC1", "localizacao", { localizacao: { lat: -26.9, lng: -48.66, nome: null, endereco: null } });
      await registrar("VU1", "imagem", { visualizacaoUnica: true });
      const linhas = await owner.query<{ wa_id: string; detail: unknown }>("select wa_id, detail from whatsapp_messages where chat_id = $1 order by wa_id", [chat]);
      expect(linhas.rows).toEqual([
        { wa_id: "LOC1", detail: { localizacao: { lat: -26.9, lng: -48.66, nome: null, endereco: null } } },
        { wa_id: "VU1", detail: { visualizacaoUnica: true } },
      ]);
      expect((await owner.query("select last_preview from whatsapp_chats where id = $1", [chat])).rows[0].last_preview).toBe("[visualização única]");
      // Detalhe que não é objeto (ou grande demais) não entra.
      await registrar("X1", "texto", ["lista"]);
      expect((await owner.query("select detail from whatsapp_messages where chat_id = $1 and wa_id = 'X1'", [chat])).rows[0].detail).toBeNull();
    });
  });

  describe("controle da conversa (0098)", () => {
    it("só o dono do número silencia, bloqueia e muda as temporárias; as vencidas somem e o envio perde o texto", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha controle','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const contato = `55479${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}@s.whatsapp.net`;
      const chat = (await owner.query<{ id: string }>("insert into whatsapp_chats(number_id,jid,is_group) values($1,$2,false) returning id", [numero, contato])).rows[0]!.id;
      const ajustar = (pessoa: string, campo: string, ate: string | null, segundos: number | null, bloqueada: boolean | null) =>
        withPerson(app, pessoa, (db) => db.execute<{ ok: boolean }>(sql`select app.whatsapp_ajustar_conversa(${chat}::uuid, ${campo}, ${ate}::timestamptz, ${segundos}::int, ${bloqueada}::boolean) as ok`));
      expect((await ajustar(adminId, "silenciar", "infinity", null, null)).rows[0]!.ok).toBe(false);
      expect((await ajustar(commonId, "silenciar", "infinity", null, null)).rows[0]!.ok).toBe(true);
      expect((await ajustar(commonId, "temporarias", null, 604800, null)).rows[0]!.ok).toBe(true);
      expect((await ajustar(commonId, "bloqueio", null, null, true)).rows[0]!.ok).toBe(true);
      const c = (await owner.query("select muted_until = 'infinity' as sempre, ephemeral_seconds, blocked_at is not null as bloqueada from whatsapp_chats where id = $1", [chat])).rows[0];
      expect(c).toEqual({ sempre: true, ephemeral_seconds: 604800, bloqueada: true });
      // Mensagem com expiração: guarda quando vence; vencida, some (e o registro do envio fica sem o texto).
      const registrar = (id: string, em: string, expiracao: number | null) =>
        app.query("select app.whatsapp_registrar_mensagem($1,$2,null,false,null,$3,true,null,null,'texto','segredo',null,$4::timestamptz,null,null,null,false,'{}',null,$5)", [instancia, contato, id, em, expiracao]);
      await registrar("TEMP1", new Date(Date.now() - 2 * 86400_000).toISOString(), 86400);
      await registrar("TEMP2", new Date().toISOString(), 86400);
      await owner.query("insert into whatsapp_outbox(chat_id, person_id, body, mode, status, wa_id) values($1,$2,'segredo','real','enviada','TEMP1')", [chat, commonId]);
      expect((await owner.query("select ephemeral_seconds from whatsapp_chats where id = $1", [chat])).rows[0].ephemeral_seconds).toBe(86400);
      await expectDbError(app.query("select app.whatsapp_apagar_vencidas()"), /permission denied/);
      const apagadas = (await worker.query<{ n: number }>("select app.whatsapp_apagar_vencidas() as n")).rows[0]!.n;
      expect(apagadas).toBeGreaterThanOrEqual(1);
      expect((await owner.query("select wa_id from whatsapp_messages where chat_id = $1 order by wa_id", [chat])).rows.map((r) => r.wa_id)).toEqual(["TEMP2"]);
      expect((await owner.query("select body from whatsapp_outbox where chat_id = $1 and wa_id = 'TEMP1'", [chat])).rows[0].body).toBe("[mensagem temporária]");
    });
  });

  describe("enquetes (0099)", () => {
    it("voto só em enquete guardada; troca a escolha, tira com lista vazia; quem não vê a conversa não vê o voto; sai com a enquete", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha enquete','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const grupo = `120363${Date.now()}9@g.us`;
      const chat = (await owner.query<{ id: string }>("insert into whatsapp_chats(number_id,jid,is_group) values($1,$2,true) returning id", [numero, grupo])).rows[0]!.id;
      await app.query(
        "select app.whatsapp_registrar_mensagem($1,$2,null,true,null,'POLL1',true,null,null,'enquete','Almoço?',null,now(),null,null,null,false,'{}',$3,null)",
        [instancia, grupo, JSON.stringify({ enquete: { opcoes: ["Sim", "Não"], multipla: false } })],
      );
      expect((await owner.query("select last_preview from whatsapp_chats where id = $1", [chat])).rows[0].last_preview).toBe("📊 Almoço?");
      const votar = (quem: string | null, opcoes: string[], em: string, deMim = false) =>
        app.query("select app.whatsapp_registrar_voto($1,$2,null,$3,$4,$5,$6,$7::timestamptz)", [instancia, grupo, "POLL1", deMim, quem, opcoes, em]);
      const ana = "5547900000011@s.whatsapp.net";
      await votar(ana, ["Sim"], "2026-11-30T12:00:00Z");
      await votar(ana, ["Não"], "2026-11-30T12:05:00Z");
      await votar(ana, ["Sim"], "2026-11-30T12:01:00Z"); // mais antigo: não passa por cima
      await votar(null, ["Sim"], "2026-11-30T12:02:00Z", true);
      await app.query("select app.whatsapp_registrar_voto($1,$2,null,'NAOEXISTE',false,$3,'{Sim}',now())", [instancia, grupo, ana]);
      const votos = await withPerson(app, commonId, (db) => db.select({ quem: whatsappPollVotes.voterJid, opcoes: whatsappPollVotes.options }).from(whatsappPollVotes).where(eq(whatsappPollVotes.chatId, chat)));
      expect(votos.sort((a, b) => a.quem.localeCompare(b.quem))).toEqual([
        { quem: ana, opcoes: ["Não"] },
        { quem: "eu", opcoes: ["Sim"] },
      ]);
      // Admin não vê o WhatsApp dos outros (0054): nem os votos.
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappPollVotes).where(eq(whatsappPollVotes.chatId, chat)))).toHaveLength(0);
      await votar(ana, [], "2026-11-30T12:10:00Z");
      expect((await owner.query("select count(*)::int as n from whatsapp_poll_votes where chat_id = $1", [chat])).rows[0].n).toBe(1);
      await owner.query("delete from whatsapp_messages where chat_id = $1 and wa_id = 'POLL1'", [chat]);
      expect((await owner.query("select count(*)::int as n from whatsapp_poll_votes where chat_id = $1", [chat])).rows[0].n).toBe(0);
    });
  });

  describe("transcrição de mensagem de voz (0100)", () => {
    it("quem vê a conversa pede e vê; quem não vê, não; só de áudio; sai com a mensagem", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha voz','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const chat = (await owner.query<{ id: string }>("insert into whatsapp_chats(number_id,jid,is_group) values($1,$2,false) returning id", [numero, `55479${String(Date.now()).slice(-8)}@s.whatsapp.net`])).rows[0]!.id;
      const msg = async (tipo: string) => (await owner.query<{ id: string }>("insert into whatsapp_messages(chat_id,wa_id,from_me,kind,sent_at) values($1,$2,false,$3,now()) returning id", [chat, `T${randomUUID().slice(0, 8)}`, tipo])).rows[0]!.id;
      const audio = await msg("audio");
      const texto = await msg("texto");
      const pedir = (pessoa: string, mensagem: string) =>
        withPerson(app, pessoa, (db) => db.insert(whatsappTranscriptions).values({ messageId: mensagem, chatId: chat, text: "Bom dia, chego às 8.", model: "teste", createdBy: pessoa }));
      await pedir(commonId, audio);
      await expectDbError(pedir(commonId, texto), /row-level security/);
      // O admin não vê o WhatsApp dos outros (0054): nem pede, nem vê.
      await expectDbError(pedir(adminId, await msg("audio")), /row-level security/);
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappTranscriptions).where(eq(whatsappTranscriptions.chatId, chat)))).toHaveLength(0);
      expect(await withPerson(app, commonId, (db) => db.select({ t: whatsappTranscriptions.text }).from(whatsappTranscriptions).where(eq(whatsappTranscriptions.chatId, chat)))).toEqual([{ t: "Bom dia, chego às 8." }]);
      await owner.query("delete from whatsapp_messages where id = $1", [audio]);
      expect((await owner.query("select count(*)::int as n from whatsapp_transcriptions where chat_id = $1", [chat])).rows[0].n).toBe(0);
    });
  });

  describe("status do WhatsApp (0101)", () => {
    it("só o dono do número vê e marca como visto; de mais de 24 h não entra; o worker apaga os vencidos", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha status','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const registrar = (id: string, em: string) =>
        app.query("select app.whatsapp_registrar_status_contato($1,$2,false,'5547900000011@s.whatsapp.net','Ana','imagem','Obra',null,$3::timestamptz)", [instancia, id, em]);
      await registrar("ST01", new Date().toISOString());
      await registrar("ST02", new Date(Date.now() - 25 * 3600_000).toISOString());
      const meus = await withPerson(app, commonId, (db) => db.select({ wa: whatsappStatuses.waId }).from(whatsappStatuses).where(eq(whatsappStatuses.numberId, numero)));
      expect(meus).toEqual([{ wa: "ST01" }]);
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappStatuses).where(eq(whatsappStatuses.numberId, numero)))).toHaveLength(0);
      const visto = await withPerson(app, adminId, (db) => db.update(whatsappStatuses).set({ seenAt: new Date() }).where(eq(whatsappStatuses.numberId, numero)).returning({ id: whatsappStatuses.id }));
      expect(visto).toHaveLength(0);
      await withPerson(app, commonId, (db) => db.update(whatsappStatuses).set({ seenAt: new Date() }).where(eq(whatsappStatuses.numberId, numero)));
      await owner.query("update whatsapp_statuses set expires_at = now() - interval '1 minute' where number_id = $1", [numero]);
      expect((await worker.query<{ n: number }>("select app.whatsapp_apagar_status_vencidos() as n")).rows[0]!.n).toBeGreaterThanOrEqual(1);
      expect((await owner.query("select count(*)::int as n from whatsapp_statuses where number_id = $1", [numero])).rows[0].n).toBe(0);
    });
  });

  describe("apagar o meu status (0118)", () => {
    it("o dono apaga só os status dele, não os dos contatos; ninguém mais apaga", async () => {
      const instancia = `omni-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
      const numero = (await owner.query<{ id: string }>("insert into whatsapp_numbers(instance_name,label,purpose,owner_person_id,status) values($1,'Linha status','outro',$2,'conectado') returning id", [instancia, commonId])).rows[0]!.id;
      const agora = new Date().toISOString();
      await app.query("select app.whatsapp_registrar_status_contato($1,'MEU1',true,null,null,'texto','Obra concluída','#30503a',$2::timestamptz)", [instancia, agora]);
      await app.query("select app.whatsapp_registrar_status_contato($1,'DELE1',false,'5547900000011@s.whatsapp.net','Ana','texto','Oi',null,$2::timestamptz)", [instancia, agora]);
      const apagar = (pessoa: string) => withPerson(app, pessoa, (db) => db.delete(whatsappStatuses).where(eq(whatsappStatuses.numberId, numero)).returning({ wa: whatsappStatuses.waId }));
      expect(await apagar(adminId)).toHaveLength(0);
      expect(await apagar(commonId)).toEqual([{ wa: "MEU1" }]);
      expect((await owner.query<{ wa_id: string }>("select wa_id from whatsapp_statuses where number_id = $1", [numero])).rows).toEqual([{ wa_id: "DELE1" }]);
    });
  });

  describe("excluir e-mail (0104)", () => {
    it("só o dono apaga o cabeçalho do e-mail dele; o resumo do Tudo acompanha", async () => {
      const eu = (await owner.query<{ email: string }>("select email from people where id = $1", [commonId])).rows[0]!.email;
      const caixa = (await owner.query<{ id: string }>("insert into mail_mailboxes(email, active) values($1, false) returning id", [`caixa-${randomUUID().slice(0, 8)}@rls.invalid`])).rows[0]!.id;
      const remetente = `rem-${randomUUID().slice(0, 8)}@cli.invalid`;
      await owner.query(
        `insert into mail_items(mailbox_id, owner_person_id, graph_id, folder, from_name, from_address, to_recipients, addresses, subject, received_at, is_read)
         values($1, $2, $3, 'inbox', 'Cliente', $4, $5::jsonb, $6, 'Pedido', now(), false)`,
        [caixa, commonId, `del-${randomUUID()}`, remetente, JSON.stringify([{ nome: "Eu", endereco: eu }]), [remetente, eu]],
      );
      const resumo = () => owner.query("select 1 from mail_correspondents where owner_person_id = $1 and address = $2", [commonId, remetente]).then((r) => r.rowCount);
      expect(await resumo()).toBe(1);
      // Outra pessoa não apaga (nem vê).
      const porOutro = await withPerson(app, adminId, (db) => db.execute(sql`delete from mail_items where from_address = ${remetente} returning id`));
      expect(porOutro.rows).toHaveLength(0);
      // O dono apaga; o correspondente sai do resumo.
      const meu = await withPerson(app, commonId, (db) => db.execute(sql`delete from mail_items where from_address = ${remetente} returning id`));
      expect(meu.rows).toHaveLength(1);
      expect(await resumo()).toBe(0);
      await owner.query("delete from mail_mailboxes where id = $1", [caixa]);
    });
  });

  describe("figurinhas do WhatsApp (0095)", () => {
    it("cada pessoa vê, guarda e apaga só as dela", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
      const sha = (b: Buffer) => createHash("sha256").update(b).digest();
      const [minha] = await withPerson(app, commonId, (db) =>
        db.insert(whatsappFigurinhas).values({ personId: commonId, imagem: png, mimetype: "image/png", sha256: sha(png), salvaEm: new Date() }).returning({ id: whatsappFigurinhas.id }),
      );
      // Em nome de outra pessoa, não grava.
      await expectDbError(
        withPerson(app, commonId, (db) => db.insert(whatsappFigurinhas).values({ personId: adminId, imagem: png, mimetype: "image/png", sha256: sha(Buffer.from("x")), salvaEm: new Date() })),
        /row-level security/,
      );
      expect(await withPerson(app, adminId, (db) => db.select({ id: whatsappFigurinhas.id }).from(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)))).toHaveLength(0);
      const apagadasPorOutro = await withPerson(app, adminId, (db) => db.delete(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)).returning({ id: whatsappFigurinhas.id }));
      expect(apagadasPorOutro).toHaveLength(0);
      expect(await withPerson(app, commonId, (db) => db.select({ id: whatsappFigurinhas.id }).from(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)))).toHaveLength(1);
      await withPerson(app, commonId, (db) => db.delete(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)));
    });

    it("0119: Recentes ficam só as 8 últimas usadas (a que sai e não está guardada some); a guardada fica", async () => {
      const pessoa = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Figurinhas') RETURNING id", [`figurinhas-${randomUUID().slice(0, 8)}@omni.invalid`])).rows[0]!.id;
      const img = (i: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, i]);
      const sha = (b: Buffer) => createHash("sha256").update(b).digest();
      const base = Date.now() - 60_000;
      // Uma guardada usada há muito (vai sair das 8) e dez só recentes, uma por segundo.
      const [guardada] = await withPerson(app, pessoa, (db) =>
        db.insert(whatsappFigurinhas).values({ personId: pessoa, imagem: img(0), mimetype: "image/png", sha256: sha(img(0)), salvaEm: new Date(base), usadaEm: new Date(base) }).returning({ id: whatsappFigurinhas.id }),
      );
      for (let i = 1; i <= 10; i++) {
        await withPerson(app, pessoa, (db) => db.insert(whatsappFigurinhas).values({ personId: pessoa, imagem: img(i), mimetype: "image/png", sha256: sha(img(i)), usadaEm: new Date(base + i * 1000) }));
      }
      const linhas = async () =>
        (await owner.query<{ i: number; salva: boolean }>("SELECT get_byte(imagem, 4) AS i, salva_em IS NOT NULL AS salva FROM whatsapp_figurinhas WHERE person_id = $1 ORDER BY 1", [pessoa])).rows;
      expect(await linhas()).toEqual([{ i: 0, salva: true }, ...[3, 4, 5, 6, 7, 8, 9, 10].map((i) => ({ i, salva: false }))]);
      // Sem estar guardada nem nas Recentes, não existe.
      await expectDbError(
        withPerson(app, pessoa, (db) => db.insert(whatsappFigurinhas).values({ personId: pessoa, imagem: img(20), mimetype: "image/png", sha256: sha(img(20)) })),
        /whatsapp_figurinhas_guardada_ou_recente/,
      );
      // Mandar de novo a guardada a põe no começo; sai a recente mais antiga (3).
      await withPerson(app, pessoa, (db) => db.update(whatsappFigurinhas).set({ usadaEm: new Date() }).where(eq(whatsappFigurinhas.id, guardada!.id)));
      expect((await linhas()).map((l) => l.i)).toEqual([0, 4, 5, 6, 7, 8, 9, 10]);
      // Guardada e fora das 8 últimas: continua (está nas minhas).
      await withPerson(app, pessoa, (db) => db.update(whatsappFigurinhas).set({ usadaEm: new Date(base - 5000) }).where(eq(whatsappFigurinhas.id, guardada!.id)));
      await withPerson(app, pessoa, (db) => db.insert(whatsappFigurinhas).values({ personId: pessoa, imagem: img(11), mimetype: "image/png", sha256: sha(img(11)), usadaEm: new Date() }));
      expect((await linhas()).map((l) => l.i)).toEqual([0, 4, 5, 6, 7, 8, 9, 10, 11]);
      // Tirada das minhas fora das 8 últimas: some (o gatilho).
      await withPerson(app, pessoa, (db) => db.update(whatsappFigurinhas).set({ salvaEm: null }).where(eq(whatsappFigurinhas.id, guardada!.id)));
      expect((await linhas()).map((l) => l.i)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
      await owner.query("DELETE FROM whatsapp_figurinhas WHERE person_id = $1", [pessoa]);
      await owner.query("UPDATE people SET active = false WHERE id = $1", [pessoa]);
    });

    it("0125: figurinha com som: o som, o tipo e a duração juntos, nos limites do WhatsApp; só a pessoa", async () => {
      const webp = Buffer.from("RIFF\0\0\0\0WEBPVP8 som");
      const ogg = Buffer.from("OggS som");
      const sha = (b: Buffer) => createHash("sha256").update(b).digest();
      const [comSom] = await withPerson(app, commonId, (db) =>
        db
          .insert(whatsappFigurinhas)
          .values({ personId: commonId, imagem: webp, mimetype: "image/webp", sha256: sha(Buffer.concat([webp, ogg])), salvaEm: new Date(), som: ogg, somMimetype: "audio/ogg; codecs=opus", somSegundos: 4 })
          .returning({ id: whatsappFigurinhas.id }),
      );
      const errada = (som: Partial<{ som: Buffer; somMimetype: string; somSegundos: number }>, n: number) =>
        withPerson(app, commonId, (db) => db.insert(whatsappFigurinhas).values({ personId: commonId, imagem: webp, mimetype: "image/webp", sha256: sha(Buffer.from([n])), salvaEm: new Date(), ...som }));
      // Sem o tipo ou a duração, tipo que o WhatsApp não toca, mais de 30 s ou mais de 1 MB: recusado.
      await expectDbError(errada({ som: ogg }, 1), /whatsapp_figurinhas_som/);
      await expectDbError(errada({ som: ogg, somMimetype: "audio/mpeg", somSegundos: 4 }, 2), /whatsapp_figurinhas_som/);
      await expectDbError(errada({ som: ogg, somMimetype: "audio/mp4", somSegundos: 31 }, 3), /whatsapp_figurinhas_som/);
      await expectDbError(errada({ som: Buffer.alloc(1_000_001, 1), somMimetype: "audio/mp4", somSegundos: 3 }, 4), /whatsapp_figurinhas_som/);
      expect(await withPerson(app, adminId, (db) => db.select({ som: whatsappFigurinhas.som }).from(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, comSom!.id)))).toHaveLength(0);
      const [lida] = await withPerson(app, commonId, (db) => db.select({ som: whatsappFigurinhas.som, s: whatsappFigurinhas.somSegundos }).from(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, comSom!.id)));
      expect([lida!.som?.toString(), lida!.s]).toEqual(["OggS som", 4]);
      // "Baixar meus dados": o tamanho, o tipo e a duração do som, sem o som.
      const dados = await withPerson(app, commonId, async (db) => (await db.execute<{ d: { figurinhas: Array<Record<string, unknown>> } }>(sql`SELECT app.meus_dados() AS d`)).rows[0]!.d);
      expect(dados.figurinhas.find((x) => x.id === comSom!.id)).toMatchObject({ som_bytes: 8, som_tipo: "audio/ogg; codecs=opus", som_segundos: 4 });
      await withPerson(app, commonId, (db) => db.delete(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, comSom!.id)));
    });

    it("0119: pastas e estado só da própria pessoa; a figurinha e a capa só em pasta dela", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);
      const sha = (b: Buffer) => createHash("sha256").update(b).digest();
      const [minha] = await withPerson(app, commonId, (db) =>
        db.insert(whatsappFigurinhas).values({ personId: commonId, imagem: png, mimetype: "image/png", sha256: sha(png), salvaEm: new Date() }).returning({ id: whatsappFigurinhas.id }),
      );
      const [pasta] = await withPerson(app, commonId, (db) => db.insert(whatsappFigurinhaPastas).values({ personId: commonId, nome: "Bom dia" }).returning({ id: whatsappFigurinhaPastas.id }));
      const [deOutro] = await withPerson(app, adminId, (db) => db.insert(whatsappFigurinhaPastas).values({ personId: adminId, nome: "Do admin" }).returning({ id: whatsappFigurinhaPastas.id }));
      // Em nome de outra pessoa, não cria; outra pessoa não vê, não renomeia nem apaga.
      await expectDbError(withPerson(app, commonId, (db) => db.insert(whatsappFigurinhaPastas).values({ personId: adminId, nome: "Invasão" })), /row-level security/);
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappFigurinhaPastas).where(eq(whatsappFigurinhaPastas.id, pasta!.id)))).toHaveLength(0);
      expect(await withPerson(app, adminId, (db) => db.update(whatsappFigurinhaPastas).set({ nome: "Trocado" }).where(eq(whatsappFigurinhaPastas.id, pasta!.id)).returning())).toHaveLength(0);
      expect(await withPerson(app, adminId, (db) => db.delete(whatsappFigurinhaPastas).where(eq(whatsappFigurinhaPastas.id, pasta!.id)).returning())).toHaveLength(0);
      // Nome repetido (sem diferença de maiúsculas) e nome vazio são recusados.
      await expectDbError(withPerson(app, commonId, (db) => db.insert(whatsappFigurinhaPastas).values({ personId: commonId, nome: "BOM DIA" })), /whatsapp_figurinha_pastas_nome/);
      await expectDbError(withPerson(app, commonId, (db) => db.insert(whatsappFigurinhaPastas).values({ personId: commonId, nome: " " })), /whatsapp_figurinha_pastas_nome_check/);
      // Minha figurinha não entra na pasta de outra pessoa; a capa de outra pessoa não vale.
      await expectDbError(
        withPerson(app, commonId, (db) => db.update(whatsappFigurinhas).set({ pastaId: deOutro!.id }).where(eq(whatsappFigurinhas.id, minha!.id))),
        /whatsapp_figurinhas_pasta_fkey/,
      );
      await expectDbError(
        withPerson(app, adminId, (db) => db.update(whatsappFigurinhaPastas).set({ capaId: minha!.id }).where(eq(whatsappFigurinhaPastas.id, deOutro!.id))),
        /foreign key/,
      );
      await withPerson(app, commonId, (db) => db.update(whatsappFigurinhas).set({ pastaId: pasta!.id }).where(eq(whatsappFigurinhas.id, minha!.id)));
      await withPerson(app, commonId, (db) => db.update(whatsappFigurinhaPastas).set({ capaId: minha!.id }).where(eq(whatsappFigurinhaPastas.id, pasta!.id)));
      // Apagar a pasta deixa a figurinha sem pasta; apagar a figurinha tira a capa.
      await withPerson(app, commonId, (db) => db.delete(whatsappFigurinhaPastas).where(eq(whatsappFigurinhaPastas.id, pasta!.id)));
      const [depois] = await withPerson(app, commonId, (db) => db.select({ pastaId: whatsappFigurinhas.pastaId }).from(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)));
      expect(depois).toEqual({ pastaId: null });
      // Estado (favoritas do celular que não voltam): só a própria pessoa.
      await withPerson(app, commonId, (db) => db.insert(whatsappFigurinhasEstado).values({ personId: commonId, celularIgnoradas: ["abcd1234"] }).onConflictDoNothing());
      await expectDbError(withPerson(app, commonId, (db) => db.insert(whatsappFigurinhasEstado).values({ personId: adminId })), /row-level security/);
      expect(await withPerson(app, adminId, (db) => db.select().from(whatsappFigurinhasEstado).where(eq(whatsappFigurinhasEstado.personId, commonId)))).toHaveLength(0);
      await withPerson(app, commonId, (db) => db.delete(whatsappFigurinhas).where(eq(whatsappFigurinhas.id, minha!.id)));
      await owner.query("DELETE FROM whatsapp_figurinha_pastas WHERE id = $1", [deOutro!.id]);
      await owner.query("DELETE FROM whatsapp_figurinhas_estado WHERE person_id = $1", [commonId]);
    });
  });

  describe("assinatura de e-mail em HTML com imagens (0117)", () => {
    it("só a própria pessoa vê, grava e apaga; ao desativar a pessoa, o HTML e as imagens saem", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
      const pessoa = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Assinatura') RETURNING id", [`assinatura-${randomUUID().slice(0, 8)}@omni.invalid`])).rows[0]!.id;
      await withPerson(app, pessoa, (db) => db.insert(emailSignatures).values({ personId: pessoa, signature: "Fulano", signatureHtml: '<p>Fulano <img src="cid:assinatura-1.png"></p>' }));
      await withPerson(app, pessoa, (db) => db.insert(emailSignatureImages).values({ personId: pessoa, contentId: "assinatura-1.png", contentType: "image/png", data: png }));
      // Outra pessoa não vê, não grava em nome dela e não apaga.
      expect(await withPerson(app, adminId, (db) => db.select().from(emailSignatureImages).where(eq(emailSignatureImages.personId, pessoa)))).toHaveLength(0);
      expect(await withPerson(app, adminId, (db) => db.select().from(emailSignatures).where(eq(emailSignatures.personId, pessoa)))).toHaveLength(0);
      await expectDbError(
        withPerson(app, adminId, (db) => db.insert(emailSignatureImages).values({ personId: pessoa, contentId: "assinatura-2.png", contentType: "image/png", data: png })),
        /row-level security/,
      );
      expect(await withPerson(app, adminId, (db) => db.delete(emailSignatureImages).where(eq(emailSignatureImages.personId, pessoa)).returning())).toHaveLength(0);
      // Nome do anexo embutido só no formato do Omni; tipo só de imagem.
      await expectDbError(
        withPerson(app, pessoa, (db) => db.insert(emailSignatureImages).values({ personId: pessoa, contentId: "../x.png", contentType: "image/png", data: png })),
        /email_signature_images_content_id_check/,
      );
      expect(await withPerson(app, pessoa, (db) => db.select().from(emailSignatureImages))).toHaveLength(1);
      // Desativada: o HTML e as imagens saem; o texto fica com a conta.
      await owner.query("UPDATE people SET active = false WHERE id = $1", [pessoa]);
      expect((await owner.query("SELECT 1 FROM email_signature_images WHERE person_id = $1", [pessoa])).rowCount).toBe(0);
      const [linha] = (await owner.query<{ signature: string; signature_html: string | null }>("SELECT signature, signature_html FROM email_signatures WHERE person_id = $1", [pessoa])).rows;
      expect(linha).toEqual({ signature: "Fulano", signature_html: null });
      await owner.query("DELETE FROM email_signatures WHERE person_id = $1", [pessoa]);
    });
  });

  describe("avisos de novidade vistos (0115)", () => {
    it("cada pessoa grava e lê só as dela; não apaga nem troca", async () => {
      const novidade = `teste-${randomUUID().slice(0, 8)}`;
      const minhas = (pessoa: string) =>
        withPerson(app, pessoa, (db) => db.select({ n: novidadesVistas.novidade }).from(novidadesVistas).where(eq(novidadesVistas.novidade, novidade)));
      await withPerson(app, commonId, (db) => db.insert(novidadesVistas).values({ personId: commonId, novidade }).onConflictDoNothing());
      // Ver de novo não duplica nem dá erro.
      await withPerson(app, commonId, (db) => db.insert(novidadesVistas).values({ personId: commonId, novidade }).onConflictDoNothing());
      expect(await minhas(commonId)).toHaveLength(1);
      expect(await minhas(adminId)).toHaveLength(0);
      await expectDbError(withPerson(app, adminId, (db) => db.insert(novidadesVistas).values({ personId: commonId, novidade: `${novidade}-x` })), /row-level security/);
      await expectDbError(withPerson(app, commonId, (db) => db.delete(novidadesVistas).where(eq(novidadesVistas.novidade, novidade))), /permission denied/);
      await expectDbError(withPerson(app, commonId, (db) => db.insert(novidadesVistas).values({ personId: commonId, novidade: "Não Vale!" })), /novidades_vistas_novidade_check/);
      await owner.query("DELETE FROM novidades_vistas WHERE novidade = $1", [novidade]);
    });
  });

  describe("imagem própria no fundo das conversas (0113)", () => {
    it("só a pessoa vê a imagem; o fundo só usa imagem dela; a imagem que nenhum fundo usa sai sozinha", async () => {
      const jpg = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
      const [img] = await withPerson(app, commonId, (db) =>
        db.insert(whatsappFundoImagens).values({ personId: commonId, imagem: jpg, mimetype: "image/jpeg" }).returning({ id: whatsappFundoImagens.id }),
      );
      const existe = async () => (await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM whatsapp_fundo_imagens WHERE id = $1", [img!.id])).rows[0]!.n;
      expect(await withPerson(app, adminId, (db) => db.select({ id: whatsappFundoImagens.id }).from(whatsappFundoImagens).where(eq(whatsappFundoImagens.id, img!.id)))).toHaveLength(0);
      await expectDbError(
        withPerson(app, adminId, (db) => db.insert(whatsappFundoImagens).values({ personId: commonId, imagem: jpg, mimetype: "image/jpeg" })),
        /row-level security/,
      );

      const geral = and(eq(whatsappFundos.personId, commonId), isNull(whatsappFundos.chatId));
      await withPerson(app, commonId, (db) => db.insert(whatsappFundos).values({ personId: commonId, chatId: null, fundo: `imagem|${img!.id}`, imagemId: img!.id }));
      // A imagem de outra pessoa não serve (a chave estrangeira leva a pessoa junto).
      await expectDbError(
        withPerson(app, adminId, (db) => db.insert(whatsappFundos).values({ personId: adminId, chatId: null, fundo: `imagem|${img!.id}`, imagemId: img!.id })),
        /foreign key/,
      );
      // O texto do fundo e a imagem precisam bater.
      await expectDbError(withPerson(app, commonId, (db) => db.update(whatsappFundos).set({ fundo: "padrao|pontos" }).where(geral)), /whatsapp_fundos_fundo_check/);
      await expectDbError(withPerson(app, commonId, (db) => db.update(whatsappFundos).set({ fundo: "padrao|xadrez", imagemId: null }).where(geral)), /whatsapp_fundos_fundo_check/);

      // Trocar por um desenho novo: a imagem deixa de ser usada e sai.
      expect(await existe()).toBe(1);
      await withPerson(app, commonId, (db) => db.update(whatsappFundos).set({ fundo: "padrao|tubulacao", imagemId: null }).where(geral));
      expect(await existe()).toBe(0);
      await withPerson(app, commonId, (db) => db.delete(whatsappFundos).where(eq(whatsappFundos.personId, commonId)));
    });

    it("imagem usada por dois fundos só sai quando o último deixa de usar; apagar a imagem leva o fundo junto", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]);
      const instancia = `omni-fundo${randomUUID().slice(0, 8)}`;
      const numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Fundo', 'outro', $2, '5547900000099', 'conectado') RETURNING id", [instancia, commonId])).rows[0]!.id;
      const chat = (await owner.query<{ id: string }>("INSERT INTO whatsapp_chats (number_id, jid, is_group, phone) VALUES ($1, '5547900000098@s.whatsapp.net', false, '5547900000098') RETURNING id", [numero])).rows[0]!.id;
      await owner.query("DELETE FROM whatsapp_fundos WHERE person_id = $1", [commonId]);
      const img = (await owner.query<{ id: string }>("INSERT INTO whatsapp_fundo_imagens (person_id, imagem, mimetype) VALUES ($1, $2, 'image/png') RETURNING id", [commonId, png])).rows[0]!.id;
      await owner.query("INSERT INTO whatsapp_fundos (person_id, chat_id, fundo, imagem_id) VALUES ($1, NULL, $2, $3), ($1, $4, $2, $3)", [commonId, `imagem|${img}`, img, chat]);
      await owner.query("DELETE FROM whatsapp_fundos WHERE person_id = $1 AND chat_id IS NOT NULL", [commonId]);
      expect((await owner.query("SELECT 1 FROM whatsapp_fundo_imagens WHERE id = $1", [img])).rowCount).toBe(1);
      await owner.query("DELETE FROM whatsapp_fundo_imagens WHERE id = $1", [img]);
      expect((await owner.query("SELECT 1 FROM whatsapp_fundos WHERE person_id = $1", [commonId])).rowCount).toBe(0);
      await owner.query("DELETE FROM whatsapp_chats WHERE id = $1", [chat]);
      await owner.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    });
  });
});

