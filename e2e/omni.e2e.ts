import { existsSync, readFileSync } from "node:fs";

import pg from "pg";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Ponta a ponta do Omni (fumaça): login de desenvolvimento, termo de uso, abas do
 * trilho sem erro de JavaScript, tarefa criada e concluída, Administração fechada
 * para quem não administra e missão aberta no Resumo.
 *
 * Uso: `npm run dev` (AUTH_DEV_LOGIN=on) e, noutro terminal, `npm run e2e`. No CI (E18) roda contra o
 * build de produção com a CSP bloqueando (`e2e/servidor.sh`): violação de CSP conta como erro da tela.
 * Pessoas de teste: e2e.*@omni.invalid (perfis dados aqui pelo dono do banco).
 */

const BASE = process.env.E2E_URL ?? "http://localhost:3000";
const arquivoEnv = new URL("../.env", import.meta.url);
// O ambiente do processo vale sobre o .env (no CI não há .env).
const env: Record<string, string | undefined> = {
  ...Object.fromEntries(
    (existsSync(arquivoEnv) ? readFileSync(arquivoEnv, "utf8") : "")
      .split("\n")
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
  ),
  ...process.env,
};

let browser: Browser;
let owner: pg.Pool;

async function pessoa(email: string, perfis: string[]) {
  const { rows } = await owner.query<{ id: string }>(
    "INSERT INTO people (email, display_name) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET active = true RETURNING id",
    [email, email.split("@")[0]!.replace(/\./g, " ")],
  );
  await owner.query("DELETE FROM person_profiles WHERE person_id = $1", [rows[0]!.id]);
  for (const p of perfis) await owner.query("INSERT INTO person_profiles (person_id, profile) VALUES ($1, $2)", [rows[0]!.id, p]);
  return rows[0]!.id;
}

