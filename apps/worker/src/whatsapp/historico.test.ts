import { createPool, createWorkerDb, migrate } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { completarContextoAntigo, recuperarRecentes, type FonteHistorico } from "./historico.ts";

/** Histórico escolhido e recuperação do WhatsApp (instância "omni-hst001" é deste arquivo). */

const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  worker: process.env.TEST_DATABASE_URL_WORKER ?? "postgres://omni_worker:omni_worker_dev@localhost:5433/omni_test",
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

const GRUPO = "120363000000000777@g.us";
const OUTRO_GRUPO = "120363000000000888@g.us";
const PESSOA = "5547933330000@s.whatsapp.net";
const s = (d: string) => Math.floor(new Date(d).getTime() / 1000);
const reg = (jid: string, id: string, quando: string, texto: string, extra: Record<string, unknown> = {}) => ({
  key: { remoteJid: jid, fromMe: false, id, ...(jid.endsWith("@g.us") ? { participant: "5547911110000@s.whatsapp.net" } : {}) },
  pushName: "Líder",
  message: { conversation: texto },
  messageTimestamp: s(quando),
  ...extra,
});
// O que a Evolution guardou do pareamento: dois grupos e uma conversa pessoal.
const GUARDADO = [
  reg(GRUPO, "G1", "2026-09-01T12:00:00Z", "Mobilização confirmada"),
  reg(GRUPO, "G2", "2026-09-02T12:00:00Z", "Chegamos"),
  reg(OUTRO_GRUPO, "O1", "2026-09-03T12:00:00Z", "Churrasco sábado"),
  reg(PESSOA, "P1", "2026-09-04T12:00:00Z", "conversa pessoal"),
];

function fonte(registros = GUARDADO, erro?: WhatsAppError): FonteHistorico & { pedidos: string[] } {
  const pedidos: string[] = [];
  return {
    pedidos,
    async mensagens(instancia, filtro, pagina) {
      // Números de outros arquivos de teste não têm nada guardado.
      if (instancia !== "omni-hst001") return { registros: [], paginas: 0, total: 0 };
      pedidos.push(`${filtro.jid ?? "todas"}:${pagina}`);
      if (erro) throw erro;
      const lista = registros.filter((r) => (!filtro.jid || r.key.remoteJid === filtro.jid) && (!filtro.desde || r.messageTimestamp >= s(filtro.desde.toISOString())));
      // Duas páginas de 1 para conferir a paginação.
      return { registros: lista.slice(pagina - 1, pagina), paginas: lista.length, total: lista.length };
    },
    async infoGrupo(_i, jid) {
      return jid === GRUPO ? { nome: "Missão 7901 - Cliente H", participantes: 9 } : null;
    },
  };
}

