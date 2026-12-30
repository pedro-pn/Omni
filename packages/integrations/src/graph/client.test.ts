import { createVerify, generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { GraphClient, GraphError } from "./client.ts";

/** Respostas sintéticas do Graph (nenhuma chamada real). */
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const THUMB = "ab".repeat(32);
const G = "https://graph.microsoft.com/v1.0";

type Resp = { status: number; body?: unknown; headers?: Record<string, string> };
function cliente(rotas: Array<[RegExp, Resp | ((url: string) => Resp)]>, aoSubir?: (init: RequestInit) => void) {
  const chamadas: Array<{ url: string; auth: string | null; body?: string; redirect?: string; prefer?: string | null; method?: string }> = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PUT") aoSubir?.(init);
    const headers = new Headers(init?.headers);
    chamadas.push({ url, auth: headers.get("authorization"), body: init?.body ? String(init.body) : undefined, redirect: init?.redirect, prefer: headers.get("prefer"), method: init?.method });
    if (url.startsWith("https://login.microsoftonline.com/")) {
      return new Response(JSON.stringify({ access_token: "tok-sintetico", expires_in: 3600 }), { status: 200 });
    }
    const rota = rotas.find(([re]) => re.test(url));
    if (!rota) return new Response(JSON.stringify({ error: { code: "itemNotFound" } }), { status: 404 });
    const r = typeof rota[1] === "function" ? rota[1](url) : rota[1];
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  }) as typeof fetch;
  const g = new GraphClient({ tenantId: "tenant-x", clientId: "cliente-x", privateKeyPem: PEM, thumbprintSha256: THUMB, fetch: fetchImpl, sleep: async () => {} });
  return { g, chamadas };
}
const item = (id: string, pai: string | null, extra: Record<string, unknown> = {}) => ({ id, name: `nome-${id}`, parentReference: pai ? { id: pai, driveId: "d1" } : { driveId: "d1" }, ...extra });