/** Entra pelo login de desenvolvimento, aceita o termo se pedir e devolve a página com os erros de JS anotados. */
async function entrar(email: string, volta = "/?ver=tarefas"): Promise<{ page: Page; erros: string[] }> {
  const ctx = await browser.newContext({ baseURL: BASE });
  const page = await ctx.newPage();
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  // Com CSP_MODO=aplicar, o navegador recusa e avisa no console ("…violates the following Content Security Policy…").
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) erros.push(`CSP: ${m.text().slice(0, 300)}`);
  });
  // Avisos de novidade (lib/novidades.ts): aparecem juntos, num diálogo só, uma vez por conta enquanto
  // estão no ar, e cobrem a tela; quando aparecer, fecha (o "Entendi" só vem na última) e segue.
  await page.addLocatorHandler(page.locator("dialog[aria-labelledby='novidade-titulo']"), async (d) => {
    await d.getByRole("button", { name: "Fechar", exact: true }).first().click();
  });
  await page.goto(`/entrar?volta=${encodeURIComponent(volta)}`);
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("textbox", { name: "Nome" }).fill(email.split("@")[0]!);
  await page.getByRole("button", { name: "Entrar sem Microsoft" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/entrar"));
  if (new URL(page.url()).pathname.startsWith("/termos")) {
    // O aceite só habilita depois de rolar o termo até o fim (de propósito).
    await page.mouse.wheel(0, 30_000);
    await page.waitForTimeout(400);
    const caixa = page.getByRole("checkbox");
    await caixa.uncheck().catch(() => undefined);
    await caixa.check();
    await page.getByRole("button", { name: "Aceitar e continuar" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/termos"));
  }
  await page.getByRole("navigation", { name: "Navegação principal" }).waitFor();
  return { page, erros };
}

beforeAll(async () => {
  owner = new pg.Pool({ connectionString: env.DATABASE_URL_OWNER, max: 2 });
  browser = await chromium.launch();
  const ok = await fetch(`${BASE}/entrar`).then((r) => r.ok).catch(() => false);
  if (!ok) throw new Error(`O Omni não respondeu em ${BASE}: rode "npm run dev" antes.`);
});
afterAll(async () => {
  await owner?.query("DELETE FROM tasks WHERE content LIKE 'e2e %'").catch(() => undefined);
  await Promise.all([browser?.close(), owner?.end()]);
});

describe("Omni de ponta a ponta", () => {
  it("primeiro acesso pede o termo; depois, a caixa (com cada filtro) e as abas do trilho abrem sem erro", async () => {
    const email = `e2e.gestao.${Date.now()}@omni.invalid`;
    await pessoa(email, ["gerente"]);
    const { page, erros } = await entrar(email);
    const trilho = page.getByRole("navigation", { name: "Navegação principal" });
    // Caixa única: um botão no trilho e os filtros (Tudo, WhatsApp, E-mail, Tarefas); as missões
    // ficam dentro do WhatsApp (subabas Conversas e Missões).
    await trilho.getByRole("button", { name: "Caixa" }).click();
    const filtros = page.getByRole("tablist", { name: "Filtrar a caixa" });
    expect(await filtros.getByRole("tab", { name: "Missões" }).count()).toBe(0);
    for (const filtro of ["Tudo", "WhatsApp", "E-mail", "Tarefas"]) {
      await filtros.getByRole("tab", { name: filtro }).click();
      await page.waitForTimeout(1200);
    }
    await filtros.getByRole("tab", { name: "WhatsApp" }).click();
    const doWhatsApp = page.getByRole("tablist", { name: "Conversas e missões" });
    for (const aba of ["Missões", "Conversas"]) {
      await doWhatsApp.getByRole("tab", { name: aba }).click();
      await page.waitForTimeout(1200);
    }
    for (const aba of ["Revisão semanal", "Chamadas"]) {
      await trilho.getByRole("button", { name: aba }).click();
      await page.waitForTimeout(1200);
    }
    // Status do WhatsApp no trilho (07/12/2026): a lista abre mesmo sem número conectado.
    await trilho.getByRole("button", { name: /^Status/ }).click();
    await page.getByRole("button", { name: "Adicionar status" }).waitFor();
    expect(erros).toEqual([]);
    // Abrir o WhatsApp sem número mostra o botão; o número (instância do WhatsApp) só nasce no clique.
    await trilho.getByRole("button", { name: "Caixa" }).click();
    await page.getByRole("tablist", { name: "Filtrar a caixa" }).getByRole("tab", { name: "WhatsApp" }).click();
    await page.getByRole("button", { name: "Conectar meu WhatsApp" }).waitFor();
    const numeros = await owner.query("SELECT count(*)::int AS n FROM whatsapp_numbers n JOIN people p ON p.id = n.owner_person_id WHERE p.email = $1", [email]);
    expect(numeros.rows[0].n).toBe(0);
    // As páginas do menu do perfil mantêm o trilho (07/12/2026); tocar nele volta à tela única.
    for (const [caminho, titulo] of [
      ["/conta/whatsapp", "Meu WhatsApp"],
      ["/conta/api", "API e automações"],
      ["/termos", "Termo de uso e privacidade do Omni"],
    ] as const) {
      await page.goto(caminho);
      await page.getByRole("heading", { name: titulo }).first().waitFor();
      await trilho.getByRole("button", { name: "Caixa" }).waitFor();
    }
    await trilho.getByRole("button", { name: "Caixa" }).click();
    await page.getByRole("tablist", { name: "Filtrar a caixa" }).waitFor();
    expect(erros).toEqual([]);
    await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
  });

  it("gatilho do WhatsApp: escolhe o grupo, guarda a chave cifrada e exclui", async () => {
    const email = "e2e.gatilhos@omni.invalid";
    const eu = await pessoa(email, ["operacao"]);
    const instancia = `omni-e2egatilho${Date.now()}`;
    const numero = (await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status) VALUES ($1, 'Meu', 'outro', $2, 'conectado') RETURNING id", [instancia, eu])).rows[0].id;
    await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name, last_message_at) VALUES ($1, '120363000000000088@g.us', true, 'Grupo do robô', now())", [numero]);
    const { page, erros } = await entrar(email);
    await page.goto("/conta/api");
    await page.getByRole("button", { name: "Novo gatilho" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Robô de teste");
    await page.getByLabel("URL do webhook").fill("https://api2.cursor.sh/automations/webhook/00000000-0000-4000-8000-000000000000");
    await page.getByLabel("Chave do webhook").fill("Authorization: Bearer chave-de-teste");
    await page.getByRole("button", { name: "Escolher conversas" }).click();
    await page.getByRole("dialog").getByText("Grupo do robô").click();
    await page.getByRole("dialog").getByRole("button", { name: "Adicionar" }).click();
    await page.getByRole("button", { name: "Salvar gatilho" }).click();
    await page.getByRole("button", { name: "Testar" }).waitFor();
    const g = (await owner.query("SELECT chave_cifrada AS c FROM whatsapp_gatilhos WHERE person_id = $1", [eu])).rows;
    expect(g).toHaveLength(1);
    expect(g[0].c.includes("chave-de-teste")).toBe(false);
    // Fora da produção, o teste não sai do Omni.
    await page.getByRole("button", { name: "Testar" }).click();
    await page.getByText("Este Omni está em ensaio").waitFor();
    await page.getByRole("button", { name: "OK" }).click();
    await page.getByRole("button", { name: "Excluir" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Excluir" }).click();
    await expect.poll(async () => (await owner.query("SELECT count(*)::int AS n FROM whatsapp_gatilhos WHERE person_id = $1", [eu])).rows[0].n).toBe(0);
    expect(erros).toEqual([]);
    await owner.query("DELETE FROM whatsapp_chats WHERE number_id = $1", [numero]);
    await owner.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
  });

  it("tarefa pela captura rápida: cria com data e prioridade e conclui", async () => {
    await pessoa("e2e.tarefas@omni.invalid", ["operacao"]);
    const { page, erros } = await entrar("e2e.tarefas@omni.invalid");
    await page.getByRole("button", { name: /Minhas tarefas/ }).click();
    const titulo = `e2e ${Date.now()}`;
    const captura = page.getByRole("textbox", { name: "Nova tarefa" });
    await captura.fill(`${titulo} amanhã p2`);
    await captura.press("Enter");
    const tarefa = page.getByRole("main").getByText(titulo, { exact: true });
    await tarefa.waitFor();
    const [linha] = (await owner.query("SELECT due_date::text AS d, priority FROM tasks WHERE content = $1", [titulo])).rows;
    expect(linha).toMatchObject({ priority: 2 });
    expect(new Date(`${linha.d}T12:00:00Z`).getTime()).toBeGreaterThan(Date.now() - 24 * 3_600_000);
    await page.getByRole("main").getByRole("button", { name: new RegExp(`Concluir.*${titulo}|Concluir`) }).first().click();
    await expect.poll(async () => (await owner.query("SELECT completed FROM tasks WHERE content = $1", [titulo])).rows[0]?.completed).toBe(true);
    expect(erros).toEqual([]);
  });

  it("Administração fechada para quem não administra; aberta para a diretoria", async () => {
    await pessoa("e2e.operacao@omni.invalid", ["operacao"]);
    const op = await entrar("e2e.operacao@omni.invalid");
    // Só o redirecionamento do servidor (abrir "/" cairia em Conversas e criaria o WhatsApp da pessoa).
    const r = await op.page.request.get("/admin?aba=pessoas", { maxRedirects: 0 });
    expect(r.status()).toBeGreaterThanOrEqual(300);
    expect(r.status()).toBeLessThan(400);
    expect(new URL(r.headers().location ?? "", BASE).pathname).toBe("/");
    // Baixar meus dados (E15): só os da própria pessoa.
    const dados = await op.page.request.get("/api/meus-dados");
    expect(dados.status()).toBe(200);
    expect(dados.headers()["content-disposition"]).toMatch(/attachment; filename="omni-meus-dados-/);
    expect((await dados.json()).pessoa.email).toBe("e2e.operacao@omni.invalid");
    await pessoa("e2e.diretoria@omni.invalid", ["diretoria"]);
    const dir = await entrar("e2e.diretoria@omni.invalid");
    await dir.page.goto("/admin?aba=seguranca");
    await dir.page.getByRole("link", { name: "Segurança" }).waitFor();
    // O trilho continua na Administração, com a engrenagem acesa (07/12/2026).
    const trilho = dir.page.getByRole("navigation", { name: "Navegação principal" });
    await trilho.getByRole("button", { name: "Caixa" }).waitFor();
    expect(await trilho.getByRole("link", { name: "Administração" }).getAttribute("aria-current")).toBe("page");
    // Desempenho (E19): só para quem administra.
    await pessoa("e2e.admin@omni.invalid", ["admin"]);
    const adm = await entrar("e2e.admin@omni.invalid");
    await adm.page.goto("/admin?aba=desempenho");
    await adm.page.getByRole("heading", { name: "Tempo por rota e ação" }).waitFor();
    await adm.page.getByRole("heading", { name: "Consultas mais lentas no banco" }).waitFor();
    // Marcar o perfil de quem está no fim da lista não rola a página para fora da tela (28/12/2026: ficava tudo verde).
    const alvo = "e2e.perfil@omni.invalid";
    const alvoId = await pessoa(alvo, []);
    await owner.query("UPDATE people SET display_name = 'zzz e2e perfil' WHERE id = $1", [alvoId]);
    await adm.page.setViewportSize({ width: 1280, height: 400 });
    await adm.page.goto("/admin?aba=pessoas");
    const cartao = adm.page.locator("li", { hasText: alvo });
    await cartao.locator("label", { hasText: "Operação" }).click();
    await expect.poll(() => cartao.getByRole("checkbox", { name: "Operação" }).isChecked()).toBe(true);
    expect(await adm.page.evaluate(() => document.querySelector("div.fixed.inset-0")!.scrollTop)).toBe(0);
    // Saúde (E20).
    await adm.page.goto("/admin?aba=saude");
    await adm.page.getByRole("heading", { name: /Tarefas automáticas/ }).waitFor();
    // Incidentes (E21): registra um e ele aparece na lista.
    await adm.page.goto("/admin?aba=incidentes");
    await adm.page.getByRole("button", { name: "Registrar incidente" }).click();
    await adm.page.getByLabel("Título").fill("Incidente de teste e2e");
    await adm.page.getByLabel("O que aconteceu").fill("Teste ponta a ponta do registro.");
    await adm.page.getByRole("button", { name: "Salvar" }).click();
    await adm.page.getByText("Incidente de teste e2e").waitFor();
    expect([...op.erros, ...dir.erros, ...adm.erros]).toEqual([]);
  });

  it("missão: Resumo com o acompanhamento do filtroAPP; Interno com o Gerencial dentro; sem a aba E-mails", async () => {
    // Sem missões sincronizadas (CI), cria uma fictícia; o Resumo abre do mesmo jeito.
    await owner.query(
      `INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at)
       SELECT '9901', 'e2e-9901', 'Cliente fictício', true, now() WHERE NOT EXISTS (SELECT 1 FROM missions WHERE is_active)`,
    );
    const [m] = (await owner.query("SELECT id FROM missions WHERE is_active ORDER BY code LIMIT 1")).rows;
    await pessoa("e2e.diretoria@omni.invalid", ["diretoria"]);
    const { page, erros } = await entrar("e2e.diretoria@omni.invalid");
    // Sem grupo do WhatsApp ligado, abre no Resumo; com grupo, no grupo (aqui, o Resumo pelo link).
    await page.goto(`/?missao=${m.id}&aba=resumo`);
    await page.getByRole("main").getByText("Acompanhamento · filtroAPP").waitFor();
    const abas = page.getByRole("navigation", { name: "Abas da missão" });
    await abas.getByRole("button", { name: /Interno/ }).waitFor();
    expect(await abas.getByRole("button", { name: /E-mails/ }).count()).toBe(0);
    expect(await abas.getByRole("button", { name: /Gerencial/ }).count()).toBe(0);
    await abas.getByRole("button", { name: /Interno/ }).click();
    await page.waitForTimeout(800);
    // Formatação (15/12/2026): a barra no texto selecionado, e a mensagem com negrito e código colorido.
    const caixa = page.getByRole("textbox", { name: "Mensagem para o Interno" });
    const marca = `Filtro ${Date.now()}`;
    await caixa.click();
    await page.keyboard.type(marca);
    await page.keyboard.press("Control+a");
    await page.getByRole("toolbar", { name: "Formatar o texto" }).getByRole("button", { name: "Negrito" }).click();
    expect(await caixa.inputValue()).toBe(`*${marca}*`);
    await caixa.fill(`*${marca}*\n\`\`\`C\nint filtros = 3;\n\`\`\``);
    await caixa.press("Enter");
    const enviada = page.getByRole("listitem").filter({ hasText: marca });
    await enviada.locator("strong").getByText(marca).waitFor();
    await enviada.locator("pre .hljs-type").getByText("int").waitFor();
    // Contatos do cliente (0120): sem Prisma nem participantes, abre vazia e sem erro.
    await abas.getByRole("button", { name: /Contatos/ }).click();
    await page.getByRole("main").getByText(/Faltou alguém\?/).waitFor();
    expect(erros).toEqual([]);
  });

  it("missão com novidade em Tudo: abre ali mesmo (sem trocar para WhatsApp › Missões) e segue na lista depois de lida", async () => {
    // O código da missão tem 4 dígitos e é único: usa um livre (o 9901 é do teste do Resumo).
    const [m] = (
      await owner.query(
        `INSERT INTO missions (code, filtroapp_project_id, client_name, is_active, filtroapp_updated_at)
         SELECT c::text, 'e2e-caixa-' || $1, 'Cliente da caixa', true, now()
           FROM generate_series(9000, 9899) c
          WHERE NOT EXISTS (SELECT 1 FROM missions WHERE code = c::text)
          ORDER BY c LIMIT 1
         RETURNING id, code`,
        [String(Date.now())],
      )
    ).rows;
    const code: string = m.code;
    const autor = await pessoa("e2e.autor@omni.invalid", ["operacao"]);
    await owner.query(
      "INSERT INTO mission_messages (mission_id, channel, author_person_id, kind, body) VALUES ($1, 'interno', $2, 'texto', 'Equipe chegou ao cliente.')",
      [m.id, autor],
    );
    const email = `e2e.caixa.${Date.now()}@omni.invalid`;
    const eu = await pessoa(email, ["diretoria"]);
    const { page, erros } = await entrar(email, "/?ver=tudo");
    const item = page.getByRole("button", { name: new RegExp(`${code} · Cliente da caixa`) });
    await item.click();
    await page.getByRole("navigation", { name: "Abas da missão" }).waitFor();
    const filtros = page.getByRole("tablist", { name: "Filtrar a caixa" });
    expect(await filtros.getByRole("tab", { name: "Tudo" }).getAttribute("aria-selected")).toBe("true");
    expect(await page.getByRole("tablist", { name: "Conversas e missões" }).count()).toBe(0);
    // Abriu no Interno (onde estava a novidade), que marca como lida; o item continua na lista, como o aberto.
    await expect
      .poll(async () => (await owner.query("SELECT count(*)::int AS n FROM mission_reads WHERE mission_id = $1 AND person_id = $2", [m.id, eu])).rows[0].n, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    expect(await item.getAttribute("aria-current")).toBe("true");
    expect(erros).toEqual([]);
    await owner.query("UPDATE missions SET is_active = false WHERE id = $1", [m.id]);
    await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
  });

  it("WhatsApp: o botão direito bloqueia e apaga a conversa (só com pessoa); a apagada sai da lista", async () => {
    const email = `e2e.apagar.${Date.now()}@omni.invalid`;
    const eu = await pessoa(email, ["operacao"]);
    const numero = (
      await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu número', 'outro', $2, '5547900000001', 'conectado') RETURNING id", [`omni-e2e${Date.now()}`, eu])
    ).rows[0].id;
    try {
      const chat = (
        await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, phone, name, last_message_at, last_preview) VALUES ($1, '5547900000061@s.whatsapp.net', false, '5547900000061', 'Contato Exemplo', now(), 'Bom dia') RETURNING id", [numero])
      ).rows[0].id;
      await owner.query("INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, kind, body, sent_at) SELECT id, 'E2E1', false, 'texto', 'Bom dia', last_message_at FROM whatsapp_chats WHERE id = $1", [chat]);
      await owner.query("INSERT INTO whatsapp_chats (number_id, jid, is_group, name, last_message_at, last_preview) VALUES ($1, '120363000000000061@g.us', true, 'Grupo Exemplo', now(), 'Oi')", [numero]);
      const { page, erros } = await entrar(email, "/?ver=conversas");
      const item = page.getByRole("button", { name: /^(?!.*Mais).*Contato Exemplo/ }).first();
      await page.getByRole("button", { name: /Grupo Exemplo/ }).first().click({ button: "right" });
      const menu = page.getByRole("menu");
      await menu.getByRole("menuitem", { name: "Arquivar" }).waitFor();
      expect(await menu.getByRole("menuitem", { name: /Apagar conversa|Bloquear/ }).count()).toBe(0);
      await page.keyboard.press("Escape");
      // Bloquear pergunta antes; no modo de ensaio não vai ao WhatsApp e a tela diz isso.
      await item.click({ button: "right" });
      await menu.getByRole("menuitem", { name: "Bloquear contato" }).click();
      await page.getByRole("button", { name: "Bloquear", exact: true }).click();
      await page.getByText(/modo de ensaio/).last().waitFor();
      await page.getByRole("button", { name: "OK" }).click();
      // Apagar com a conversa aberta: ela fecha e sai da lista.
      await item.click();
      await page.getByRole("main").getByText("Bom dia").first().waitFor();
      await item.click({ button: "right" });
      await menu.getByRole("menuitem", { name: "Apagar conversa" }).click();
      await page.getByRole("button", { name: "Apagar conversa", exact: true }).last().click();
      await expect.poll(() => page.getByText("Contato Exemplo").count(), { timeout: 15_000 }).toBe(0);
      expect((await owner.query("SELECT 1 FROM whatsapp_messages WHERE chat_id = $1", [chat])).rowCount).toBe(0);
      expect(await page.getByText("Grupo Exemplo").count()).toBeGreaterThan(0);
      expect(erros).toEqual([]);
    } finally {
      await owner.query("DELETE FROM whatsapp_chats WHERE number_id = $1", [numero]);
      await owner.query("DELETE FROM whatsapp_numbers WHERE id = $1", [numero]);
      await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
    }
  });

  it("WhatsApp: a mensagem que chega aparece na conversa aberta, também depois de cair a escuta do banco", async () => {
    const email = `e2e.aovivo.${Date.now()}@omni.invalid`;
    const eu = await pessoa(email, ["operacao"]);
    const instancia = `omni-e2e${Date.now()}`;
    await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu número', 'outro', $2, '5547900000087', 'conectado')", [instancia, eu]);
    const chega = (id: string, texto: string) =>
      owner.query("SELECT app.whatsapp_registrar_mensagem($1, '5547900000062@s.whatsapp.net', NULL, false, '5547900000062', $2, false, NULL, 'Contato Ao Vivo', 'texto', $3, NULL, now())", [instancia, id, texto]);
    const app = new pg.Client({ connectionString: env.DATABASE_URL_APP });
    try {
      await chega("VIVO1", "Mensagem um");
      const { page, erros } = await entrar(email, "/?ver=conversas");
      const naConversa = (texto: string) => page.locator("[data-msg]").filter({ hasText: texto });
      await page.getByRole("button", { name: /Contato Ao Vivo/ }).first().click();
      await naConversa("Mensagem um").waitFor();
      await page.waitForTimeout(1500); // o tempo real abre
      await chega("VIVO2", "Mensagem dois");
      await naConversa("Mensagem dois").waitFor({ timeout: 5_000 });
      // A escuta cai e a mensagem chega com ela fora: aparece quando volta, sem trocar de conversa.
      await app.connect();
      await app.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'omni-sse'");
      await chega("VIVO3", "Mensagem três");
      await naConversa("Mensagem três").waitFor({ timeout: 8_000 });
      await chega("VIVO4", "Mensagem quatro");
      await naConversa("Mensagem quatro").waitFor({ timeout: 5_000 });
      expect(erros).toEqual([]);
    } finally {
      await app.end().catch(() => undefined);
      await owner.query("DELETE FROM whatsapp_chats WHERE number_id IN (SELECT id FROM whatsapp_numbers WHERE instance_name = $1)", [instancia]);
      await owner.query("DELETE FROM whatsapp_numbers WHERE instance_name = $1", [instancia]);
      await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
    }
  });

  it("WhatsApp: ao ser adicionado a um grupo, ele aparece na hora na lista, não lido, com quem adicionou", async () => {
    const email = `e2e.entrada.${Date.now()}@omni.invalid`;
    const eu = await pessoa(email, ["operacao"]);
    const instancia = `omni-e2e${Date.now()}`;
    await owner.query("INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, phone, status) VALUES ($1, 'Meu número', 'outro', $2, '5547900000088', 'conectado')", [instancia, eu]);
    try {
      await owner.query("SELECT app.whatsapp_registrar_mensagem($1, '5547900000063@s.whatsapp.net', NULL, false, '5547900000063', 'ENTR1', false, NULL, 'Bia Exemplo', 'texto', 'Oi', NULL, now() - interval '1 hour')", [instancia]);
      const { page, erros } = await entrar(email, "/?ver=conversas");
      await page.getByRole("button", { name: /Bia Exemplo/ }).first().waitFor();
      await page.waitForTimeout(1500); // o tempo real abre
      const r = await page.request.post("/api/whatsapp/webhook", {
        headers: { "x-omni-webhook-key": env.WHATSAPP_WEBHOOK_SECRET ?? "e2e-sem-evolution-segredo-0123456789abcdef", origin: BASE },
        data: { event: "groups.upsert", instance: instancia, data: [{ id: "120363000000000071@g.us", subject: "Obra Exemplo", author: "123456789012345@lid", authorPn: "5547900000063@s.whatsapp.net", participants: [] }] },
      });
      expect(r.status()).toBe(200);
      const item = page.getByRole("button", { name: /Obra Exemplo/ }).first();
      await item.waitFor({ timeout: 5_000 });
      await page.getByText("Bia Exemplo adicionou você ao grupo").first().waitFor();
      // A da Bia e a do grupo.
      await expect.poll(() => page.getByLabel("1 mensagens não lidas").count()).toBe(2);
      await item.click();
      await page.locator("[data-msg]").filter({ hasText: "Bia Exemplo adicionou você ao grupo" }).waitFor();
      expect(erros).toEqual([]);
    } finally {
      await owner.query("DELETE FROM whatsapp_chats WHERE number_id IN (SELECT id FROM whatsapp_numbers WHERE instance_name = $1)", [instancia]);
      await owner.query("DELETE FROM whatsapp_numbers WHERE instance_name = $1", [instancia]);
      await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
    }
  });

  it("e-mail: formata, põe tabela e imagem, mostra a miniatura do anexo e guarda o rascunho ao trocar de aba", async () => {
    const email = `e2e.email.${Date.now()}@omni.invalid`;
    const eu = await pessoa(email, ["diretoria"]);
    await owner.query("INSERT INTO mail_mailboxes (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET active = true", [email]);
    await owner.query(
      `INSERT INTO mail_items (mailbox_id, owner_person_id, graph_id, folder, from_name, from_address, to_recipients, addresses, subject, preview, received_at)
       SELECT id, $2::uuid, 'e2e-' || gen_random_uuid(), 'inbox', 'Cliente do Email', 'cliente.email@exemplo.com', jsonb_build_array(jsonb_build_object('nome', null, 'endereco', $1::text)), ARRAY['cliente.email@exemplo.com', $1::text], 'Orçamento', 'Olá', now()
         FROM mail_mailboxes WHERE email = $1`,
      [email, eu],
    );
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGMwCLDCgxhGpbEhAP2LSKkOxaeiAAAAAElFTkSuQmCC", "base64");
    await owner.query("INSERT INTO email_signatures (person_id, signature, signature_html) VALUES ($1, 'Equipe Exemplo', '<p>Equipe Exemplo<br><img src=\"cid:assinatura-1.png\" width=\"40\"></p>')", [eu]);
    await owner.query("INSERT INTO email_signature_images (person_id, content_id, content_type, data) VALUES ($1, 'assinatura-1.png', 'image/png', $2)", [eu, png]);
    const { page, erros } = await entrar(email, "/?ver=tudo");
    await page.getByRole("button", { name: /Cliente do Email/ }).first().click();
    await page.getByRole("button", { name: "Escrever", exact: true }).first().click();
    const mensagem = page.getByRole("textbox", { name: "Mensagem", exact: true });
    await mensagem.waitFor({ timeout: 30_000 });
    // A assinatura aparece dentro da folha da mensagem, à vista, com a imagem dela.
    const assinatura = page.getByTitle("Sua assinatura");
    await assinatura.waitFor();
    expect(await page.locator(".editor-email").getByTitle("Sua assinatura").count()).toBe(1);
    await assinatura.contentFrame().getByText("Equipe Exemplo").waitFor();
    expect(await assinatura.contentFrame().locator("img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.getByLabel("Incluir assinatura").uncheck();
    await expect.poll(() => assinatura.count()).toBe(0);
    await page.getByLabel("Incluir assinatura").check();
    await assinatura.waitFor();
    await page.getByRole("textbox", { name: "Assunto" }).fill("e2e formatado");
    const barra = page.getByRole("toolbar", { name: "Formatação da mensagem" });
    await mensagem.click();
    await barra.getByRole("button", { name: /^Negrito/ }).click();
    await page.keyboard.type("Prezados");
    await barra.getByRole("button", { name: /^Negrito/ }).click();
    await page.keyboard.press("Enter");
    await barra.getByRole("button", { name: "Tamanho da fonte" }).click();
    await barra.getByRole("button", { name: "18", exact: true }).click();
    await page.keyboard.type("Segue a tabela");
    await page.keyboard.press("Enter");
    await barra.getByRole("button", { name: "Inserir tabela" }).click();
    await barra.getByRole("button", { name: "3 colunas por 2 linhas" }).click();
    await page.keyboard.type("Item");
    expect(await mensagem.locator("th").count()).toBe(3);
    expect(await mensagem.locator("strong").innerText()).toBe("Prezados");

    // Anexo de imagem: miniatura que abre grande; "Pôr na mensagem" leva para o texto.
    await page.getByLabel("Anexar arquivo", { exact: true }).setInputFiles([
      { name: "foto.png", mimeType: "image/png", buffer: png },
      { name: "outra.png", mimeType: "image/png", buffer: png },
    ]);
    await page.getByRole("button", { name: "Ver a imagem foto.png" }).click();
    await page.getByRole("dialog", { name: "foto.png" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Pôr outra.png na mensagem" }).click();
    await mensagem.getByRole("img", { name: "outra" }).waitFor();
    await page.getByText(/Rascunho salvo às/).waitFor();

    // Trocar de aba logo depois de digitar: nada se perde.
    await mensagem.locator("th").first().click();
    await page.keyboard.type(" novo");
    await page.getByRole("tab", { name: "Tarefas", exact: true }).click();
    await page.getByRole("tab", { name: "Tudo", exact: true }).click();
    await page.getByRole("region", { name: "Rascunhos de e-mail" }).getByRole("button", { name: /e2e formatado/ }).first().click();
    await page.getByText("Rascunho recuperado").waitFor();
    await mensagem.waitFor();
    expect(await mensagem.innerText()).toContain("novo");
    expect(await mensagem.getByRole("img", { name: "outra" }).count()).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Ver a imagem foto.png" }).waitFor();
    // E também depois de recarregar.
    await page.reload();
    await page.getByRole("region", { name: "Rascunhos de e-mail" }).getByRole("button", { name: /e2e formatado/ }).first().click();
    await mensagem.waitFor();

    // No CI o envio está desligado; em ensaio, o registro sai com o texto e as imagens.
    const enviar = page.getByRole("button", { name: /^Enviar/ });
    if (await enviar.isEnabled()) {
      await enviar.click();
      await page.getByText("Ensaio registrado").waitFor();
      const { rows } = await owner.query("SELECT body, attachments FROM mail_outbox WHERE person_id = $1", [eu]);
      expect(rows[0].body).toContain("Prezados\nSegue a tabela");
      expect(rows[0].attachments.map((a: { nome: string }) => a.nome)).toEqual(["foto.png", "imagem-1.png"]);
    } else {
      await page.getByRole("button", { name: "Descartar", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Descartar" }).click();
    }
    await expect.poll(() => page.getByRole("region", { name: "Rascunhos de e-mail" }).count()).toBe(0);
    expect(erros).toEqual([]);
    await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
  });

  it("grupo do WhatsApp: o topo abre os dados do grupo; o nome e a foto de quem escreveu, os dados da pessoa", async () => {
    const marca = String(Date.now());
    const email = `e2e.grupo.${marca}@omni.invalid`;
    const eu = await pessoa(email, ["operacao"]);
    // Desconectado: nada é pedido ao WhatsApp. A agenda lida tem a Ana; o Bruno não está salvo.
    const [n] = (
      await owner.query(
        "INSERT INTO whatsapp_numbers (instance_name, label, purpose, owner_person_id, status, contacts_synced_at) VALUES ($1, 'Número e2e', 'operacao', $2, 'desconectado', now()) RETURNING id",
        [`omni-e2e${marca}`, eu],
      )
    ).rows;
    await owner.query("INSERT INTO whatsapp_contacts (number_id, jid, phone, saved_name) VALUES ($1, '5547900000011@s.whatsapp.net', '5547900000011', 'Ana Campo')", [n.id]);
    const [c] = (
      await owner.query(
        "INSERT INTO whatsapp_chats (number_id, jid, is_group, name, last_message_at, last_preview) VALUES ($1, $2, true, 'Obra fictícia', now(), 'Tudo certo.') RETURNING id",
        [n.id, `${marca}00000@g.us`],
      )
    ).rows;
    await owner.query(
      `INSERT INTO whatsapp_messages (chat_id, wa_id, from_me, author_jid, author_name, kind, body, sent_at) VALUES
         ($1, $2 || 'A', false, '5547900000011@s.whatsapp.net', 'Ana Perfil', 'texto', 'Chegamos ao cliente.', now() - interval '2 minutes'),
         ($1, $2 || 'B', false, '5547900000078@s.whatsapp.net', 'Bruno', 'texto', 'Tudo certo.', now() - interval '1 minute')`,
      [c.id, marca],
    );
    const { page, erros } = await entrar(email, "/?ver=conversas");
    // Grupo sem endereço de foto guardado (17/12/2026): a tela pede a foto mesmo assim (quem acha a atual é a rota).
    await page.getByRole("button", { name: /Obra fictícia/ }).first().waitFor();
    await page.route(`**/api/whatsapp/foto/${c.id}*`, (r) => r.fulfill({ contentType: "image/png", path: "apps/web/public/icones/omni-192.png" }));
    await page.reload();
    const linha = page.getByRole("button", { name: /Obra fictícia/ }).first();
    const chegou = (img: { evaluate: (f: (e: HTMLImageElement) => number) => Promise<number> }) => img.evaluate((e) => e.naturalWidth);
    await expect.poll(() => chegou(linha.locator("img"))).toBeGreaterThan(0);
    await linha.click();
    const conversa = page.getByRole("main");
    const lado = page.getByRole("complementary", { name: "Dados" });
    // O topo: acende com o mouse em qualquer ponto do bloco (aqui, a foto), e o toque ali abre os dados.
    const topo = conversa.locator(".topo-clicavel");
    const seta = topo.locator(".topo-clicavel__seta");
    expect(await seta.evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
    const b = (await topo.boundingBox())!;
    await page.mouse.move(b.x + 25, b.y + b.height / 2);
    await expect.poll(() => seta.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await page.mouse.click(b.x + 25, b.y + b.height / 2);
    await lado.getByRole("heading", { name: "Dados do grupo" }).waitFor();
    await expect.poll(() => chegou(lado.locator(`img[src^="/api/whatsapp/foto/${c.id}"]`))).toBeGreaterThan(0);
    // Pelo nome: quem está na agenda, com o telefone embaixo.
    await conversa.getByRole("button", { name: "Ana Campo", exact: true }).click();
    await lado.getByRole("heading", { name: "Ana Campo" }).waitFor();
    await lado.getByText("(47) 90000-0011").waitFor();
    expect(await lado.getByRole("button", { name: "Adicionar contato" }).count()).toBe(0);
    // Pela foto: quem não está, pelo número e o nome de perfil, com Adicionar contato.
    await conversa.getByRole("button", { name: "Dados de (47) 90000-0078" }).click();
    await lado.getByRole("heading", { name: "(47) 90000-0078" }).waitFor();
    await lado.getByText("~ Bruno").waitFor();
    await lado.getByRole("button", { name: "Adicionar contato" }).waitFor();
    await page.keyboard.press("Escape");
    await expect.poll(() => lado.count()).toBe(0);
    // Enquete (17/12/2026): o botão acrescenta opções até as 12 do WhatsApp, e todas saem.
    await conversa.getByRole("button", { name: "Anexar" }).click();
    await page.getByRole("menuitem", { name: "Enquete" }).click();
    const enquete = page.getByRole("dialog", { name: "Criar enquete" });
    await enquete.getByLabel("Pergunta").fill("Qual dia?");
    const opcoes = enquete.getByRole("textbox", { name: /^Opção \d+$/ });
    expect(await opcoes.count()).toBe(2);
    const adicionar = enquete.getByRole("button", { name: "Adicionar opção" });
    for (let i = 3; i <= 12; i++) {
      await adicionar.click();
      expect(await opcoes.count()).toBe(i);
      expect(await opcoes.nth(i - 1).evaluate((el) => el === document.activeElement)).toBe(true);
    }
    expect(await adicionar.count()).toBe(0);
    for (let i = 0; i < 12; i++) await opcoes.nth(i).fill(`Dia ${i + 1}`);
    // O envio (ensaio) só passa com o número conectado.
    await owner.query("UPDATE whatsapp_numbers SET status = 'conectado' WHERE id = $1", [n.id]);
    await enquete.getByRole("button", { name: "Enviar" }).click();
    await expect.poll(() => enquete.count(), { timeout: 10_000 }).toBe(0);
    await owner.query("UPDATE whatsapp_numbers SET status = 'desconectado' WHERE id = $1", [n.id]);
    const { rows: saidas } = await owner.query("SELECT * FROM whatsapp_outbox o WHERE o::text LIKE '%Qual dia?%'");
    expect(saidas).toHaveLength(1);
    expect(JSON.stringify(saidas[0])).toContain("○ Dia 12");
    // Enviar no meio de um deploy (17/12/2026): a resposta é a página de manutenção, e a conversa mostra uma
    // frase, não o HTML; o texto volta para a caixa.
    await page.route("**/_serverFn/**", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({ status: 503, contentType: "text/html; charset=utf-8", body: "<!doctype html><html><head><title>Omni em manutenção</title></head><body></body></html>" })
        : r.continue(),
    );
    const caixa = conversa.getByPlaceholder(/^Responder pelo/);
    await caixa.fill("Mensagem no meio do deploy");
    await caixa.press("Enter");
    await conversa.getByText("O Omni está sendo atualizado. Tente de novo em instantes.").waitFor();
    expect(await conversa.getByText(/doctype/i).count()).toBe(0);
    expect(await caixa.inputValue()).toBe("Mensagem no meio do deploy");
    await page.unroute("**/_serverFn/**");
    expect(erros).toEqual([]);
    await owner.query("DELETE FROM whatsapp_numbers WHERE id = $1", [n.id]);
    await owner.query("UPDATE people SET active = false WHERE email = $1", [email]);
  });
});