describe.skipIf(!available)("histórico do WhatsApp", () => {
  let owner: pg.Pool;
  let worker: pg.Pool;
  let numero: string;
  const db = () => createWorkerDb(worker);

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    worker = createPool(urls.worker, 2);
  });
  beforeEach(async () => {
    await owner.query("DELETE FROM whatsapp_numbers WHERE instance_name = 'omni-hst001'");
    numero = (await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, status) VALUES ('omni-hst001', 'Hist', 'operacao', 'conectado') RETURNING id")).rows[0]!.id;
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE instance_name = 'omni-hst001'");
    await Promise.all([owner?.end(), worker?.end()]);
  });

  const conversas = async () =>
    (await owner.query("SELECT c.jid, c.name, count(m.id)::int AS n FROM whatsapp_chats c LEFT JOIN whatsapp_messages m ON m.chat_id = c.id WHERE c.number_id = $1 GROUP BY c.jid, c.name ORDER BY c.jid", [numero])).rows;

  it("recuperação: grava só as últimas horas, inclusive conversas novas, sem duplicar", async () => {
    const agora = new Date("2026-09-04T13:00:00Z");
    const f = fonte();
    expect(await recuperarRecentes(db(), f, { horas: 2, now: () => agora })).toMatchObject({ novas: 1 });
    expect(await conversas()).toEqual([{ jid: PESSOA, name: "Líder", n: 1 }]);
    expect((await recuperarRecentes(db(), f, { horas: 2, now: () => agora })).novas).toBe(0);
  });

  it("citação e marcações como a Evolution manda (contextInfo por fora): gravadas na recuperação e completadas nas antigas, uma vez por número", async () => {
    const agora = new Date("2026-09-04T13:00:00Z");
    // A resposta em texto a uma foto e a marcação: a Evolution deixa o contextInfo por fora da mensagem.
    const resposta = reg(GRUPO, "R1", "2026-09-04T12:30:00Z", "Ficou boa", {
      contextInfo: { stanzaId: "FOTO1", participant: "5547911110000@s.whatsapp.net", quotedMessage: { imageMessage: { mimetype: "image/jpeg" } } },
    });
    const marcacao = reg(GRUPO, "R2", "2026-09-04T12:40:00Z", "@111222333444555 confere?", { contextInfo: { mentionedJid: ["111222333444555@lid"] } });
    const f = fonte([...GUARDADO, resposta, marcacao]);
    await recuperarRecentes(db(), f, { horas: 2, now: () => agora });
    const linha = async (wa: string) =>
      (await owner.query("SELECT m.quoted_wa_id, m.quoted_body, m.mentions FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id WHERE c.number_id = $1 AND m.wa_id = $2", [numero, wa])).rows[0];
    expect(await linha("R1")).toEqual({ quoted_wa_id: "FOTO1", quoted_body: "Foto", mentions: [] });
    expect(await linha("R2")).toMatchObject({ quoted_wa_id: null, mentions: ["111222333444555@lid"] });

    // Antigas, gravadas sem o contexto (antes da correção): o job completa uma vez e marca o número.
    await owner.query("UPDATE whatsapp_messages m SET quoted_wa_id = NULL, quoted_body = NULL, quoted_author = NULL, mentions = '{}' FROM whatsapp_chats c WHERE c.id = m.chat_id AND c.number_id = $1", [numero]);
    // (O banco de teste tem números de outros arquivos: a fonte falsa não devolve nada para eles.)
    const r = await completarContextoAntigo(db(), f, { dias: 30, now: () => agora });
    expect(r).toMatchObject({ completadas: 2, erros: 0 });
    expect(await linha("R1")).toMatchObject({ quoted_wa_id: "FOTO1", quoted_body: "Foto" });
    expect(await linha("R2")).toMatchObject({ mentions: ["111222333444555@lid"] });
    // Marcado: a próxima rodada não relê este número.
    expect((await owner.query("SELECT contexto_completado_em FROM whatsapp_numbers WHERE id = $1", [numero])).rows[0].contexto_completado_em).not.toBeNull();
    const pedidosAntes = f.pedidos.length;
    expect(await completarContextoAntigo(db(), f, { dias: 30, now: () => agora })).toMatchObject({ completadas: 0 });
    expect(f.pedidos.length).toBe(pedidosAntes);
  });

  it("mensagem de empresa e resposta da Meta AI gravadas como \"outro\" (antes do leitor novo): viram texto com as opções; o resto não muda", async () => {
    const agora = new Date("2026-09-04T13:00:00Z");
    const menu = { ...reg(PESSOA, "MENU1", "2026-09-04T12:10:00Z", ""), message: { listMessage: { description: "Escolha uma opção:", buttonText: "Ver menu", listType: 1, sections: [{ title: "Serviços", rows: [{ title: "Agendar exame", rowId: "op_exame" }] }] } } };
    const resposta = { ...reg(PESSOA, "RESP1", "2026-09-04T12:11:00Z", ""), key: { remoteJid: PESSOA, fromMe: true, id: "RESP1" }, message: { listResponseMessage: { title: "Agendar exame", singleSelectReply: { selectedRowId: "op_exame" } } } };
    const desconhecida = { ...reg(PESSOA, "X1", "2026-09-04T12:12:00Z", ""), message: { orderMessage: { itemCount: 1 } } };
    // Como estavam: gravadas pelo webhook de antes como "outro", sem texto.
    const [chat] = (await owner.query<{ id: string }>("INSERT INTO whatsapp_chats (number_id, jid, is_group) VALUES ($1, $2, false) RETURNING id", [numero, PESSOA])).rows;
    for (const [wa, deMim] of [["MENU1", false], ["RESP1", true], ["X1", false], ["IA1", false]] as const) {
      await owner.query("INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, sent_at) VALUES ($1, $2, $3, 'outro', $4)", [chat!.id, wa, deMim, agora]);
    }
    const metaAi = { ...reg(PESSOA, "IA1", "2026-09-04T12:13:00Z", ""), message: { botForwardedMessage: { message: { richResponseMessage: { submessages: [{ messageType: 2, messageText: "É a **Balsa Azul**" }] } } } } };
    const r = await completarContextoAntigo(db(), fonte([menu, resposta, desconhecida, metaAi] as unknown as typeof GUARDADO), { dias: 30, now: () => agora });
    expect(r).toMatchObject({ completadas: 3, erros: 0 });
    const linhas = (await owner.query("SELECT wa_id, kind, body, detail FROM whatsapp_messages WHERE chat_id = $1 ORDER BY wa_id", [chat!.id])).rows;
    expect(linhas).toEqual([
      { wa_id: "IA1", kind: "texto", body: "É a *Balsa Azul*", detail: { metaAi: {} } },
      { wa_id: "MENU1", kind: "texto", body: "Escolha uma opção:", detail: { empresa: { formato: "lista", lista: { botao: "Ver menu", secoes: [{ titulo: "Serviços", linhas: [{ texto: "Agendar exame", id: "op_exame" }] }] } } } },
      { wa_id: "RESP1", kind: "texto", body: "Agendar exame", detail: null },
      { wa_id: "X1", kind: "outro", body: null, detail: null },
    ]);
  });
});
