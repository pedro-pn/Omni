import { randomUUID } from "node:crypto";

import { createPool, migrate } from "@omni/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { conversasDoHistorico, type MensagemDoHistorico } from "./historico-whatsapp.ts";

/** Conversas criadas pelo histórico no aparelho (0060): data e prévia certas, e sem deadlock. */
const urls = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? "postgres://omni_owner:omni_owner_dev@localhost:5433/omni_test",
  app: process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test",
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

describe.skipIf(!available)("conversas do histórico do WhatsApp", () => {
  let owner: pg.Pool;
  let app: pg.Pool;
  const tag = randomUUID().replaceAll("-", "").slice(0, 10);
  const instancia = `omni-${tag}`;
  let dono = "";
  let numero = "";

  const mensagem = (telefone: string, id: string, em: string, extra: Partial<MensagemDoHistorico> = {}): MensagemDoHistorico => ({
    tipo: "mensagem",
    instancia,
    chatJid: `${telefone}@s.whatsapp.net`,
    lid: null,
    grupo: false,
    telefone,
    id,
    deMim: false,
    autorJid: null,
    autorNome: "Cliente",
    conteudo: "texto",
    texto: id,
    arquivo: null,
    em: new Date(em),
    ...extra,
  });

  beforeAll(async () => {
    await migrate(urls.owner);
    owner = createPool(urls.owner, 2);
    app = createPool(urls.app, 4);
    dono = (await owner.query<{ id: string }>("INSERT INTO people (email, display_name) VALUES ($1, 'Dono') RETURNING id", [`dono-${tag}@omni.invalid`])).rows[0]!.id;
    await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, 'operacao')", [dono]);
    numero = (
      await owner.query<{ id: string }>("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Linha', 'outro', $2, 'conectado') RETURNING id", [instancia, dono])
    ).rows[0]!.id;
  });
  afterAll(async () => {
    await owner?.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
    await Promise.all([owner?.end(), app?.end()]);
  });

  it("uma conversa por endereço, com a data e a prévia da última que se vê", async () => {
    const ids = await conversasDoHistorico(app, dono, numero, [
      mensagem("5547900000001", "antiga", "2026-01-01T10:00:00Z"),
      mensagem("5547900000001", "nova", "2026-01-02T10:00:00Z"),
      mensagem("5547900000001", "invisivel", "2026-01-03T10:00:00Z", { conteudo: "outro", texto: null }),
      mensagem("5547900000002", "pdf", "2026-01-01T10:00:00Z", { conteudo: "documento", texto: null, arquivo: "Medição.pdf" }),
    ]);
    expect([...ids.keys()]).toEqual(["5547900000001@s.whatsapp.net", "5547900000002@s.whatsapp.net"]);
    const { rows } = await owner.query("SELECT id, last_message_at, last_preview FROM whatsapp_chats WHERE number_id = $1 ORDER BY jid", [numero]);
    expect(rows).toEqual([
      { id: ids.get("5547900000001@s.whatsapp.net"), last_message_at: new Date("2026-01-02T10:00:00Z"), last_preview: "nova" },
      { id: ids.get("5547900000002@s.whatsapp.net"), last_message_at: new Date("2026-01-01T10:00:00Z"), last_preview: "[arquivo] Medição.pdf" },
    ]);
  });

  it("dois aparelhos baixando as mesmas conversas em ordens diferentes: ninguém cai em deadlock", async () => {
    const pagina = Array.from({ length: 20 }, (_, i) => mensagem(`55479100000${String(i).padStart(2, "0")}`, `m${i}`, "2026-01-01T10:00:00Z"));
    const invertida = [...pagina].reverse();
    await conversasDoHistorico(app, dono, numero, pagina);
    for (let i = 0; i < 2; i += 1) {
      const [a, b] = await Promise.all([conversasDoHistorico(app, dono, numero, pagina), conversasDoHistorico(app, dono, numero, invertida)]);
      expect(a.size).toBe(20);
      expect(new Map([...b].sort())).toEqual(new Map([...a].sort()));
    }
  });
});