describe("cliente do Graph", () => {
  it("lido/não lido: PATCH só com isRead; id estranho recusado antes da chamada; 403 chega como erro", async () => {
    const { g, chamadas } = cliente([[/\/users\/ana%40x\.com\/messages\/AAMk[^/]+$/, { status: 200, body: { id: "AAMkAAA111" } }]]);
    await g.marcarComoLido("ana@x.com", "AAMkAAA111", false);
    const c = chamadas.at(-1)!;
    expect([c.method, c.url, c.body]).toEqual(["PATCH", `${G}/users/ana%40x.com/messages/AAMkAAA111`, JSON.stringify({ isRead: false })]);
    await expect(g.marcarComoLido("ana@x.com", "../outra", true)).rejects.toThrow(/inválido/);
    const negado = cliente([[/messages/, { status: 403, body: { error: { code: "ErrorAccessDenied" } } }]]);
    await expect(negado.g.marcarComoLido("ana@x.com", "AAMkAAA111", true)).rejects.toMatchObject({ status: 403 });
  });

  it("excluir: move para os Itens Excluídos; de vez, DELETE; id estranho recusado antes da chamada", async () => {
    const { g, chamadas } = cliente([
      [/\/messages\/AAMk[^/]+\/move$/, { status: 201, body: { id: "AAMkNOVO222" } }],
      [/\/messages\/AAMk[^/]+$/, { status: 204 }],
    ]);
    await g.excluirEmail("ana@x.com", "AAMkAAA111");
    const c = chamadas.at(-1)!;
    expect([c.method, c.url, c.body]).toEqual(["POST", `${G}/users/ana%40x.com/messages/AAMkAAA111/move`, JSON.stringify({ destinationId: "deleteditems" })]);
    await g.excluirEmail("ana@x.com", "AAMkAAA111", true);
    expect([chamadas.at(-1)!.method, chamadas.at(-1)!.url]).toEqual(["DELETE", `${G}/users/ana%40x.com/messages/AAMkAAA111`]);
    const antes = chamadas.length;
    await expect(g.excluirEmail("ana@x.com", "../outra")).rejects.toThrow(/inválido/);
    expect(chamadas.length).toBe(antes);
  });

  it("avisos do Graph: assina a Entrada com o segredo, renova e apaga (404 conta como apagada); só HTTPS", async () => {
    const sub = "0f0e0d0c-0b0a-4000-8000-000000000001";
    const { g, chamadas } = cliente([
      [/\/subscriptions$/, { status: 201, body: { id: sub, expirationDateTime: "2026-11-27T10:00:00Z" } }],
      [new RegExp(`/subscriptions/${sub}$`), (u) => ({ status: 200, body: { id: sub, expirationDateTime: "2026-11-28T10:00:00Z" }, headers: {} })],
    ]);
    const nova = await g.assinarEntrada("ana@x.com", "https://omni.exemplo/api/graph/avisos", "segredo", new Date("2026-11-27T10:00:00Z"));
    expect(nova).toEqual({ id: sub, expira: new Date("2026-11-27T10:00:00Z") });
    expect(JSON.parse(chamadas.at(-1)!.body!)).toMatchObject({ changeType: "created", resource: "users/ana%40x.com/mailFolders('inbox')/messages", clientState: "segredo" });
    expect(await g.renovarAssinatura(sub, new Date("2026-11-28T10:00:00Z"))).toEqual(new Date("2026-11-28T10:00:00Z"));
    expect(chamadas.at(-1)!.method).toBe("PATCH");
    await g.apagarAssinatura("0f0e0d0c-0b0a-4000-8000-000000000999"); // 404: já não existe
    expect(chamadas.at(-1)!.method).toBe("DELETE");
    await expect(g.assinarEntrada("ana@x.com", "http://inseguro", "s", new Date())).rejects.toThrow(/HTTPS/);
    await expect(g.renovarAssinatura("nao-e-uuid", new Date())).rejects.toThrow(/inválida/);
  });

  it("token pelo certificado: asserção RS256 com x5t#S256, verificável pela chave pública; reaproveita o token", async () => {
    const { g, chamadas } = cliente([[/\/items\/raiz\/children/, { status: 200, body: { value: [] } }]]);
    await g.listarFilhos("d1", "raiz");
    await g.listarFilhos("d1", "raiz");
    const tokens = chamadas.filter((c) => c.url.includes("login.microsoftonline.com"));
    expect(tokens).toHaveLength(1);
    const form = new URLSearchParams(tokens[0]!.body);
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(form.get("scope")).toBe("https://graph.microsoft.com/.default");
    const [h, p, s] = form.get("client_assertion")!.split(".");
    const header = JSON.parse(Buffer.from(h!, "base64url").toString());
    expect(header).toMatchObject({ alg: "RS256", "x5t#S256": Buffer.from(THUMB, "hex").toString("base64url") });
    expect(JSON.parse(Buffer.from(p!, "base64url").toString())).toMatchObject({ iss: "cliente-x", sub: "cliente-x", aud: "https://login.microsoftonline.com/tenant-x/oauth2/v2.0/token" });
    expect(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
    expect(chamadas.find((c) => c.url.startsWith(G))!.auth).toBe("Bearer tok-sintetico");
  });

  it("lista todas as páginas, pastas primeiro; recusa próxima página fora do Graph", async () => {
    const { g } = cliente([
      [/children\?\$select/, { status: 200, body: { value: [item("b", "raiz", { file: { mimeType: "application/pdf" }, size: 10 })], "@odata.nextLink": `${G}/drives/d1/items/raiz/children?$skiptoken=2` } }],
      [/skiptoken=2/, { status: 200, body: { value: [item("a", "raiz", { folder: { childCount: 3 } })] } }],
    ]);
    const itens = await g.listarFilhos("d1", "raiz");
    expect(itens.map((i) => [i.id, i.tipo, i.filhos ?? i.mime])).toEqual([
      ["a", "pasta", 3],
      ["b", "arquivo", "application/pdf"],
    ]);
    const { g: g2 } = cliente([[/children/, { status: 200, body: { value: [], "@odata.nextLink": "https://outro.example/roubo" } }]]);
    await expect(g2.listarFilhos("d1", "raiz")).rejects.toThrow(/inesperado/);
  });

  it("item dentro da pasta autorizada: devolve o caminho; fora dela: null", async () => {
    const { g } = cliente([
      [/items\/arq\?/, { status: 200, body: item("arq", "sub") }],
      [/items\/sub\?/, { status: 200, body: item("sub", "raiz") }],
      [/items\/raiz\?/, { status: 200, body: item("raiz", "topo") }],
      [/items\/topo\?/, { status: 200, body: item("topo", null) }],
      [/items\/fora\?/, { status: 200, body: item("fora", "topo") }],
    ]);
    expect((await g.caminhoDentro("d1", "raiz", "arq"))!.map((x) => x.id)).toEqual(["raiz", "sub", "arq"]);
    expect(await g.caminhoDentro("d1", "raiz", "fora")).toBeNull();
    expect(await g.caminhoDentro("d1", "raiz", "topo")).toBeNull();
  });

  it("download: segue o redirecionamento sem mandar o token para fora do Graph", async () => {
    const { g, chamadas } = cliente([
      [/items\/arq\/content/, { status: 302, headers: { location: "https://tenant.sharepoint.com/download?tempauth=x" } }],
      [/sharepoint\.com\/download/, { status: 200, body: "conteudo" }],
    ]);
    const r = await g.baixar("d1", "arq");
    expect(r.status).toBe(200);
    expect(chamadas.find((c) => c.url.includes("/content"))!.redirect).toBe("manual");
    expect(chamadas.find((c) => c.url.includes("sharepoint.com"))!.auth).toBeNull();
  });

  it("429 espera e tenta de novo; 404 e 403 viram GraphError com o status; id estranho é recusado", async () => {
    let n = 0;
    const { g } = cliente([
      [/items\/lento\?/, () => (n++ === 0 ? { status: 429, headers: { "retry-after": "1" } } : { status: 200, body: item("lento", "raiz") })],
      [/items\/proibido\?/, { status: 403, body: { error: { code: "accessDenied" } } }],
    ]);
    expect((await g.item("d1", "lento")).id).toBe("lento");
    await expect(g.item("d1", "sumiu")).rejects.toMatchObject({ status: 404, code: "itemNotFound" });
    await expect(g.item("d1", "proibido")).rejects.toMatchObject({ status: 403 });
    await expect(g.item("d1", "../../users")).rejects.toBeInstanceOf(GraphError);
  });

  it("e-mails: delta com filtro por data e texto puro, removidas, continuação e deltaLink", async () => {
    const msg = (id: string) => ({ id, internetMessageId: `<${id}@x>`, subject: `Assunto ${id}`, body: { contentType: "text", content: "corpo" } });
    const { g, chamadas } = cliente([
      [/messages\/delta\?\$select/, { status: 200, body: { value: [msg("m1"), { id: "m0", "@removed": { reason: "deleted" } }], "@odata.nextLink": `${G}/users/a%40b.com/mailFolders/inbox/messages/delta?$skiptoken=2` } }],
      [/skiptoken=2/, { status: 200, body: { value: [msg("m2")], "@odata.nextLink": `${G}/users/a%40b.com/mailFolders/inbox/messages/delta?$skiptoken=3` } }],
      [/skiptoken=3/, { status: 200, body: { value: [], "@odata.deltaLink": `${G}/users/a%40b.com/mailFolders/inbox/messages/delta?$deltatoken=d1` } }],
    ]);
    const desde = new Date("2026-08-01T00:00:00Z");
    const parcial = await g.mensagensDelta("a@b.com", "inbox", null, { desde, maxPaginas: 2 });
    expect(parcial).toMatchObject({ removidas: ["m0"], deltaLink: null });
    expect(parcial.mensagens.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(parcial.continuar).toContain("skiptoken=3");
    const primeira = chamadas.find((c) => c.url.includes("/delta?$select"))!;
    expect(decodeURIComponent(primeira.url)).toContain("receivedDateTime ge 2026-08-01T00:00:00.000Z");
    expect(primeira.prefer).toContain('outlook.body-content-type="text"');
    const fim = await g.mensagensDelta("a@b.com", "inbox", parcial.continuar, { desde });
    expect(fim).toMatchObject({ mensagens: [], continuar: null, deltaLink: expect.stringContaining("deltatoken=d1") });
    await expect(g.mensagensDelta("nao-e-email", "inbox", null, { desde })).rejects.toBeInstanceOf(GraphError);
  });

  it("e-mail para ler: corpo em texto e anexos", async () => {
    const { g } = cliente([
      [/attachments\/ANEXO0000001\/\$value/, { status: 200, body: "pdf" }],
      [
        /messages\/AAMkID123456\/attachments\?/,
        {
          status: 200,
          body: {
            value: [
              { id: "ANEXO0000001", name: "proposta.pdf", size: 1000, isInline: false, contentType: "application/pdf", "@odata.type": "#microsoft.graph.fileAttachment" },
              { id: "ANEXO0000002", name: "Encaminhado", size: 50, isInline: false, "@odata.type": "#microsoft.graph.itemAttachment" },
            ],
          },
        },
      ],
      [/messages\/AAMkID123456\?/, { status: 200, body: { id: "AAMkID123456", subject: "Oi", hasAttachments: true, body: { contentType: "text", content: "Olá" } } }],
    ]);
    const m = await g.mensagem("a@b.com", "AAMkID123456");
    expect(m).toMatchObject({
      subject: "Oi",
      body: { content: "Olá" },
      anexos: [
        { id: "ANEXO0000001", nome: "proposta.pdf", tamanho: 1000, inline: false, arquivo: true, mime: "application/pdf" },
        { id: "ANEXO0000002", arquivo: false },
      ],
    });
    expect((await g.anexo("a@b.com", "AAMkID123456", "ANEXO0000001")).status).toBe(200);
    await expect(g.anexo("a@b.com", "AAMkID123456", "../x")).rejects.toBeInstanceOf(GraphError);
  });

  it("envio: sendMail e reply em texto puro; 429 espera; 5xx não repete; destinatário inválido recusado", async () => {
    let tentativas = 0;
    const { g, chamadas } = cliente([
      [/\/sendMail$/, () => (tentativas++ === 0 ? { status: 429, headers: { "retry-after": "1" } } : { status: 202 })],
      [/\/reply$/, { status: 503, body: { error: { code: "ServiceUnavailable" } } }],
    ]);
    await g.enviarEmail("eu@filtrovali.com.br", { assunto: "5851 - teste", texto: "Olá", para: ["a@b.com"], cc: [], cco: ["c@d.com"] });
    const envio = chamadas.filter((c) => c.url.endsWith("/sendMail"));
    expect(envio).toHaveLength(2);
    expect(JSON.parse(envio[1]!.body!)).toMatchObject({
      message: { subject: "5851 - teste", body: { contentType: "Text", content: "Olá" }, toRecipients: [{ emailAddress: { address: "a@b.com" } }], bccRecipients: [{ emailAddress: { address: "c@d.com" } }] },
      saveToSentItems: true,
    });
    await expect(g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", { texto: "ok", para: ["a@b.com"], cc: [], cco: [] })).rejects.toMatchObject({ status: 503 });
    expect(chamadas.filter((c) => c.url.endsWith("/reply"))).toHaveLength(1);
    await expect(g.enviarEmail("eu@filtrovali.com.br", { assunto: "x", texto: "y", para: ["nao-e-email"], cc: [], cco: [] })).rejects.toBeInstanceOf(GraphError);
  });

  it("anexos no envio e na resposta: arquivo do Graph com o conteúdo em base64; sem anexo, sem a propriedade", async () => {
    const { g, chamadas } = cliente([
      [/\/sendMail$/, { status: 202 }],
      [/\/reply$/, { status: 202 }],
    ]);
    const anexos = [{ nome: "proposta.pdf", tipo: "application/pdf", conteudo: Buffer.from("%PDF") }];
    await g.enviarEmail("eu@filtrovali.com.br", { assunto: "x", texto: "y", para: ["a@b.com"], cc: [], cco: [], anexos });
    await g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", { texto: "ok", para: ["a@b.com"], cc: [], cco: [], anexos });
    await g.enviarEmail("eu@filtrovali.com.br", { assunto: "x", texto: "y", para: ["a@b.com"], cc: [], cco: [] });
    const anexo = { "@odata.type": "#microsoft.graph.fileAttachment", name: "proposta.pdf", contentType: "application/pdf", contentBytes: Buffer.from("%PDF").toString("base64") };
    const [envio, semAnexo] = chamadas.filter((c) => c.url.endsWith("/sendMail")).map((c) => JSON.parse(c.body!));
    expect(envio.message.attachments).toEqual([anexo]);
    expect(JSON.parse(chamadas.find((c) => c.url.endsWith("/reply"))!.body!).message.attachments).toEqual([anexo]);
    expect(semAnexo.message).not.toHaveProperty("attachments");
  });

  it("resposta em HTML (assinatura, 0117): rascunho com o citado, trecho acima dele, anexos (embutidos com contentId) e envio", async () => {
    const R = "RASCUNHO00001";
    const { g, chamadas } = cliente([
      [/\/AAMkID123456\/createReply$/, { status: 201, body: { id: R, body: { contentType: "html", content: '<html><head><meta charset="utf-8"></head><body dir="ltr"><div id="divRplyFwdMsg">citado</div></body></html>' } } }],
      [/\/RASCUNHO00001\/attachments$/, { status: 201, body: {} }],
      [/\/RASCUNHO00001\/send$/, { status: 202 }],
      [/\/RASCUNHO00001$/, { status: 200, body: { id: R } }],
    ]);
    const anexos = [
      { nome: "assinatura-1.png", tipo: "image/png", conteudo: Buffer.from("png"), contentId: "assinatura-1.png@abc" },
      { nome: "proposta.pdf", tipo: "application/pdf", conteudo: Buffer.from("%PDF") },
    ];
    await g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", { texto: "ok", html: '<div>ok</div><img src="cid:assinatura-1.png@abc">', para: ["a@b.com"], cc: [], cco: [], anexos });
    const passos = chamadas.filter((c) => c.url.startsWith(G)).map((c) => `${c.method} ${c.url.replace(`${G}/users/eu%40filtrovali.com.br/messages/`, "")}`);
    expect(passos).toEqual(["POST AAMkID123456/createReply", `PATCH ${R}`, `POST ${R}/attachments`, `POST ${R}/attachments`, `POST ${R}/send`]);
    expect(JSON.parse(chamadas.find((c) => c.url.endsWith("/createReply"))!.body!)).toEqual({ message: { toRecipients: [{ emailAddress: { address: "a@b.com" } }], ccRecipients: [], bccRecipients: [] } });
    const corpo = JSON.parse(chamadas.find((c) => c.method === "PATCH")!.body!).body;
    expect(corpo).toEqual({ contentType: "HTML", content: '<html><head><meta charset="utf-8"></head><body dir="ltr"><div>ok</div><img src="cid:assinatura-1.png@abc"><div id="divRplyFwdMsg">citado</div></body></html>' });
    const [embutida, arquivo] = chamadas.filter((c) => c.url.endsWith("/attachments")).map((c) => JSON.parse(c.body!));
    expect(embutida).toEqual({ "@odata.type": "#microsoft.graph.fileAttachment", name: "assinatura-1.png", contentType: "image/png", contentBytes: Buffer.from("png").toString("base64"), isInline: true, contentId: "assinatura-1.png@abc" });
    expect(arquivo).not.toHaveProperty("isInline");
    expect(chamadas.find((c) => c.url.endsWith("/send"))!.body).toBeUndefined();
  });

  it("anexos acima de 3 MB no total: rascunho, os grandes por sessão de upload em partes e os pequenos no pedido; falha apaga o rascunho", async () => {
    const R = "RASCUNHO00009";
    const MB = 1024 * 1024;
    const sessao = "https://outlook.office.com/api/v2.0/Users('x')/Messages('y')/AttachmentSessions('z')?authtoken=t";
    const partes: Array<{ faixa: string | null; bytes: number; auth: string | null }> = [];
    const rotas = (uploadUrl: string): Parameters<typeof cliente>[0] => [
      [/\/messages$/, { status: 201, body: { id: R } }],
      [/\/createReply$/, { status: 403, body: { error: { code: "ErrorAccessDenied" } } }],
      [/\/createUploadSession$/, { status: 201, body: { uploadUrl } }],
      [/AttachmentSessions/, { status: 200, body: {} }],
      [/\/RASCUNHO00009\/attachments$/, { status: 201, body: {} }],
      [/\/RASCUNHO00009\/send$/, { status: 202 }],
      [/\/RASCUNHO00009$/, { status: 204 }],
    ];
    const { g, chamadas } = cliente(rotas(sessao), (init) => {
      const h = new Headers(init.headers);
      partes.push({ faixa: h.get("content-range"), bytes: (init.body as Uint8Array).byteLength, auth: h.get("authorization") });
    });
    const e = {
      assunto: "Relatórios",
      texto: "segue",
      html: "<p>segue</p>",
      para: ["a@b.com"],
      cc: [],
      cco: [],
      anexos: [
        { nome: "relatorios.zip", tipo: "application/zip", conteudo: Buffer.alloc(7 * MB) },
        { nome: "nota.pdf", tipo: "application/pdf", conteudo: Buffer.from("%PDF") },
      ],
    };
    await g.enviarEmail("eu@filtrovali.com.br", e);
    const base = `${G}/users/eu%40filtrovali.com.br/messages`;
    expect(chamadas.filter((c) => c.url.startsWith(G)).map((c) => `${c.method} ${c.url.replace(base, "")}`)).toEqual([
      "POST ",
      `POST /${R}/attachments/createUploadSession`,
      `POST /${R}/attachments`,
      `POST /${R}/send`,
    ]);
    expect(JSON.parse(chamadas.find((c) => c.url.endsWith("/createUploadSession"))!.body!)).toEqual({ AttachmentItem: { attachmentType: "file", name: "relatorios.zip", size: 7 * MB, contentType: "application/zip" } });
    // Partes menores que 4 MB, em ordem, sem o token do Graph.
    const P = 10 * 320 * 1024;
    expect(partes).toEqual([
      { faixa: `bytes 0-${P - 1}/${7 * MB}`, bytes: P, auth: null },
      { faixa: `bytes ${P}-${2 * P - 1}/${7 * MB}`, bytes: P, auth: null },
      { faixa: `bytes ${2 * P}-${7 * MB - 1}/${7 * MB}`, bytes: 7 * MB - 2 * P, auth: null },
    ]);

    // Endereço de upload fora do Outlook: nada sai e o rascunho é apagado.
    const estranho = cliente(rotas("https://exemplo.invalid/AttachmentSessions"));
    await expect(estranho.g.enviarEmail("eu@filtrovali.com.br", e)).rejects.toThrow(/inesperado/);
    expect(estranho.chamadas.at(-1)).toMatchObject({ method: "DELETE", url: `${base}/${R}` });
    // Sem Mail.ReadWrite não há rascunho, e o /reply não aguenta o tamanho: o erro chega.
    await expect(g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", e)).rejects.toMatchObject({ status: 403 });
    expect(chamadas.some((c) => c.url.endsWith("/reply"))).toBe(false);
  });

  it("resposta em HTML: sem Mail.ReadWrite (403 no rascunho), vai pelo /reply com o HTML; falha no meio apaga o rascunho", async () => {
    const semPermissao = cliente([
      [/\/createReply$/, { status: 403, body: { error: { code: "ErrorAccessDenied" } } }],
      [/\/reply$/, { status: 202 }],
    ]);
    const e = { texto: "ok", html: "<div>ok</div>", para: ["a@b.com"], cc: [], cco: [], anexos: [{ nome: "a.png", tipo: "image/png", conteudo: Buffer.from("x"), contentId: "a.png@1" }] };
    await semPermissao.g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", e);
    const reply = JSON.parse(semPermissao.chamadas.find((c) => c.url.endsWith("/reply"))!.body!);
    expect(reply.comment).toBe("<div>ok</div>");
    expect(reply.message.attachments[0]).toMatchObject({ isInline: true, contentId: "a.png@1" });

    const R = "RASCUNHO00002";
    const falha = cliente([
      [/\/createReply$/, { status: 201, body: { id: R, body: { contentType: "html", content: "<html><body>citado</body></html>" } } }],
      [/\/RASCUNHO00002\/attachments$/, { status: 503, body: { error: { code: "ServiceUnavailable" } } }],
      [/\/RASCUNHO00002$/, { status: 204 }],
    ]);
    await expect(falha.g.responderEmail("eu@filtrovali.com.br", "AAMkID123456", e)).rejects.toMatchObject({ status: 503 });
    expect(falha.chamadas.at(-1)).toMatchObject({ method: "DELETE", url: `${G}/users/eu%40filtrovali.com.br/messages/${R}` });
    expect(falha.chamadas.some((c) => c.url.endsWith("/send"))).toBe(false);
  });

  it("encaminhar: rascunho pelo createForward com o assunto escolhido; original em texto vira HTML; sem Mail.ReadWrite, /forward", async () => {
    const R = "RASCUNHO00003";
    const { g, chamadas } = cliente([
      [/\/AAMkID123456\/createForward$/, { status: 201, body: { id: R, body: { contentType: "text", content: "De: Ana <a@b.com>\nPreço < 10 & ok" } } }],
      [/\/RASCUNHO00003\/attachments$/, { status: 201, body: {} }],
      [/\/RASCUNHO00003\/send$/, { status: 202 }],
      [/\/RASCUNHO00003$/, { status: 200, body: { id: R } }],
    ]);
    const anexos = [{ nome: "foto.png", tipo: "image/png", conteudo: Buffer.from("png") }];
    await g.encaminharEmail("eu@filtrovali.com.br", "AAMkID123456", { assunto: "ENC: proposta", texto: "segue", html: "<div>segue</div>", para: ["c@d.com"], cc: [], cco: [], anexos });
    const passos = chamadas.filter((c) => c.url.startsWith(G)).map((c) => `${c.method} ${c.url.replace(`${G}/users/eu%40filtrovali.com.br/messages/`, "")}`);
    expect(passos).toEqual(["POST AAMkID123456/createForward", `PATCH ${R}`, `POST ${R}/attachments`, `POST ${R}/send`]);
    expect(JSON.parse(chamadas.find((c) => c.url.endsWith("/createForward"))!.body!)).toEqual({ message: { toRecipients: [{ emailAddress: { address: "c@d.com" } }], ccRecipients: [], bccRecipients: [] } });
    expect(JSON.parse(chamadas.find((c) => c.method === "PATCH")!.body!)).toEqual({
      body: { contentType: "HTML", content: '<html><body><div>segue</div><div style="white-space:pre-wrap">De: Ana &lt;a@b.com&gt;<br>Preço &lt; 10 &amp; ok</div></body></html>' },
      subject: "ENC: proposta",
    });

    const semPermissao = cliente([
      [/\/createForward$/, { status: 403, body: { error: { code: "ErrorAccessDenied" } } }],
      [/\/forward$/, { status: 202 }],
    ]);
    await semPermissao.g.encaminharEmail("eu@filtrovali.com.br", "AAMkID123456", { assunto: "ENC: x", texto: "", html: "<div></div>", para: ["c@d.com"], cc: ["e@f.com"], cco: [] });
    const fwd = JSON.parse(semPermissao.chamadas.find((c) => c.url.endsWith("/forward"))!.body!);
    expect(fwd).toEqual({ message: { toRecipients: [{ emailAddress: { address: "c@d.com" } }], ccRecipients: [{ emailAddress: { address: "e@f.com" } }], bccRecipients: [] }, comment: "<div></div>" });
    await expect(g.encaminharEmail("eu@filtrovali.com.br", "../outra", { assunto: "x", texto: "y", para: ["c@d.com"], cc: [], cco: [] })).rejects.toThrow(/inválido/);
  });

  it("endereços da empresa: pessoas com e-mail (sem convidados), grupos com e-mail sem os do Teams; sem GroupMember.Read.All, só as pessoas", async () => {
    const usuarios = (url: string) =>
      url.includes("skiptoken")
        ? { status: 200, body: { value: [{ displayName: "Caixa Comercial", mail: "Comercial@Empresa.com.br", userType: "Member", accountEnabled: false, jobTitle: null }] } }
        : {
            status: 200,
            body: {
              value: [
                { displayName: " Ana Lima ", mail: "ana@empresa.com.br", userType: "Member", accountEnabled: true, jobTitle: "Compras" },
                { displayName: "Convidado", mail: "fulano@fora.com", userType: "Guest", accountEnabled: true },
                { displayName: "Sem caixa", mail: null, userType: "Member", accountEnabled: true },
                { displayName: "Ana de novo", mail: "ANA@empresa.com.br", userType: "Member", accountEnabled: true },
              ],
              "@odata.nextLink": `${G}/users?$skiptoken=abc`,
            },
          };
    const { g, chamadas } = cliente([
      [/\/users\?/, usuarios],
      [
        /\/groups\?/,
        {
          status: 200,
          body: {
            value: [
              { displayName: "Todos", mail: "todos@empresa.com.br", resourceProvisioningOptions: [] },
              { displayName: "Projeto X", mail: "projetox@empresa.com.br", resourceProvisioningOptions: ["Team"] },
              { displayName: "Sem e-mail", mail: null },
            ],
          },
        },
      ],
    ]);
    expect(await g.enderecosDaEmpresa()).toEqual([
      { email: "ana@empresa.com.br", nome: "Ana Lima", grupo: false, cargo: "Compras", ativa: true },
      { email: "comercial@empresa.com.br", nome: "Caixa Comercial", grupo: false, cargo: null, ativa: false },
      { email: "todos@empresa.com.br", nome: "Todos", grupo: true, cargo: null, ativa: true },
    ]);
    expect(chamadas.find((c) => c.url.includes("/groups?"))!.url).toContain("$filter=mailEnabled%20eq%20true");

    const semGrupos = cliente([
      [/\/users\?/, { status: 200, body: { value: [{ displayName: "Ana", mail: "ana@empresa.com.br", userType: "Member", accountEnabled: true }] } }],
      [/\/groups\?/, { status: 403, body: { error: { code: "Authorization_RequestDenied" } } }],
    ]);
    expect(await semGrupos.g.enderecosDaEmpresa()).toEqual([{ email: "ana@empresa.com.br", nome: "Ana", grupo: false, cargo: null, ativa: true }]);
  });

  it("pessoas do app Omni: atribuições paginadas e sem repetição, membros de grupos com ConsistencyLevel, convidados e contas desligadas marcados", async () => {
    const APP = "11111111-2222-4333-8444-555555555555";
    const U1 = "aaaaaaaa-0000-4000-8000-000000000001", U2 = "aaaaaaaa-0000-4000-8000-000000000002", G1 = "bbbbbbbb-0000-4000-8000-000000000001";
    const { g, chamadas } = cliente([
      [/appRoleAssignedTo\?.*skiptoken=2/, { status: 200, body: { value: [{ principalId: U1, principalType: "User" }, { principalId: "cccccccc-0000-4000-8000-000000000001", principalType: "ServicePrincipal" }] } }],
      [/servicePrincipals\(appId='11111111-2222-4333-8444-555555555555'\)\/appRoleAssignedTo/, { status: 200, body: { value: [{ principalId: U1, principalType: "User" }, { principalId: G1, principalType: "Group" }], "@odata.nextLink": `${G}/servicePrincipals(appId='${APP}')/appRoleAssignedTo?$skiptoken=2` } }],
      [/groups\/bbbbbbbb-0000-4000-8000-000000000001\/transitiveMembers\/microsoft\.graph\.user/, { status: 200, body: { value: [
        { id: U2, displayName: " Bia ", mail: null, userPrincipalName: "Bia@Filtrovali.com.br", accountEnabled: true, userType: "Member" },
        { id: "aaaaaaaa-0000-4000-8000-000000000003", displayName: "Fora", mail: "fora@cliente.com", userPrincipalName: "fora_cliente.com#EXT#@filtrovali.onmicrosoft.com", accountEnabled: true, userType: "Guest" },
        { id: "aaaaaaaa-0000-4000-8000-000000000004", displayName: "Saiu", mail: "saiu@filtrovali.com.br", accountEnabled: false },
      ] } }],
      [/users\/aaaaaaaa-0000-4000-8000-000000000001/, { status: 200, body: { id: U1, displayName: "Ana", mail: "ana@filtrovali.com.br", accountEnabled: true } }],
    ]);
    expect(await g.atribuidosAoApp(APP)).toEqual([{ tipo: "usuario", id: U1 }, { tipo: "grupo", id: G1 }]);
    expect(await g.pessoasDoGrupo(G1)).toEqual([
      { id: U2, nome: "Bia", email: "bia@filtrovali.com.br", ativa: true, convidada: false },
      { id: "aaaaaaaa-0000-4000-8000-000000000003", nome: "Fora", email: "fora@cliente.com", ativa: true, convidada: true },
      { id: "aaaaaaaa-0000-4000-8000-000000000004", nome: "Saiu", email: "saiu@filtrovali.com.br", ativa: false, convidada: false },
    ]);
    expect(await g.usuarioEntra(U1)).toEqual({ id: U1, nome: "Ana", email: "ana@filtrovali.com.br", ativa: true, convidada: false });
    expect(await g.usuarioEntra("aaaaaaaa-0000-4000-8000-00000000000f")).toBeNull();
    await expect(g.atribuidosAoApp("nao-e-uuid")).rejects.toThrow(GraphError);
    await expect(g.pessoasDoGrupo("../users")).rejects.toThrow(GraphError);
    expect(chamadas.filter((c) => c.url.includes("appRoleAssignedTo"))).toHaveLength(2);
  });

  it("gravações no SharePoint: upload em partes pela sessão (sem o token), trecho com Range e exclusão definitiva", async () => {
    const UP = "https://tenant.sharepoint.com/sites/OmniAnexos/_api/upload?guid=1";
    const puts: Array<{ range: string | null; tamanho: number; auth: string | null }> = [];
    const total = 12 * 1024 * 1024;
    const base = cliente([
      [/root:\/Gravacoes\/2026\/11\/abc\.m4a:\/createUploadSession/, { status: 200, body: { uploadUrl: UP } }],
      [/items\/IT1\/permanentDelete/, { status: 204 }],
      [/items\/SUMIU\/permanentDelete/, { status: 404, body: { error: { code: "itemNotFound" } } }],
      [/items\/IT1\/content/, { status: 302, headers: { location: "https://tenant.sharepoint.com/download?x=1" } }],
    ]);
    const fetchOriginal = (base.g as unknown as { fetchImpl: typeof fetch }).fetchImpl;
    (base.g as unknown as { fetchImpl: typeof fetch }).fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url === UP) {
        puts.push({ range: headers.get("content-range"), tamanho: (init?.body as Uint8Array).byteLength, auth: headers.get("authorization") });
        const fim = Number(headers.get("content-range")!.split("-")[1]!.split("/")[0]);
        return fim + 1 === total ? new Response(JSON.stringify({ id: "IT1", size: total }), { status: 201 }) : new Response(null, { status: 202 });
      }
      if (url.startsWith("https://tenant.sharepoint.com/download")) return new Response("abc", { status: 206, headers: { "Content-Range": headers.get("range") ?? "" } });
      return fetchOriginal(input, init);
    }) as typeof fetch;
    expect(await base.g.enviarArquivo("d1", "Gravacoes/2026/11/abc.m4a", new Uint8Array(total))).toEqual({ id: "IT1", tamanho: total });
    expect(puts).toEqual([
      { range: `bytes 0-${10485760 - 1}/${total}`, tamanho: 10485760, auth: null },
      { range: `bytes 10485760-${total - 1}/${total}`, tamanho: total - 10485760, auth: null },
    ]);
    const trecho = await base.g.baixar("d1", "IT1", { range: "bytes=0-2" });
    expect([trecho.status, trecho.headers.get("content-range")]).toEqual([206, "bytes=0-2"]);
    await base.g.apagarDefinitivo("d1", "IT1");
    await base.g.apagarDefinitivo("d1", "SUMIU"); // já apagado
    // O Graph recusa o permanentDelete com corpo (até "{}"): vai sem corpo nem Content-Type.
    const apagar = base.chamadas.find((c) => c.url.includes("/items/IT1/permanentDelete"));
    expect(apagar?.body).toBeUndefined();
    await expect(base.g.enviarArquivo("d1", "Gravacoes/Maria Silva 47999/x.m4a", new Uint8Array(1))).rejects.toThrow(GraphError);
    await expect(base.g.enviarArquivo("d1", "../x.m4a", new Uint8Array(1))).rejects.toThrow(GraphError);
  });

  it("caixa da pessoa: pastas do sistema primeiro (sem as internas), mensagens de 50 em 50 e pesquisa", async () => {
    const CX = "ana@filtrovali.com.br";
    const { g, chamadas } = cliente([
      [/mailFolders\/inbox\?/, { status: 200, body: { id: "AAMkPastaIN01" } }],
      [/mailFolders\/sentitems\?/, { status: 200, body: { id: "AAMkPastaSE01" } }],
      [/mailFolders\/drafts\?/, { status: 200, body: { id: "AAMkPastaDR01" } }],
      [/mailFolders\/archive\?/, { status: 404, body: { error: { code: "ErrorItemNotFound" } } }],
      [/mailFolders\/deleteditems\?/, { status: 200, body: { id: "AAMkPastaDE01" } }],
      [/mailFolders\/junkemail\?/, { status: 200, body: { id: "AAMkPastaJU01" } }],
      [/mailFolders\/AAMkPastaIN01\/messages\?.*search/, { status: 200, body: { value: [{ id: "M9", subject: "Proposta 4711", isRead: true }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/x" } }],
      [/mailFolders\/AAMkPastaIN01\/messages\?/, (url) => ({ status: 200, body: { value: [{ id: url.includes("skip=50") ? "M51" : "M1", subject: null, from: { emailAddress: { name: "Cliente", address: "Compras@Cliente.com.br" } }, isRead: false, importance: "high", hasAttachments: true, bodyPreview: "Olá" }], ...(url.includes("skip=50") ? {} : { "@odata.nextLink": "https://graph.microsoft.com/v1.0/y" }) } })],
      [/mailFolders\?\$top=100/, { status: 200, body: { value: [{ id: "AAMkPastaXX01", displayName: "Obras" }, { id: "AAMkPastaDE01", displayName: "Itens Excluídos", unreadItemCount: 0 }, { id: "AAMkPastaSY01", displayName: "Problemas de Sincronização" }, { id: "AAMkPastaIN01", displayName: "Caixa de Entrada", unreadItemCount: 3, totalItemCount: 90 }, { id: "AAMkPastaSE01", displayName: "Itens Enviados" }] } }],
    ]);
    const pastas = await g.pastasDeEmail(CX);
    expect(pastas.map((p) => [p.nome, p.sistema, p.naoLidas])).toEqual([
      ["Caixa de Entrada", "inbox", 3],
      ["Itens Enviados", "sentitems", 0],
      ["Itens Excluídos", "deleteditems", 0],
      ["Obras", null, 0],
    ]);
    const p1 = await g.mensagensDaPasta(CX, "AAMkPastaIN01");
    expect(p1).toEqual({
      mensagens: [{ id: "M1", assunto: "(sem assunto)", de: { nome: "Cliente", endereco: "compras@cliente.com.br" }, para: [], em: null, previa: "Olá", anexos: true, lida: false, importante: true, rascunho: false }],
      haMais: true,
    });
    expect((await g.mensagensDaPasta(CX, "AAMkPastaIN01", { inicio: 50 })).haMais).toBe(false);
    const b = await g.mensagensDaPasta(CX, "AAMkPastaIN01", { busca: 'proposta "4711"' });
    expect(b).toMatchObject({ mensagens: [{ id: "M9", assunto: "Proposta 4711" }], haMais: false });
    const buscaUrl = chamadas.find((c) => c.url.includes("search"))!.url;
    expect(decodeURIComponent(buscaUrl)).toContain('$search="proposta  4711"');
    // Só não lidas: a data ordenada vem antes no filtro (senão o Graph recusa); na pesquisa, filtra aqui.
    await g.mensagensDaPasta(CX, "AAMkPastaIN01", { naoLidas: true });
    const filtroUrl = decodeURIComponent(chamadas.at(-1)!.url);
    expect(filtroUrl).toContain("$filter=receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false");
    expect(filtroUrl).toContain("$orderby=receivedDateTime desc");
    expect((await g.mensagensDaPasta(CX, "AAMkPastaIN01", { busca: "proposta", naoLidas: true })).mensagens).toEqual([]);
    expect(decodeURIComponent(chamadas.at(-1)!.url)).not.toContain("$filter");
    // Só de uma caixa de origem (Enviados): no filtro e, na pesquisa, dentro dela (que não aceita filtro).
    await g.mensagensDaPasta(CX, "AAMkPastaIN01", { de: "d'avila@exemplo.invalid", naoLidas: true, inicio: 50 });
    const deUrl = decodeURIComponent(chamadas.at(-1)!.url);
    expect(deUrl).toContain("$filter=receivedDateTime ge 1900-01-01T00:00:00Z and from/emailAddress/address eq 'd''avila@exemplo.invalid' and isRead eq false&");
    expect(deUrl).toContain("$skip=50");
    await g.mensagensDaPasta(CX, "AAMkPastaIN01", { de: "comercial@exemplo.invalid", busca: "proposta (4711" });
    expect(decodeURIComponent(chamadas.at(-1)!.url)).toContain('$search="from:comercial@exemplo.invalid AND (proposta  4711)"');
    for (const de of ["", "comercial", 'a"b@exemplo.invalid', "a)b@exemplo.invalid"]) await expect(g.mensagensDaPasta(CX, "AAMkPastaIN01", { de })).rejects.toThrow(GraphError);
    await expect(g.mensagensDaPasta(CX, "../users/outro")).rejects.toThrow(GraphError);
  });
});

