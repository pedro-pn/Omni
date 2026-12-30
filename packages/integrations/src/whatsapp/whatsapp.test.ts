import { describe, expect, it, vi } from "vitest";

import { CABECALHO_WEBHOOK, cortarTexto, EvolutionClient, EVENTOS_WEBHOOK, lerEventoWebhook, lerMensagemEvolution, PonteDeAcoes, WhatsAppError } from "./index.ts";

const CHAVE = "k".repeat(64);
const SEGREDO = "s".repeat(64);
const WEBHOOK = { url: "http://web:3000/api/whatsapp/webhook", segredo: SEGREDO };

function evolution(respostas: Record<string, Array<{ status: number; body: unknown }>>) {
  const chamadas: Array<{ metodo: string; rota: string; body: unknown; chave: string | null }> = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const rota = String(url).replace("http://evolution:8080/", "");
    chamadas.push({ metodo: init?.method ?? "GET", rota, body: init?.body ? JSON.parse(String(init.body)) : null, chave: new Headers(init?.headers).get("apikey") });
    const r = respostas[`${init?.method} ${rota}`]?.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
  return { c: new EvolutionClient({ url: "http://evolution:8080/", chave: CHAVE, fetch: fetchImpl }), chamadas };
}

describe("editar mensagem (16/12/2026)", () => {
  const TEL = "554700000001@s.whatsapp.net";
  const LID = "100000000000001@lid";
  const gravada = (remoteJid: string, messageType = "conversation") => ({ status: 200, body: { messages: { total: 1, pages: 1, records: [{ key: { id: "MSG1", fromMe: true, remoteJid }, messageType }] } } });
  const preparar = (achado: { status: number; body: unknown }) =>
    evolution({ "POST chat/findMessages/omni-abc123": [achado], "POST chat/updateMessage/omni-abc123": [{ status: 200, body: {} }] });

  it("digitada no celular: gravada pelo @lid, é editada pelo @lid (a Evolution recusa outro endereço)", async () => {
    const { c, chamadas } = preparar(gravada(LID));
    await c.editar("omni-abc123", { remoteJid: TEL, fromMe: true, id: "MSG1" }, "texto novo");
    expect(chamadas[0]!.body).toMatchObject({ where: { key: { id: "MSG1" } } });
    expect(chamadas[1]!.body).toEqual({ number: LID, key: { remoteJid: LID, fromMe: true, id: "MSG1" }, text: "texto novo" });
  });

  it("enviada pelo Omni: gravada pelo telefone, segue pelo telefone, mesmo com a conversa guardada pelo @lid", async () => {
    const { c, chamadas } = preparar(gravada(TEL, "imageMessage"));
    await c.editar("omni-abc123", { remoteJid: LID, fromMe: true, id: "MSG1" }, "legenda nova");
    expect(chamadas[1]!.body).toEqual({ number: TEL, key: { remoteJid: TEL, fromMe: true, id: "MSG1" }, text: "legenda nova" });
  });

  it("o que a Evolution não edita ou não tem diz o motivo, sem tentar", async () => {
    const embrulhada = preparar(gravada(TEL, "ephemeralMessage"));
    await expect(embrulhada.c.editar("omni-abc123", { remoteJid: TEL, fromMe: true, id: "MSG1" }, "x")).rejects.toMatchObject({ code: "mensagem_nao_editavel" });
    const sumida = preparar({ status: 200, body: { messages: { total: 0, pages: 0, records: [] } } });
    await expect(sumida.c.editar("omni-abc123", { remoteJid: TEL, fromMe: true, id: "MSG1" }, "x")).rejects.toMatchObject({ code: "mensagem_inexistente" });
    expect([...embrulhada.chamadas, ...sumida.chamadas].some((x) => x.rota.startsWith("chat/updateMessage"))).toBe(false);
  });
});

const webhookGravado = { enabled: true, url: WEBHOOK.url, events: [...EVENTOS_WEBHOOK], webhookBase64: false, headers: { [CABECALHO_WEBHOOK]: SEGREDO } };

describe("Evolution", () => {
  it("cria o número com configurações seguras e confere o webhook gravado", async () => {
    const { c, chamadas } = evolution({
      "POST instance/create": [{ status: 201, body: {} }],
      "POST settings/set/omni-abc123": [{ status: 201, body: {} }],
      "POST webhook/set/omni-abc123": [{ status: 201, body: {} }],
      "GET webhook/find/omni-abc123": [{ status: 200, body: webhookGravado }],
    });
    await c.criarNumero("omni-abc123", WEBHOOK);
    expect(chamadas.map((x) => `${x.metodo} ${x.rota}`)).toEqual(["POST instance/create", "POST settings/set/omni-abc123", "POST webhook/set/omni-abc123", "GET webhook/find/omni-abc123"]);
    expect(chamadas.every((x) => x.chave === CHAVE)).toBe(true);
    // readStatus: sem ele a Evolution 2.3.7 descarta todo status@broadcast (e não lê nada sozinha: patch-status).
    expect(chamadas[0]!.body).toMatchObject({ instanceName: "omni-abc123", integration: "WHATSAPP-BAILEYS", alwaysOnline: false, readMessages: false, readStatus: true, syncFullHistory: true });
    expect(chamadas[2]!.body).toEqual({
      webhook: { enabled: true, url: WEBHOOK.url, headers: { [CABECALHO_WEBHOOK]: SEGREDO }, byEvents: false, base64: false, events: [...EVENTOS_WEBHOOK] },
    });
  });

  it("configurações de um número criado antes: grava só quando difere das do Omni", async () => {
    const gravadas = { rejectCall: false, msgCall: "", groupsIgnore: false, alwaysOnline: false, readMessages: false, readStatus: true, syncFullHistory: true, wavoipToken: "" };
    const { c, chamadas } = evolution({
      "GET settings/find/omni-abc123": [{ status: 200, body: gravadas }, { status: 200, body: { ...gravadas, readStatus: false } }, { status: 200, body: null }, { status: 404, body: {} }],
      "POST settings/set/omni-abc123": [{ status: 201, body: {} }, { status: 201, body: {} }],
    });
    expect(await c.garantirConfiguracao("omni-abc123")).toBe(false);
    expect(await c.garantirConfiguracao("omni-abc123")).toBe(true);
    expect(chamadas.at(-1)).toMatchObject({ metodo: "POST", rota: "settings/set/omni-abc123", body: { readStatus: true, readMessages: false } });
    // Sem configuração gravada: grava.
    expect(await c.garantirConfiguracao("omni-abc123")).toBe(true);
    await expect(c.garantirConfiguracao("omni-abc123")).rejects.toMatchObject({ code: "inexistente" });
    expect(chamadas.filter((x) => x.metodo === "POST")).toHaveLength(2);
  });

  it("webhook gravado diferente do pedido é erro; nome de instância fora do padrão é recusado antes de chamar", async () => {
    const { c } = evolution({
      "POST settings/set/omni-abc123": [{ status: 201, body: {} }],
      "POST webhook/set/omni-abc123": [{ status: 201, body: {} }],
      "GET webhook/find/omni-abc123": [{ status: 200, body: { ...webhookGravado, url: "https://outro.invalid/hook" } }],
    });
    await expect(c.configurarNumero("omni-abc123", WEBHOOK)).rejects.toMatchObject({ code: "webhook_divergente" });
    await expect(c.estado("../instance/delete")).rejects.toBeInstanceOf(WhatsAppError);
    await expect(c.qrCode("prisma-vendas")).rejects.toMatchObject({ code: "instancia_invalida" });
  });

  it("QR em PNG enquanto pareia; estado e telefone pelo fetchInstances; a chave não aparece nos erros", async () => {
    const { c } = evolution({
      "GET instance/connect/omni-abc123": [{ status: 200, body: { pairingCode: null, code: "2@x", base64: "data:image/png;base64,iVBOR", count: 1 } }],
      "GET instance/fetchInstances": [
        { status: 200, body: [{ name: "omni-outro1", connectionStatus: "open" }, { name: "omni-abc123", connectionStatus: "open", ownerJid: "5547999990000@s.whatsapp.net", profileName: "Operação" }] },
        { status: 401, body: { error: "Unauthorized" } },
      ],
    });
    expect(await c.qrCode("omni-abc123")).toEqual({ imagem: "data:image/png;base64,iVBOR", codigoPareamento: null, estado: "conectando" });
    expect(await c.estado("omni-abc123")).toEqual({ estado: "conectado", telefone: "5547999990000", nomePerfil: "Operação" });
    const erro = await c.estado("omni-abc123").catch((e: Error) => e);
    expect(erro).toMatchObject({ status: 401, code: "chave_recusada" });
    expect(JSON.stringify(erro) + String(erro)).not.toContain(CHAVE);
  });

  it("envio só para destino válido", async () => {
    const { c } = evolution({ "POST message/sendText/omni-abc123": [{ status: 201, body: { key: { id: "3EB0ABC", remoteJid: "5547999990000@s.whatsapp.net", fromMe: true } } }] });
    await expect(c.enviarTexto("omni-abc123", "todos", "oi")).rejects.toMatchObject({ code: "destino_invalido" });
    await expect(c.enviarTexto("omni-abc123", "5547999990000", "  ")).rejects.toMatchObject({ code: "texto_invalido" });
    expect(await c.enviarTexto("omni-abc123", "5547999990000", "Bom dia")).toEqual({ id: "3EB0ABC", jid: "5547999990000@s.whatsapp.net" });
  });

  it("marcações no grupo: o texto vai como está e a lista leva só JIDs de pessoa", async () => {
    const { c, chamadas } = evolution({ "POST message/sendText/omni-abc123": [{ status: 201, body: { key: { id: "3EB0ABD", remoteJid: "120363000000000001@g.us", fromMe: true } } }] });
    await c.enviarTexto("omni-abc123", "120363000000000001@g.us", "Bom dia @5547900000011 e @123456789012345", {
      mencoes: ["5547900000011@s.whatsapp.net", "123456789012345@lid", "120363000000000001@g.us", "todos"],
    });
    expect(chamadas[0]!.body).toMatchObject({ text: "Bom dia @5547900000011 e @123456789012345", mentioned: ["5547900000011@s.whatsapp.net", "123456789012345@lid"] });
    const todos = evolution({ "POST message/sendText/omni-abc123": [{ status: 201, body: { key: { id: "3EB0ABE", remoteJid: "120363000000000001@g.us", fromMe: true } } }] });
    await todos.c.enviarTexto("omni-abc123", "120363000000000001@g.us", "Reunião @todos", { mencionarTodos: true });
    expect(todos.chamadas[0]!.body).toMatchObject({ text: "Reunião @todos", mentionsEveryOne: true });
    expect(todos.chamadas[0]!.body).not.toHaveProperty("mentioned");
  });

  it("enquete, contato e localização: o formato da Evolution e o que se recusa antes de chamar", async () => {
    const ok = { status: 201, body: { key: { id: "3EB0X", remoteJid: "120363000000000001@g.us", fromMe: true } } };
    const { c, chamadas } = evolution({ "POST message/sendPoll/omni-abc123": [ok], "POST message/sendContact/omni-abc123": [ok], "POST message/sendLocation/omni-abc123": [ok] });
    const g = "120363000000000001@g.us";
    await c.enviarEnquete("omni-abc123", g, { pergunta: " Almoço? ", opcoes: ["Sim", "Não", "Sim", " "], multipla: false });
    await c.enviarContato("omni-abc123", g, [{ nome: "Bruno", telefone: "5547900000078" }]);
    await c.enviarLocalizacao("omni-abc123", g, { lat: -26.9, lng: -48.66, nome: "Canteiro", endereco: null });
    expect(chamadas.map((x) => x.body)).toEqual([
      { number: g, name: "Almoço?", selectableCount: 1, values: ["Sim", "Não"] },
      { number: g, contact: [{ fullName: "Bruno", wuid: "5547900000078", phoneNumber: "+5547900000078" }] },
      { number: g, latitude: -26.9, longitude: -48.66, name: "Canteiro" },
    ]);
    await expect(c.enviarEnquete("omni-abc123", g, { pergunta: "Só uma?", opcoes: ["Sim"], multipla: true })).rejects.toMatchObject({ code: "texto_invalido" });
    await expect(c.enviarContato("omni-abc123", g, [{ nome: "X", telefone: "abc" }])).rejects.toMatchObject({ code: "texto_invalido" });
    await expect(c.enviarLocalizacao("omni-abc123", g, { lat: 200, lng: 0 })).rejects.toMatchObject({ code: "texto_invalido" });
    expect(chamadas).toHaveLength(3);
  });

  it("catálogo: só produtos visíveis, preço em milésimos vira a moeda, link só http(s)", async () => {
    const { c, chamadas } = evolution({
      "POST business/getCatalog/omni-abc123": [
        {
          status: 201,
          body: {
            isBusiness: true,
            catalog: [
              { id: "P1", name: "Filtragem de óleo", description: "Por litro", price: 12500, currency: "BRL", url: "https://exemplo.invalid/p1", imageUrls: { requested: "https://mmg.whatsapp.net/a.jpg" } },
              { id: "P2", name: "Escondido", isHidden: true },
              { id: "P3", name: "Sem preço", url: "javascript:alert(1)" },
            ],
          },
        },
      ],
    });
    const r = await c.catalogo("omni-abc123", "5547900000077");
    expect(chamadas[0]!.body).toEqual({ number: "5547900000077", limit: 10 });
    expect(r).toEqual({
      comercial: true,
      produtos: [
        { id: "P1", nome: "Filtragem de óleo", descricao: "Por litro", preco: 12.5, moeda: "BRL", link: "https://exemplo.invalid/p1", imagem: "https://mmg.whatsapp.net/a.jpg" },
        { id: "P3", nome: "Sem preço", descricao: null, preco: null, moeda: null, link: null, imagem: null },
      ],
    });
    await expect(c.catalogo("omni-abc123", "abc")).rejects.toMatchObject({ code: "destino_invalido" });
  });

  it("eventos do webhook: lê o que está gravado e só grava de novo se faltar evento", async () => {
    const completo = evolution({ "GET webhook/find/omni-abc123": [{ status: 200, body: webhookGravado }] });
    await completo.c.garantirEventosDoWebhook("omni-abc123", WEBHOOK);
    expect(completo.chamadas.map((x) => `${x.metodo} ${x.rota}`)).toEqual(["GET webhook/find/omni-abc123"]);
    const semPresenca = evolution({
      "GET webhook/find/omni-abc123": [
        { status: 200, body: { ...webhookGravado, events: EVENTOS_WEBHOOK.filter((e) => e !== "PRESENCE_UPDATE") } },
        { status: 200, body: webhookGravado },
      ],
      "POST webhook/set/omni-abc123": [{ status: 201, body: {} }],
    });
    await semPresenca.c.garantirEventosDoWebhook("omni-abc123", WEBHOOK);
    expect(semPresenca.chamadas.map((x) => `${x.metodo} ${x.rota}`)).toEqual(["GET webhook/find/omni-abc123", "POST webhook/set/omni-abc123", "GET webhook/find/omni-abc123"]);
  });
});

const upsert = (data: unknown, extra: Record<string, unknown> = {}) => ({ event: "messages.upsert", instance: "omni-abc123", data, apikey: "segredo-da-instancia", server_url: "x", ...extra });

describe("eventos do webhook", () => {
  it("status dos contatos (status@broadcast): texto com a cor de fundo, foto com legenda, o meu e o apagado", () => {
    const st = (key: Record<string, unknown>, message: unknown, pushName = "Ana") => lerEventoWebhook(upsert({ key: { remoteJid: "status@broadcast", ...key }, pushName, message, messageTimestamp: 1793800000 }))[0];
    expect(st({ id: "ST01", fromMe: false, participant: "123456789012345@lid", participantAlt: "5547900000011@s.whatsapp.net" }, { extendedTextMessage: { text: "Obra concluída!", backgroundArgb: 0xff30503a } })).toEqual({
      tipo: "status-contato", instancia: "omni-abc123", id: "ST01", deMim: false, autorJid: "5547900000011@s.whatsapp.net", autorNome: "Ana", conteudo: "texto", texto: "Obra concluída!", fundo: "#30503a", em: new Date(1793800000 * 1000),
    });
    expect(st({ id: "ST02", fromMe: false, participant: "5547900000012@s.whatsapp.net" }, { imageMessage: { caption: "Antes e depois" } })).toMatchObject({ conteudo: "imagem", texto: "Antes e depois", fundo: null });
    expect(st({ id: "ST03", fromMe: true }, { conversation: "Meu status" })).toMatchObject({ deMim: true, autorJid: null, autorNome: null, conteudo: "texto" });
    expect(st({ id: "ST04", fromMe: false, participant: "5547900000011@s.whatsapp.net" }, { protocolMessage: { type: "REVOKE", key: { id: "ST01" } } })).toEqual({ tipo: "status-apagado", instancia: "omni-abc123", id: "ST01" });
    // Sem quem postou, ou o que o Omni não mostra: nada.
    expect(st({ id: "ST05", fromMe: false }, { conversation: "?" })).toBeUndefined();
    // Apagado de verdade: a Evolution não repassa o protocolMessage no upsert, manda em messages.edited.
    const editado = (data: unknown) => lerEventoWebhook({ event: "messages.edited", instance: "omni-abc123", data });
    expect(editado({ key: { remoteJid: "status@broadcast", fromMe: false, id: "ST01", participant: "123456789012345@lid" }, type: "REVOKE" })).toEqual([{ tipo: "status-apagado", instancia: "omni-abc123", id: "ST01" }]);
    expect(editado({ key: { remoteJid: "status@broadcast", fromMe: true, id: "ST03" }, type: 0 })).toEqual([{ tipo: "status-apagado", instancia: "omni-abc123", id: "ST03" }]);
    expect(editado({ key: { remoteJid: "status@broadcast", fromMe: false, id: "ST01" }, type: "MESSAGE_EDIT", editedMessage: { conversation: "x" } })).toEqual([]);
  });

  it("mensagem temporária traz a expiração; ligar/desligar as temporárias vira evento", () => {
    const [m] = lerEventoWebhook(
      upsert({
        key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "E1" },
        message: { ephemeralMessage: { message: { extendedTextMessage: { text: "some", contextInfo: { expiration: 604800 } } } } },
        messageTimestamp: 1793800000,
      }),
    );
    expect(m).toMatchObject({ tipo: "mensagem", texto: "some", expiracao: 604800 });
    const [semExp] = lerEventoWebhook(upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "E2" }, message: { conversation: "fica" }, messageTimestamp: 1793800000 }));
    expect(semExp).not.toHaveProperty("expiracao");
    const ligar = (exp: number) =>
      lerEventoWebhook(
        upsert({
          key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: true, id: "P1" },
          message: { ephemeralMessage: { message: { protocolMessage: { type: "EPHEMERAL_SETTING", ephemeralExpiration: exp } } } },
          messageTimestamp: 1793800000,
        }),
      );
    expect(ligar(86400)).toEqual([{ tipo: "temporarias", instancia: "omni-abc123", chatJid: "5547999990000@s.whatsapp.net", lid: null, segundos: 86400 }]);
    expect(ligar(0)[0]).toMatchObject({ tipo: "temporarias", segundos: 0 });
  });

  it("enquete criada (pergunta e opções) e voto decifrado pela Evolution (quem votou e a escolha)", () => {
    const [e] = lerEventoWebhook(
      upsert({
        key: { remoteJid: "120363000000000001@g.us", fromMe: false, id: "POLL1", participant: "5547900000011@s.whatsapp.net" },
        message: { pollCreationMessageV3: { name: "Almoço?", options: [{ optionName: "Sim" }, { optionName: "Não" }], selectableOptionsCount: 1 } },
        messageTimestamp: 1793800000,
      }),
    );
    expect(e).toMatchObject({ tipo: "mensagem", conteudo: "enquete", texto: "Almoço?", detalhe: { enquete: { opcoes: ["Sim", "Não"], multipla: false } } });
    // O segredo da enquete (para votar), nos formatos em que a Evolution manda.
    const comSegredo = (messageSecret: unknown) =>
      (lerEventoWebhook(upsert({ key: { remoteJid: "120363000000000001@g.us", fromMe: true, id: "POLL2" }, message: { pollCreationMessage: { name: "X", options: [{ optionName: "A" }, { optionName: "B" }] }, messageContextInfo: { messageSecret } }, messageTimestamp: 1793800000 }))[0] as { detalhe?: { enquete?: { segredo?: string } } }).detalhe?.enquete?.segredo;
    const segredo = Buffer.alloc(32, 7);
    expect(comSegredo(segredo.toString("base64"))).toBe(segredo.toString("base64"));
    expect(comSegredo({ type: "Buffer", data: [...segredo] })).toBe(segredo.toString("base64"));
    expect(comSegredo({ ...[...segredo] })).toBe(segredo.toString("base64"));
    expect(comSegredo("curto")).toBeUndefined();
    const voto = (extra: Record<string, unknown>, selecionadas: unknown[]) =>
      lerEventoWebhook(
        upsert({
          key: { remoteJid: "120363000000000001@g.us", fromMe: false, id: "V1", participant: "123456789012345@lid", participantAlt: "5547900000012@s.whatsapp.net" },
          message: { pollUpdateMessage: { pollCreationMessageKey: { id: "POLL1", remoteJid: "120363000000000001@g.us" }, vote: { selectedOptions: selecionadas } } },
          messageTimestamp: 1793800100,
          ...extra,
        }),
      );
    expect(voto({ pollUpdates: [{ name: "Sim", voters: ["5547900000012:4@s.whatsapp.net"] }, { name: "Não", voters: [] }] }, ["Sim"])).toEqual([
      { tipo: "voto", instancia: "omni-abc123", chatJid: "120363000000000001@g.us", lid: null, enqueteId: "POLL1", deMim: false, votante: "5547900000012@s.whatsapp.net", opcoes: ["Sim"], em: new Date(1793800100 * 1000) },
    ]);
    // Sem o pollUpdates: quem votou pela chave. Voto tirado: lista vazia. Ainda cifrado: ignora.
    expect(voto({}, [])[0]).toMatchObject({ votante: "5547900000012@s.whatsapp.net", opcoes: [] });
    expect(voto({}, [{ type: "Buffer", data: [1, 2] }])).toEqual([]);
  });

  it("localização, cartão de contato (vCard), GIF e visualização única viram detalhe", () => {
    const msg = (id: string, message: unknown) => lerEventoWebhook(upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id }, message, messageTimestamp: 1793800000 }))[0] as Record<string, unknown>;
    const loc = msg("L1", { locationMessage: { degreesLatitude: -26.9078, degreesLongitude: -48.6619, name: "Porto", address: "Rua Exemplo, 10" } });
    expect(loc).toMatchObject({ conteudo: "localizacao", texto: "Porto", detalhe: { localizacao: { lat: -26.9078, lng: -48.6619, nome: "Porto", endereco: "Rua Exemplo, 10" } } });
    expect(msg("L2", { liveLocationMessage: { degreesLatitude: -26.9, degreesLongitude: -48.6 } }).detalhe).toEqual({ localizacao: { lat: -26.9, lng: -48.6, nome: null, endereco: null, aoVivo: true } });
    expect(msg("L3", { locationMessage: { degreesLatitude: 200, degreesLongitude: 0 } }).detalhe).toBeUndefined();
    const vcard = "BEGIN:VCARD\nVERSION:3.0\nFN:Bruno Fornecedor\nitem1.TEL;waid=5547900000078:+55 47 90000-0078\nTEL;type=WORK:(47) 3000-0000\nEND:VCARD";
    expect(msg("C1", { contactMessage: { displayName: "Bruno", vcard } }).detalhe).toEqual({ contatos: [{ nome: "Bruno", telefones: ["5547900000078", "4730000000"] }] });
    expect(msg("C2", { contactsArrayMessage: { contacts: [{ vcard }, { displayName: "Sem número", vcard: "BEGIN:VCARD\nEND:VCARD" }] } }).detalhe).toEqual({
      contatos: [{ nome: "Bruno Fornecedor", telefones: ["5547900000078", "4730000000"] }, { nome: "Sem número", telefones: [] }],
    });
    expect(msg("G1", { videoMessage: { gifPlayback: true, caption: "kkk" } })).toMatchObject({ conteudo: "video", texto: "kkk", detalhe: { gif: true } });
    // Visualização única: o aviso, sem a legenda.
    expect(msg("V1", { viewOnceMessageV2: { message: { imageMessage: { caption: "segredo", viewOnce: true } } } })).toMatchObject({ conteudo: "imagem", texto: null, detalhe: { visualizacaoUnica: true } });
    expect(msg("V2", { viewOnceMessageV2Extension: { message: { audioMessage: { ptt: true } } } })).toMatchObject({ conteudo: "audio", detalhe: { visualizacaoUnica: true } });
    expect(msg("T1", { conversation: "oi" }).detalhe).toBeUndefined();
    expect(msg("F1", { stickerMessage: { isLottie: true, mimetype: "application/was" } })).toMatchObject({ conteudo: "figurinha", detalhe: { lottie: true } });
    expect(msg("F2", { stickerMessage: { mimetype: "image/webp", isAnimated: true } }).detalhe).toBeUndefined();
    // Figurinha com som (18/12/2026): a Evolution com o patch já entrega como stickerMessage com o som;
    // sem ele (ou pelo histórico), o invólucro audioStickerMessage. As duas viram figurinha com som.
    expect(msg("F3", { stickerMessage: { mimetype: "image/webp", audioMessage: { directPath: "/v/som", seconds: 4 } } })).toMatchObject({ conteudo: "figurinha", detalhe: { som: { segundos: 4 } } });
    expect(msg("F4", { audioStickerMessage: { message: { stickerMessage: { mimetype: "image/webp", audioMessage: { url: "https://mmg.invalid/som" } } } } })).toMatchObject({ conteudo: "figurinha", detalhe: { som: {} } });
  });

  it("texto de pessoa, com nome e hora; o apikey do corpo não sai", () => {
    const [e] = lerEventoWebhook(
      upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "M1" }, pushName: "João", message: { conversation: "Bom dia, a equipe chega que horas?" }, messageTimestamp: 1793800000 }),
    );
    expect(e).toEqual({
      tipo: "mensagem",
      instancia: "omni-abc123",
      chatJid: "5547999990000@s.whatsapp.net",
      lid: null,
      grupo: false,
      telefone: "5547999990000",
      id: "M1",
      deMim: false,
      autorJid: "5547999990000@s.whatsapp.net",
      autorNome: "João",
      conteudo: "texto",
      texto: "Bom dia, a equipe chega que horas?",
      arquivo: null,
      em: new Date(1793800000 * 1000),
      citada: null,
      encaminhada: false,
      mencoes: [],
    });
    expect(JSON.stringify(e)).not.toContain("segredo-da-instancia");
  });

  it("a mesma pessoa pelo @lid ou pelo número cai na mesma conversa (a do número), com o @lid à parte", () => {
    const [porLid] = lerEventoWebhook(
      upsert({ key: { remoteJid: "123456789012345@lid", remoteJidAlt: "5547999990000@s.whatsapp.net", fromMe: false, id: "L1" }, pushName: "João", message: { conversation: "oi" } }),
    );
    const [porNumero] = lerEventoWebhook(
      upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", remoteJidAlt: "123456789012345@lid", fromMe: true, id: "L2" }, message: { conversation: "olá" } }),
    );
    const [soLid] = lerEventoWebhook(upsert({ key: { remoteJid: "123456789012345:7@lid", fromMe: false, id: "L3" }, message: { conversation: "?" } }));
    expect(porLid).toMatchObject({ chatJid: "5547999990000@s.whatsapp.net", lid: "123456789012345@lid", telefone: "5547999990000", autorJid: "5547999990000@s.whatsapp.net" });
    expect(porNumero).toMatchObject({ chatJid: "5547999990000@s.whatsapp.net", lid: "123456789012345@lid", autorJid: null });
    expect(soLid).toMatchObject({ chatJid: "123456789012345@lid", lid: "123456789012345@lid", telefone: null });
  });

  it("grupo com autor @lid e número alternativo; documento com legenda dentro de mensagem temporária; mensagem minha", () => {
    const [g] = lerEventoWebhook(
      upsert({
        key: { remoteJid: "120363000000000001@g.us", fromMe: false, id: "G1", participant: "123456789012345@lid", participantAlt: "5547988887777@s.whatsapp.net" },
        pushName: "Líder de campo",
        message: { ephemeralMessage: { message: { documentWithCaptionMessage: { message: { documentMessage: { fileName: "RDO 23.pdf", caption: "Segue o RDO", url: "https://mmg.whatsapp.net/x", mediaKey: "k" } } } } } },
      }),
    );
    expect(g).toMatchObject({ grupo: true, telefone: null, autorJid: "5547988887777@s.whatsapp.net", conteudo: "documento", texto: "Segue o RDO", arquivo: "RDO 23.pdf" });
    expect(JSON.stringify(g)).not.toContain("mmg.whatsapp.net");

    const [eu] = lerEventoWebhook({ event: "SEND_MESSAGE", instance: "omni-abc123", data: { key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: true, id: "M2" }, message: { extendedTextMessage: { text: "Chegamos 8h." } } } });
    expect(eu).toMatchObject({ deMim: true, autorJid: null, autorNome: null, texto: "Chegamos 8h." });
  });

  it("ignora status, reações, protocolo, instância de fora e corpo inválido", () => {
    expect(lerEventoWebhook(upsert({ key: { remoteJid: "status@broadcast", fromMe: false, id: "S" }, message: { conversation: "story" } }))).toEqual([]);
    expect(lerEventoWebhook(upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "R" }, message: { reactionMessage: { text: "👍" } } }))).toEqual([]);
    expect(lerEventoWebhook(upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "P" }, message: { protocolMessage: { type: 0 }, messageContextInfo: {} } }))).toEqual([]);
    expect(lerEventoWebhook(upsert({ key: { remoteJid: "5547999990000@s.whatsapp.net", fromMe: false, id: "X" }, message: { conversation: "oi" } }, { instance: "prisma-vendas" }))).toEqual([]);
    expect(lerEventoWebhook("lixo")).toEqual([]);
  });

  it("status de entrega e conexão do aparelho", () => {
    expect(lerEventoWebhook({ event: "messages.update", instance: "omni-abc123", data: { keyId: "M2", remoteJid: "5547999990000@s.whatsapp.net", fromMe: true, status: "READ" } })).toEqual([
      { tipo: "status", instancia: "omni-abc123", chatJid: "5547999990000@s.whatsapp.net", id: "M2", status: "lida" },
    ]);
    // Presença: cada pessoa da conversa; "visto" só quando vem; JID com aparelho vira o JID da pessoa.
    expect(
      lerEventoWebhook({
        event: "PRESENCE_UPDATE",
        instance: "omni-abc123",
        data: {
          id: "120363000000000001@g.us",
          presences: {
            "5547900000011:3@s.whatsapp.net": { lastKnownPresence: "composing" },
            "123456789012345@lid": { lastKnownPresence: "unavailable", lastSeen: 1764500000 },
            "x@broadcast": { lastKnownPresence: "available" },
            "5547900000012@s.whatsapp.net": { lastKnownPresence: "desconhecido" },
          },
        },
      }),
    ).toEqual([
      { tipo: "presenca", instancia: "omni-abc123", chatJid: "120363000000000001@g.us", lid: null, quem: "5547900000011@s.whatsapp.net", estado: "digitando", visto: null },
      { tipo: "presenca", instancia: "omni-abc123", chatJid: "120363000000000001@g.us", lid: null, quem: "123456789012345@lid", estado: "offline", visto: new Date(1764500000 * 1000) },
    ]);
    // Grupo renomeado (patch-nome-do-grupo): só grupo com nome.
    expect(lerEventoWebhook({ event: "group.update", instance: "omni-abc123", data: [{ id: "120363000000000001@g.us", subject: " Missão 1234 - Cliente " }, { id: "120363000000000002@g.us" }, { id: "5547900000011@s.whatsapp.net", subject: "Pessoa" }] })).toEqual([
      { tipo: "nome-do-grupo", instancia: "omni-abc123", chatJid: "120363000000000001@g.us", nome: "Missão 1234 - Cliente" },
    ]);
    // Entrei num grupo: quem adicionou pelo número (também quando só vem o @lid); a comunidade em si não é conversa.
    const participants = [{ id: "123456789012345@lid", phoneNumber: "5547900000011@s.whatsapp.net" }];
    expect(
      lerEventoWebhook({
        event: "groups.upsert",
        instance: "omni-abc123",
        data: [
          { id: "120363000000000001@g.us", subject: " Missão 1234 ", author: "123456789012345@lid", authorPn: "5547900000011@s.whatsapp.net", owner: "123456789012345@lid", participants },
          { id: "120363000000000002@g.us", subject: "Obra", author: "123456789012345@lid", participants },
          { id: "120363000000000003@g.us", subject: "Só o lid", author: "999999999999999@lid", participants },
          { id: "120363000000000004@g.us", subject: "Pelo link" },
          { id: "120363000000000005@g.us", subject: "Comunidade", isCommunity: true },
          { id: "5547900000011@s.whatsapp.net", subject: "Pessoa" },
        ],
      }),
    ).toEqual([
      { tipo: "entrada-no-grupo", instancia: "omni-abc123", chatJid: "120363000000000001@g.us", nome: "Missão 1234", autor: "5547900000011@s.whatsapp.net", autorLid: "123456789012345@lid", criador: "5547900000011@s.whatsapp.net" },
      { tipo: "entrada-no-grupo", instancia: "omni-abc123", chatJid: "120363000000000002@g.us", nome: "Obra", autor: "5547900000011@s.whatsapp.net", autorLid: "123456789012345@lid", criador: null },
      { tipo: "entrada-no-grupo", instancia: "omni-abc123", chatJid: "120363000000000003@g.us", nome: "Só o lid", autor: null, autorLid: "999999999999999@lid", criador: null },
      { tipo: "entrada-no-grupo", instancia: "omni-abc123", chatJid: "120363000000000004@g.us", nome: "Pelo link", autor: null, autorLid: null, criador: null },
    ]);
    expect(lerEventoWebhook({ event: "presence.update", instance: "omni-abc123", data: { id: "status@broadcast", presences: { "5547900000011@s.whatsapp.net": { lastKnownPresence: "available" } } } })).toEqual([]);
    expect(lerEventoWebhook({ event: "connection.update", instance: "omni-abc123", data: { instance: "omni-abc123", state: "open", wuid: "5547999990000@s.whatsapp.net", profileName: "Operação" } })).toEqual([
      { tipo: "conexao", instancia: "omni-abc123", estado: "conectado", telefone: "5547999990000", nomePerfil: "Operação", motivo: null },
    ]);
    // O WhatsApp tirou o aparelho (device_removed): a Evolution fecha com statusReason 401.
    expect(lerEventoWebhook({ event: "connection.update", instance: "omni-abc123", data: { instance: "omni-abc123", state: "close", statusReason: 401 } })).toEqual([
      { tipo: "conexao", instancia: "omni-abc123", estado: "desconectado", telefone: null, nomePerfil: null, motivo: 401 },
    ]);
    // Ao abrir, o 200 da Evolution não é motivo.
    expect(lerEventoWebhook({ event: "connection.update", instance: "omni-abc123", data: { state: "open", statusReason: 200 } })[0]).toMatchObject({ estado: "conectado", motivo: null });
  });
});

describe("histórico e mídia", () => {
  it("contatos: nome salvo na agenda (também pelo @lid), foto e o outro identificador (patch-lid); o próprio número não conta como nome; grupos e status de fora", async () => {
    const { c } = evolution({
      "POST chat/findContacts/omni-abc123": [
        {
          status: 200,
          body: [
            { remoteJid: "123456789012345@lid", pushName: "Rogério da Obra", profilePicUrl: "https://pps.whatsapp.net/v/x.jpg", pnJid: "5547977770000@s.whatsapp.net" },
            { remoteJid: "5547999990000@s.whatsapp.net", pushName: "5547999990000", lidJid: "222222222222222@lid" },
            { remoteJid: "5547966660000@s.whatsapp.net", pushName: "Com lid inválido", lidJid: "5547966660000@s.whatsapp.net" },
            { remoteJid: "5547988880000@s.whatsapp.net", pushName: "+55 47 98888-0000" },
            { remoteJid: "120363000000000001@g.us", pushName: "Grupo" },
            { remoteJid: "status@broadcast", pushName: "x" },
          ],
        },
      ],
    });
    expect(await c.contatos("omni-abc123")).toEqual([
      { jid: "123456789012345@lid", nome: "Rogério da Obra", foto: "https://pps.whatsapp.net/v/x.jpg", outro: "5547977770000@s.whatsapp.net" },
      { jid: "5547999990000@s.whatsapp.net", nome: null, foto: null, outro: "222222222222222@lid" },
      { jid: "5547966660000@s.whatsapp.net", nome: "Com lid inválido", foto: null, outro: null },
      { jid: "5547988880000@s.whatsapp.net", nome: null, foto: null, outro: null },
    ]);
  });

  it("número no WhatsApp: endereço devolvido pelo WhatsApp (sem o 9), inexistente e entrada inválida de fora", async () => {
    const { c, chamadas } = evolution({
      "POST chat/whatsappNumbers/omni-abc123": [
        {
          status: 200,
          body: [
            { exists: true, jid: "554799990000@s.whatsapp.net", number: "5547999990000" },
            { exists: false, jid: "5547911110000@s.whatsapp.net", number: "5547911110000" },
          ],
        },
      ],
    });
    expect(await c.numerosNoWhatsApp("omni-abc123", ["5547999990000", "5547911110000", "abc"])).toEqual([
      { numero: "5547999990000", existe: true, jid: "554799990000@s.whatsapp.net" },
      { numero: "5547911110000", existe: false, jid: "5547911110000@s.whatsapp.net" },
    ]);
    expect(chamadas[0]!.body).toEqual({ numbers: ["5547999990000", "5547911110000"] });
    expect(await c.numerosNoWhatsApp("omni-abc123", ["12"])).toEqual([]);
  });

  it("conversas sem repetir; nome do grupo pela consulta; mensagens filtradas por grupo e data; mídia em bytes", async () => {
    const { c, chamadas } = evolution({
      "POST chat/findChats/omni-abc123": [
        {
          status: 200,
          body: [
            { remoteJid: "120363000000000001@g.us", pushName: "Missão 5851 - Oceanis", profilePicUrl: "https://pps.whatsapp.net/v/t61/g.jpg?oe=1" },
            { remoteJid: "5547999990000@s.whatsapp.net", profilePicUrl: "http://exemplo.com/x.jpg" },
            { remoteJid: "status@broadcast" },
            { remoteJid: "120363000000000001@g.us" },
          ],
        },
      ],
      "GET group/findGroupInfos/omni-abc123?groupJid=120363000000000001%40g.us": [{ status: 200, body: { id: "120363000000000001@g.us", subject: " Missão 5851 - Oceanis ", size: 12 } }],
      "POST chat/findMessages/omni-abc123": [{ status: 200, body: { messages: { total: 1, pages: 1, currentPage: 1, records: [{ key: { remoteJid: "120363000000000001@g.us", fromMe: false, id: "H1", participant: "5547911110000@s.whatsapp.net" }, pushName: "Líder", message: { conversation: "Chegamos" }, messageTimestamp: 1793000000 }] } } }],
      "POST chat/getBase64FromMediaMessage/omni-abc123": [{ status: 201, body: { base64: Buffer.from("pdf").toString("base64"), mimetype: "application/pdf; charset=binary", fileName: "RDO.pdf" } }],
    });
    expect(await c.conversas("omni-abc123")).toEqual([
      { jid: "120363000000000001@g.us", grupo: true, nome: "Missão 5851 - Oceanis", foto: "https://pps.whatsapp.net/v/t61/g.jpg?oe=1", ultimaEm: null },
      { jid: "5547999990000@s.whatsapp.net", grupo: false, nome: null, foto: null, ultimaEm: null },
    ]);
    expect(await c.infoGrupo("omni-abc123", "120363000000000001@g.us")).toEqual({ nome: "Missão 5851 - Oceanis", participantes: 12 });
    const pagina = await c.mensagens("omni-abc123", { jid: "120363000000000001@g.us", desde: new Date(1792000000 * 1000) }, 2, 500);
    expect(chamadas.find((x) => x.rota.startsWith("chat/findMessages"))!.body).toEqual({
      where: { key: { remoteJid: "120363000000000001@g.us" }, messageTimestamp: { gte: 1792000000 } },
      page: 2,
      offset: 200,
    });
    expect(lerMensagemEvolution("omni-abc123", pagina.registros[0])).toMatchObject({ chatJid: "120363000000000001@g.us", grupo: true, autorNome: "Líder", texto: "Chegamos" });
    const m = await c.midia("omni-abc123", "3EB0ABCDEF");
    expect([m.conteudo.toString(), m.mimetype, m.nome]).toEqual(["pdf", "application/pdf", "RDO.pdf"]);
    await expect(c.infoGrupo("omni-abc123", "5547999990000@s.whatsapp.net")).rejects.toBeInstanceOf(WhatsAppError);
  });

  it("mídia: arquivo que o WhatsApp não entrega, mensagem sem arquivo e quem pediu desistiu", async () => {
    // A Evolution responde 400 quando nem o celular reenvia (patch-reenvio-midia) e 201 com null
    // quando a mensagem guardada não tem arquivo: os dois viram "inexistente" (404 na rota).
    const { c } = evolution({
      "POST chat/getBase64FromMediaMessage/omni-abc123": [
        { status: 400, body: { status: 400, error: "Bad Request", response: { message: ["Error: Timed Out"] } } },
        { status: 201, body: null },
      ],
    });
    await expect(c.midia("omni-abc123", "3EB0ABCDEF")).rejects.toMatchObject({ status: 404, code: "inexistente" });
    await expect(c.midia("omni-abc123", "3EB0ABCDEF")).rejects.toMatchObject({ status: 404, code: "inexistente" });

    // Som da figurinha: pede só o som; a Evolution sem o patch devolve a imagem, que não é o som.
    const som = evolution({
      "POST chat/getBase64FromMediaMessage/omni-abc123": [
        { status: 201, body: { base64: Buffer.from("OggS").toString("base64"), mimetype: "audio/ogg; codecs=opus" } },
        { status: 201, body: { base64: Buffer.from("RIFF").toString("base64"), mimetype: "image/webp" } },
      ],
    });
    const s1 = await som.c.midia("omni-abc123", "3EB0ABCDEF", { som: true });
    expect([s1.conteudo.toString(), s1.mimetype]).toEqual(["OggS", "audio/ogg"]);
    expect(som.chamadas[0]!.body).toEqual({ message: { key: { id: "3EB0ABCDEF" } }, convertToMp4: false, omniSomDaFigurinha: true });
    await expect(som.c.midia("omni-abc123", "3EB0ABCDEF", { som: true })).rejects.toMatchObject({ status: 404, code: "inexistente" });

    // Evolution que demora: o sinal de quem pediu interrompe a espera, sem passar por "fora do ar".
    const lenta = new EvolutionClient({
      url: "http://evolution:8080/",
      chave: CHAVE,
      fetch: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch,
    });
    const pedido = new AbortController();
    const espera = lenta.midia("omni-abc123", "3EB0ABCDEF", { sinal: pedido.signal });
    pedido.abort();
    await expect(espera).rejects.toMatchObject({ status: 499, code: "cancelado" });
    // Sem sinal de quem pediu, a falha de rede continua "fora do ar".
    const fora = new EvolutionClient({ url: "http://evolution:8080/", chave: CHAVE, fetch: (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch });
    await expect(fora.midia("omni-abc123", "3EB0ABCDEF")).rejects.toMatchObject({ status: 503, code: "indisponivel" });
    // Sem resposta no prazo: 504, para a rota não confundir o pedido preso com a Evolution reiniciando.
    const presa = new EvolutionClient({
      url: "http://evolution:8080/",
      chave: CHAVE,
      timeoutMs: 20,
      fetch: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch,
    });
    await expect(presa.estado("omni-abc123")).rejects.toMatchObject({ status: 504, code: "indisponivel" });
  });

  it("resposta interrompida no meio: a mídia é pedida mais uma vez; o envio, não", async () => {
    const cortada = () =>
      new Response(
        new ReadableStream({
          start(controle) {
            controle.enqueue(new TextEncoder().encode('{"base64":"AAAA'));
            controle.error(Object.assign(new TypeError("terminated"), { cause: { code: "UND_ERR_SOCKET" } }));
          },
        }),
        { status: 201 },
      );
    const inteira = () => Response.json({ base64: Buffer.from("foto").toString("base64"), mimetype: "image/jpeg" }, { status: 201 });
    const cliente = (respostas: Array<() => Response>) => {
      const f = vi.fn(async () => respostas.shift()!());
      return { f, c: new EvolutionClient({ url: "http://evolution:8080/", chave: CHAVE, fetch: f as unknown as typeof fetch }) };
    };
    const volta = cliente([cortada, inteira]);
    expect((await volta.c.midia("omni-abc123", "3EB0ABCDEF")).conteudo.toString()).toBe("foto");
    const segue = cliente([cortada, cortada, inteira]);
    await expect(segue.c.midia("omni-abc123", "3EB0ABCDEF")).rejects.toMatchObject({ status: 502, code: "interrompida" });
    expect(segue.f).toHaveBeenCalledTimes(2);
    // O WhatsApp pode já ter recebido a mensagem: repetir duplicaria.
    const envio = cliente([cortada, inteira]);
    await expect(envio.c.enviarTexto("omni-abc123", "5547999990000", "oi")).rejects.toMatchObject({ status: 502, code: "interrompida" });
    expect(envio.f).toHaveBeenCalledTimes(1);
  });

  it("mensagem de voz: convertida pela Evolution (encoding), destino e tamanho conferidos", async () => {
    const { c, chamadas } = evolution({ "POST message/sendWhatsAppAudio/omni-abc123": [{ status: 201, body: { key: { id: "VOZ1", remoteJid: "5547999990000@s.whatsapp.net" } } }] });
    expect(await c.enviarAudio("omni-abc123", "5547999990000", Buffer.from("webm"))).toEqual({ id: "VOZ1", jid: "5547999990000@s.whatsapp.net" });
    expect(chamadas[0]!.body).toEqual({ number: "5547999990000", audio: Buffer.from("webm").toString("base64"), encoding: true, delay: 0 });
    await expect(c.enviarAudio("omni-abc123", "abc", Buffer.from("x"))).rejects.toThrow(WhatsAppError);
    await expect(c.enviarAudio("omni-abc123", "5547999990000", Buffer.alloc(0))).rejects.toThrow(WhatsAppError);
  });

  it("envio de arquivo: tipo pelo mimetype, conteúdo em base64, limite de tamanho", async () => {
    const { c, chamadas } = evolution({ "POST message/sendMedia/omni-abc123": [{ status: 201, body: { key: { id: "3EB0F1", remoteJid: "120363000000000001@g.us" } } }] });
    const r = await c.enviarArquivo("omni-abc123", "120363000000000001@g.us", { conteudo: Buffer.from("pdf"), mimetype: "application/pdf", nome: "Medição.pdf", legenda: "Segue a medição" });
    expect(r).toEqual({ id: "3EB0F1", jid: "120363000000000001@g.us" });
    expect(chamadas[0]!.body).toMatchObject({ number: "120363000000000001@g.us", mediatype: "document", mimetype: "application/pdf", caption: "Segue a medição", media: Buffer.from("pdf").toString("base64"), fileName: "Medição.pdf" });
    await expect(c.enviarArquivo("omni-abc123", "120363000000000001@g.us", { conteudo: Buffer.alloc(16 * 1024 * 1024 + 1), mimetype: "image/png", nome: "x.png" })).rejects.toMatchObject({ code: "arquivo_invalido" });
  });

  it("envio de arquivo com o tipo dito: GIF e HEIC saem como documento", async () => {
    const { c, chamadas } = evolution({ "POST message/sendMedia/omni-abc123": [{ status: 201, body: { key: { id: "3EB0F2", remoteJid: "5547999990000@s.whatsapp.net" } } }] });
    await c.enviarArquivo("omni-abc123", "5547999990000", { conteudo: Buffer.from("gif"), mimetype: "image/gif", nome: "anima.gif", tipo: "documento" });
    expect(chamadas[0]!.body).toMatchObject({ mediatype: "document", mimetype: "image/gif", fileName: "anima.gif" });
  });
});

describe("ações nas mensagens pelo webhook (0087)", () => {
  const upsert = (message: Record<string, unknown>, key: Record<string, unknown> = {}) =>
    lerEventoWebhook({ event: "messages.upsert", instance: "omni-teste01", data: { key: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: false, id: "M2", ...key }, pushName: "Bruno", message, messageTimestamp: 1764100000 } });

  it("como a Evolution manda o texto (conversation + contextInfo por fora): citação de foto, marcações e encaminhada", () => {
    const evolution = (message: Record<string, unknown>, contextInfo: Record<string, unknown>, key: Record<string, unknown> = {}) =>
      lerEventoWebhook({ event: "messages.upsert", instance: "omni-teste01", data: { key: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: false, id: "M3", ...key }, pushName: "Bruno", message, contextInfo, messageType: "conversation", messageTimestamp: 1764100000 } });
    // Resposta em texto a uma foto: a citada vem só no contextInfo de fora.
    const [r] = evolution({ conversation: "Ficou boa" }, { stanzaId: "FOTO1", participant: "5547900000011@s.whatsapp.net", quotedMessage: { imageMessage: { mimetype: "image/jpeg", caption: "" } } });
    expect(r).toMatchObject({ tipo: "mensagem", texto: "Ficou boa", citada: { id: "FOTO1", texto: "Foto", autorJid: "5547900000011@s.whatsapp.net" } });
    // Com legenda, a legenda; resposta a texto (a Evolution também já troca o citado por conversation).
    expect(evolution({ conversation: "Ok" }, { stanzaId: "FOTO2", quotedMessage: { imageMessage: { caption: "Bomba nova" } } })[0]).toMatchObject({ citada: { id: "FOTO2", texto: "Bomba nova" } });
    expect(evolution({ conversation: "Sim" }, { stanzaId: "TXT1", quotedMessage: { conversation: "Vamos?" } })[0]).toMatchObject({ citada: { id: "TXT1", texto: "Vamos?" } });
    // Marcações no grupo (o "@<lid>" do texto) e encaminhada: também por fora.
    const [g] = evolution(
      { conversation: "@111222333444555 confere?" },
      { mentionedJid: ["111222333444555@lid"], isForwarded: true },
      { remoteJid: "120363000000000001@g.us", participant: "5547900000011@s.whatsapp.net" },
    );
    expect(g).toMatchObject({ mencoes: ["111222333444555@lid"], encaminhada: true, citada: null });
    // Foto respondendo: o contextInfo de dentro da imageMessage continua valendo (e vem antes do de fora).
    expect(evolution({ imageMessage: { caption: "Veja", contextInfo: { stanzaId: "IN1", quotedMessage: { conversation: "Manda foto" } } } }, { stanzaId: "FORA1" })[0]).toMatchObject({ citada: { id: "IN1", texto: "Manda foto" } });
  });

  it("resposta citada e encaminhada", () => {
    const [e] = upsert({ extendedTextMessage: { text: "Pode", contextInfo: { stanzaId: "M1", participant: "5547900000011@s.whatsapp.net", quotedMessage: { conversation: "Posso ir amanhã?" }, isForwarded: true } } });
    expect(e).toMatchObject({ tipo: "mensagem", texto: "Pode", citada: { id: "M1", texto: "Posso ir amanhã?", autorJid: "5547900000011@s.whatsapp.net" }, encaminhada: true });
    const [foto] = upsert({ conversation: "ok", extendedTextMessage: undefined, imageMessage: undefined, contextInfo: undefined });
    expect(foto).toMatchObject({ citada: null, encaminhada: false });
  });

  it("o que não se mostra não vira mensagem (a conversa não sobe); álbum, vídeo redondo e mensagem de empresa viram", () => {
    for (const nada of [
      { secretEncryptedMessage: { secretEncType: 2, encPayload: "x", encIv: "y" }, messageContextInfo: {} },
      { messageHistoryNotice: {}, messageContextInfo: {} },
      { albumMessage: { expectedImageCount: 3 } },
      { senderKeyDistributionMessage: {}, messageContextInfo: {} },
      { messageContextInfo: {} },
    ]) expect(upsert(nada)).toEqual([]);
    expect(upsert({ associatedChildMessage: { message: { imageMessage: { caption: "Obra" } } } })[0]).toMatchObject({ tipo: "mensagem", conteudo: "imagem", texto: "Obra" });
    expect(upsert({ ptvMessage: {} })[0]).toMatchObject({ conteudo: "video" });
    expect(upsert({ templateMessage: { hydratedTemplate: { hydratedContentText: "Seu pedido saiu" } } })[0]).toMatchObject({ conteudo: "texto", texto: "Seu pedido saiu" });
    expect(upsert({ interactiveMessage: { body: { text: "Escolha uma opção" } } })[0]).toMatchObject({ conteudo: "texto", texto: "Escolha uma opção" });
    // Sem texto nem opções, segue não mostrada.
    expect(upsert({ listMessage: { listType: 2 } })[0]).toMatchObject({ conteudo: "outro", texto: null });
    // Enquete é mensagem que se mostra (0099), com a pergunta.
    expect(upsert({ pollCreationMessage: { name: "Enquete" } })[0]).toMatchObject({ conteudo: "enquete", texto: "Enquete" });
  });

  it("mensagem de empresa: lista, botões, modelo e fluxo nativo com as opções; a resposta vira texto citando", () => {
    const det = (e: ReturnType<typeof upsert>[number] | undefined) => (e?.tipo === "mensagem" ? e.detalhe : undefined);
    // Lista (listMessage), como chega de um robô da API oficial, embrulhada na visualização única.
    const [lista] = upsert({
      viewOnceMessage: {
        message: {
          listMessage: {
            title: "Clínica Exemplo",
            description: "Escolha uma opção:",
            buttonText: "Ver menu",
            listType: 1,
            footerText: "Atendimento 24 h",
            sections: [
              { title: "Serviços", rows: [{ title: "Agendar exame", description: "Exames de rotina", rowId: "op_exame" }, { title: "Resultados", rowId: "op_resultado" }, { description: "sem título" }] },
              { title: "Outros", rows: [{ title: "Falar com atendente", rowId: "op_atendente" }] },
              { title: "Vazia", rows: [] },
            ],
          },
        },
      },
    });
    expect(lista).toMatchObject({ conteudo: "texto", texto: "Escolha uma opção:" });
    expect(det(lista)?.empresa).toEqual({
      formato: "lista",
      titulo: "Clínica Exemplo",
      rodape: "Atendimento 24 h",
      lista: {
        botao: "Ver menu",
        secoes: [
          { titulo: "Serviços", linhas: [{ texto: "Agendar exame", id: "op_exame", descricao: "Exames de rotina" }, { texto: "Resultados", id: "op_resultado" }] },
          { titulo: "Outros", linhas: [{ texto: "Falar com atendente", id: "op_atendente" }] },
        ],
      },
    });
    // Botões (buttonsMessage): sem corpo, o título é o texto (sem repetir).
    const [botoes] = upsert({ buttonsMessage: { text: "Confirma a consulta?", headerType: 2, buttons: [{ buttonId: "sim", buttonText: { displayText: "Sim" }, type: 1 }, { buttonId: "nao", buttonText: { displayText: "Não" }, type: 1 }] } });
    expect(botoes).toMatchObject({ texto: "Confirma a consulta?", detalhe: { empresa: { formato: "botoes", botoes: [{ texto: "Sim", acao: "responder", valor: "sim" }, { texto: "Não", acao: "responder", valor: "nao" }] } } });
    expect(det(botoes)?.empresa?.titulo).toBeUndefined();
    // Modelo: resposta rápida com a posição, link só http(s), telefone.
    const [modelo] = upsert({
      templateMessage: {
        hydratedTemplate: {
          hydratedContentText: "Seu exame está pronto",
          hydratedButtons: [
            { index: 0, quickReplyButton: { displayText: "Ver horários", id: "horarios" } },
            { index: 1, urlButton: { displayText: "Abrir portal", url: "https://exemplo.example/portal" } },
            { index: 2, urlButton: { displayText: "Perigoso", url: "javascript:alert(1)" } },
            { index: 3, callButton: { displayText: "Ligar", phoneNumber: "+55 47 3000-0000" } },
          ],
        },
      },
    });
    expect(det(modelo)?.empresa?.botoes).toEqual([
      { texto: "Ver horários", acao: "responder", indice: 0, valor: "horarios" },
      { texto: "Abrir portal", acao: "link", valor: "https://exemplo.example/portal" },
      { texto: "Perigoso", acao: "celular" },
      { texto: "Ligar", acao: "ligar", valor: "+55 47 3000-0000" },
    ]);
    // Fluxo nativo (interactiveMessage): resposta rápida, copiar, lista (single_select) e o que só o celular faz.
    const [fluxo] = upsert({
      interactiveMessage: {
        header: { title: "Pedido 123" },
        body: { text: "Como prefere seguir?" },
        footer: { text: "Loja Exemplo" },
        nativeFlowMessage: {
          buttons: [
            { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: "Rastrear", id: "rastrear" }) },
            { name: "cta_copy", buttonParamsJson: JSON.stringify({ display_text: "Copiar código", copy_code: "ABC123" }) },
            { name: "single_select", buttonParamsJson: JSON.stringify({ title: "Mais opções", sections: [{ title: "Pedido", rows: [{ header: "", title: "Trocar", description: "Troca em 7 dias", id: "trocar" }] }] }) },
            { name: "galaxy_message", buttonParamsJson: JSON.stringify({ flow_cta: "Preencher formulário" }) },
            { name: "quick_reply", buttonParamsJson: "{quebrado" },
          ],
        },
      },
    });
    expect(fluxo).toMatchObject({ texto: "Como prefere seguir?" });
    expect(det(fluxo)?.empresa).toEqual({
      formato: "fluxo",
      titulo: "Pedido 123",
      rodape: "Loja Exemplo",
      botoes: [
        { texto: "Rastrear", acao: "responder", valor: "rastrear" },
        { texto: "Copiar código", acao: "copiar", valor: "ABC123" },
        { texto: "Preencher formulário", acao: "celular" },
      ],
      lista: { botao: "Mais opções", secoes: [{ titulo: "Pedido", linhas: [{ texto: "Trocar", id: "trocar", descricao: "Troca em 7 dias" }] }] },
    });
    // A opção tocada (no celular ou pelo Omni): o texto dela, citando a mensagem da empresa.
    const citando = { stanzaId: "MENU1", participant: "5547900000099@s.whatsapp.net", quotedMessage: { listMessage: { description: "Escolha uma opção:", sections: [] } } };
    const [respLista] = upsert({ listResponseMessage: { title: "Agendar exame", listType: 1, singleSelectReply: { selectedRowId: "op_exame" }, contextInfo: citando } }, { fromMe: true });
    expect(respLista).toMatchObject({ conteudo: "texto", texto: "Agendar exame", deMim: true, citada: { id: "MENU1", texto: "Escolha uma opção:" } });
    expect(upsert({ buttonsResponseMessage: { selectedButtonId: "sim", selectedDisplayText: "Sim", type: 1 } })[0]).toMatchObject({ conteudo: "texto", texto: "Sim" });
    expect(upsert({ templateButtonReplyMessage: { selectedId: "horarios", selectedDisplayText: "Ver horários", selectedIndex: 0 } })[0]).toMatchObject({ texto: "Ver horários" });
    expect(upsert({ interactiveResponseMessage: { nativeFlowResponseMessage: { name: "quick_reply", paramsJson: JSON.stringify({ id: "rastrear" }) } } })[0]).toMatchObject({ texto: "rastrear" });
    expect(upsert({ listResponseMessage: {} })[0]).toMatchObject({ conteudo: "outro" });
  });

  it("resposta da Meta AI encaminhada: o texto no formato do WhatsApp e as fontes citadas", () => {
    const fonte = (url: string, site = "exemplo.com", titulo = "Ficha do navio") => ({ source_type: "THIRD_PARTY", source_display_name: site, source_subtitle: titulo, source_url: url });
    const unificada = (metadatas: unknown[]) => ({
      data: Buffer.from(JSON.stringify({ response_id: "r1", sections: [{ view_model: { primitive: { text: "…", inline_entities: metadatas.map((metadata, i) => ({ key: `IE_${i}`, metadata })) } } }] })).toString("base64"),
    });
    const resposta = (submessages: unknown[], metadatas: unknown[] = []) => ({
      messageContextInfo: { botMetadata: {}, messageSecret: "x" },
      botForwardedMessage: { message: { richResponseMessage: { contextInfo: { isForwarded: true, forwardOrigin: 4, mentionedJid: [] }, messageType: 1, submessages, unifiedResponse: unificada(metadatas) } } },
    });
    const [e] = upsert(
      resposta(
        [{ messageType: 2, messageText: "## Resumo\nEssa é a **Balsa Azul**, de *apoio*.\n\n* **Ano:** 2014\n- Preço: ~~10~~ 12\n\nVeja [a ficha](https://exemplo.com/a)." }],
        [
          { reference_url: "https://exemplo.com/a", reference_title: "exemplo.com +1", sources: [fonte("https://exemplo.com/a"), fonte("https://outro.com/b.pdf", "outro.com", "Catálogo")] },
          { reference_url: "https://exemplo.com/a", sources: [fonte("https://exemplo.com/a")] },
          { reference_url: "https://so-a-referencia.com/", reference_title: "Só a referência", reference_display_name: "so-a-referencia.com" },
          { sources: [fonte("javascript:alert(1)")] },
        ],
      ),
      { remoteJid: "120363000000000001@g.us", participant: "5547900000011@s.whatsapp.net" },
    );
    expect(e).toMatchObject({
      tipo: "mensagem",
      conteudo: "texto",
      encaminhada: true,
      texto: "*Resumo*\nEssa é a *Balsa Azul*, de _apoio_.\n\n- *Ano:* 2014\n- Preço: ~10~ 12\n\nVeja a ficha (https://exemplo.com/a).",
      detalhe: {
        metaAi: {
          fontes: [
            { titulo: "Ficha do navio", site: "exemplo.com", url: "https://exemplo.com/a" },
            { titulo: "Catálogo", site: "outro.com", url: "https://outro.com/b.pdf" },
            { titulo: "Só a referência", site: "so-a-referencia.com", url: "https://so-a-referencia.com/" },
          ],
        },
      },
    });
    // Tabela e código em markdown, fórmula em texto; imagem e mapa viram um aviso só.
    expect(
      upsert(
        resposta([
          { messageType: 4, tableMetadata: { title: "Filtros", rows: [{ items: ["Modelo", "Vazão"], isHeading: true }, { items: ["**A1**", "10"] }] } },
          { messageType: 5, codeMetadata: { codeLanguage: "js", codeBlocks: [{ codeContent: "const a = " }, { codeContent: "2 ** 3 ** 1;\n" }] } },
          { messageType: 8, latexMetadata: { text: "v = d / t" } },
          { messageType: 1, gridImageMetadata: { imageUrls: [] } },
          { messageType: 7, mapMetadata: { centerLatitude: 1 } },
        ]),
      )[0],
    ).toMatchObject({ conteudo: "texto", texto: "*Filtros*\n| Modelo | Vazão |\n| --- | --- |\n| *A1* | 10 |\n\n```js\nconst a = 2 ** 3 ** 1;\n```\n\nv = d / t\n\n[Imagem, mapa ou vídeo: veja no celular]", detalhe: { metaAi: {} } });
    // Muitas fontes com endereço comprido: o detalhe cabe no limite do banco (4096 bytes, 0097).
    const muitas = Array.from({ length: 40 }, (_, i) => ({ sources: [fonte(`https://exemplo.com/${i}?q=${"á".repeat(300)}`, "exemplo.com", "Título comprido ".repeat(20))] }));
    const [cheia] = upsert(resposta([{ messageText: "Texto" }], muitas));
    const detalhe = cheia?.tipo === "mensagem" ? cheia.detalhe : null;
    expect(detalhe?.metaAi?.fontes?.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(JSON.stringify(detalhe, null, 1))).toBeLessThanOrEqual(4096);
    // Escrita aos poucos na própria conversa: cada pedaço chega como edição.
    expect(upsert({ protocolMessage: { key: { id: "IA1" }, type: 14, editedMessage: { richResponseMessage: { submessages: [{ messageText: "Pronto, **achei**" }] } } } })[0]).toMatchObject({ tipo: "edicao", id: "IA1", texto: "Pronto, *achei*" });
    // Citada numa resposta: o texto dela. Fontes que não abrem não atrapalham o texto.
    expect(upsert({ extendedTextMessage: { text: "Boa", contextInfo: { stanzaId: "IA2", quotedMessage: { botForwardedMessage: { message: { richResponseMessage: { submessages: [{ messageText: "É a Balsa Azul" }], unifiedResponse: { data: "não é json" } } } } } } } })[0]).toMatchObject({ texto: "Boa", citada: { id: "IA2", texto: "É a Balsa Azul" } });
    // Sem nada que se mostre, segue não mostrada.
    expect(upsert(resposta([]))[0]).toMatchObject({ conteudo: "outro", texto: null });
  });

  it("marcações no grupo: os JIDs de mentionedJid, sem repetir e só de pessoa", () => {
    const [e] = upsert(
      { extendedTextMessage: { text: "@222222222222222 e @5547900000012, olhem", contextInfo: { mentionedJid: ["222222222222222@lid", "5547900000012@s.whatsapp.net", "222222222222222@lid", "120363000000000001@g.us", 7] } } },
      { remoteJid: "120363000000000001@g.us", participant: "5547900000011@s.whatsapp.net" },
    );
    expect(e).toMatchObject({ tipo: "mensagem", mencoes: ["222222222222222@lid", "5547900000012@s.whatsapp.net"] });
  });

  it("reação (e tirar a reação), num grupo com o participante", () => {
    const grupo = { remoteJid: "120363000000000001@g.us", participant: "5547900000011@s.whatsapp.net" };
    expect(upsert({ reactionMessage: { key: { id: "M1" }, text: "👍" } }, grupo)).toEqual([
      expect.objectContaining({ tipo: "reacao", chatJid: "120363000000000001@g.us", alvoId: "M1", emoji: "👍", autorJid: "5547900000011@s.whatsapp.net", deMim: false }),
    ]);
    expect(upsert({ reactionMessage: { key: { id: "M1" }, text: "" } }, grupo)[0]).toMatchObject({ tipo: "reacao", emoji: "" });
  });

  it("apagada e editada (na mensagem de protocolo e nos eventos à parte da Evolution) e fixada", () => {
    expect(upsert({ protocolMessage: { key: { id: "M1" }, type: "REVOKE" } })[0]).toMatchObject({ tipo: "apagada", id: "M1", chatJid: "5547900000078@s.whatsapp.net" });
    expect(upsert({ protocolMessage: { key: { id: "M1" }, type: 14, editedMessage: { conversation: "Corrigido" } } })[0]).toMatchObject({ tipo: "edicao", id: "M1", texto: "Corrigido" });
    expect(lerEventoWebhook({ event: "MESSAGES_DELETE", instance: "omni-teste01", data: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: true, id: "M9" } })).toEqual([
      { tipo: "apagada", instancia: "omni-teste01", chatJid: "5547900000078@s.whatsapp.net", lid: null, id: "M9" },
    ]);
    expect(
      lerEventoWebhook({ event: "messages.edited", instance: "omni-teste01", data: { key: { remoteJid: "120363000000000001@g.us", fromMe: false, id: "M3" }, type: 14, editedMessage: { extendedTextMessage: { text: "Novo" } } } }),
    ).toEqual([expect.objectContaining({ tipo: "edicao", chatJid: "120363000000000001@g.us", id: "M3", texto: "Novo" })]);
    expect(upsert({ pinInChatMessage: { key: { id: "M1" }, type: 1 } })[0]).toMatchObject({ tipo: "fixada", id: "M1", fixar: true });
    expect(upsert({ pinInChatMessage: { key: { id: "M1" }, type: 2 } })[0]).toMatchObject({ tipo: "fixada", fixar: false });
  });
});

describe("ponte de ações", () => {
  it("manda o token e a ação; devolve só os contatos válidos; erro com o código da ponte", async () => {
    const pedidos: Array<{ url: string; corpo: unknown; auth: string | null }> = [];
    const respostas = [
      { status: 200, corpo: { contatos: [{ jid: "5547900000011@s.whatsapp.net", lid: null, telefone: "5547900000011@s.whatsapp.net", nome: "Ana" }, { jid: "x", nome: "" }] } },
      { status: 409, corpo: { erro: "linha_indisponivel" } },
    ];
    const f = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, corpo: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      const r = respostas.shift()!;
      return new Response(JSON.stringify(r.corpo), { status: r.status });
    }) as unknown as typeof fetch;
    const p = new PonteDeAcoes({ url: "http://evolution:8099", token: "t".repeat(40), fetch: f });
    expect((await p.contatos("5547900000001")).contatos).toEqual([{ jid: "5547900000011@s.whatsapp.net", lid: null, telefone: "5547900000011@s.whatsapp.net", nome: "Ana" }]);
    expect(pedidos[0]).toEqual({ url: "http://evolution:8099/v1/acoes", corpo: { telefone: "5547900000001", acao: "contatos", recarregar: false }, auth: `Bearer ${"t".repeat(40)}` });
    await expect(p.salvarContato("5547900000001", "5547900000011@s.whatsapp.net", "Ana")).rejects.toMatchObject({ status: 409, code: "linha_indisponivel" });
    expect(() => new PonteDeAcoes({ url: "https://evolution:8099", token: "t".repeat(40) })).toThrow();
  });

  it("figurinhas com som (18/12/2026): a favorita traz o som, o envio leva os dois e a conversão volta em bytes", async () => {
    const pedidos: unknown[] = [];
    const b64 = (t: string) => Buffer.from(t).toString("base64");
    const respostas: unknown[] = [
      { figurinhas: [{ id: "AAAA", mimetype: "image/webp", animada: false, som: true }, { id: "BBBB", mimetype: "image/webp", animada: false }] },
      { mimetype: "image/webp", base64: b64("webp"), som: { mimetype: "audio/ogg; codecs=opus", base64: b64("OggS"), segundos: 4 } },
      { id: "3EB0SOM", jid: "5547900000011@s.whatsapp.net" },
      { imagem: b64("RIFFanim"), som: b64("OggS"), segundos: 8 },
    ];
    const f = (async (_url: string, init: RequestInit) => {
      pedidos.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(respostas.shift()), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new PonteDeAcoes({ url: "http://evolution:8099", token: "t".repeat(40), fetch: f });
    expect(await p.figurinhas("5547900000001")).toEqual([
      { id: "AAAA", mimetype: "image/webp", animada: false, som: true },
      { id: "BBBB", mimetype: "image/webp", animada: false, som: false },
    ]);
    const fav = await p.figurinha("5547900000001", "AAAA");
    expect([fav.conteudo.toString(), fav.som?.conteudo.toString(), fav.som?.segundos]).toEqual(["webp", "OggS", 4]);
    expect(await p.enviarFigurinhaComSom("5547900000001", "5547900000011@s.whatsapp.net", { imagem: Buffer.from("webp"), som: Buffer.from("OggS"), segundos: 4, expiracao: 86400 })).toEqual({ id: "3EB0SOM", jid: "5547900000011@s.whatsapp.net" });
    expect(pedidos[2]).toEqual({ telefone: "5547900000001", acao: "figurinha-com-som", jid: "5547900000011@s.whatsapp.net", base64: b64("webp"), som: { base64: b64("OggS"), segundos: 4 }, expiracao: 86400 });
    const pronta = await p.prepararFigurinha(Buffer.from("mp4"), { video: true });
    expect([pronta.imagem?.toString(), pronta.som?.toString(), pronta.segundos]).toEqual(["RIFFanim", "OggS", 8]);
    expect(pedidos[3]).toEqual({ acao: "preparar-figurinha", base64: b64("mp4"), video: true });
  });
});

describe("grupos pela Evolution (como no WhatsApp Web)", () => {
  const G = "120363000000000001@g.us";
  const q = `?groupJid=${encodeURIComponent(G)}`;
  it("dados do grupo: nome, descrição, foto, admins e configurações", async () => {
    const { c } = evolution({
      [`GET group/findGroupInfos/omni-abc123${q}`]: [
        {
          status: 200,
          body: {
            subject: " Missão 5851 ",
            desc: "Obra no cais",
            pictureUrl: "https://pps.whatsapp.net/x.jpg",
            owner: "5547900000001@s.whatsapp.net",
            creation: 1764100000,
            restrict: true,
            announce: false,
            participants: [
              { id: "5547900000001@s.whatsapp.net", admin: "superadmin" },
              { id: "222222222222222@lid", phoneNumber: "5547900000011@s.whatsapp.net", admin: "admin" },
              { id: "5547900000012@s.whatsapp.net", admin: null },
            ],
          },
        },
      ],
    });
    const d = await c.dadosDoGrupo("omni-abc123", G);
    expect(d).toMatchObject({ nome: "Missão 5851", descricao: "Obra no cais", soAdminsEditam: true, soAdminsEnviam: false });
    expect(d?.participantes).toEqual([
      { jid: "5547900000001@s.whatsapp.net", telefone: "5547900000001", admin: "dono" },
      { jid: "222222222222222@lid", telefone: "5547900000011", admin: "admin" },
      { jid: "5547900000012@s.whatsapp.net", telefone: "5547900000012", admin: null },
    ]);
  });

  it("editar, participantes, link, sair e criar: rotas e corpos; recusa grupo e participantes inválidos", async () => {
    const { c, chamadas } = evolution({
      [`POST group/updateGroupSubject/omni-abc123${q}`]: [{ status: 201, body: {} }],
      [`POST group/updateGroupDescription/omni-abc123${q}`]: [{ status: 201, body: {} }],
      [`POST group/updateGroupPicture/omni-abc123${q}`]: [{ status: 201, body: {} }],
      [`POST group/updateParticipant/omni-abc123${q}`]: [{ status: 201, body: {} }],
      [`GET group/inviteCode/omni-abc123${q}`]: [{ status: 200, body: { inviteUrl: "https://chat.whatsapp.com/AbCdEfGhIjKl", inviteCode: "AbCdEfGhIjKl" } }],
      [`DELETE group/leaveGroup/omni-abc123${q}`]: [{ status: 200, body: {} }],
      ["POST group/create/omni-abc123"]: [{ status: 201, body: { id: G, subject: "Novo" } }],
    });
    await c.mudarNomeDoGrupo("omni-abc123", G, "  Missão 5851 - Cais ");
    await c.mudarDescricaoDoGrupo("omni-abc123", G, "Nova descrição");
    await c.mudarFotoDoGrupo("omni-abc123", G, Buffer.from("jpeg"));
    await c.participantesDoGrupo("omni-abc123", G, "add", ["5547900000013", "x@broadcast"]);
    expect(await c.linkDoGrupo("omni-abc123", G)).toBe("https://chat.whatsapp.com/AbCdEfGhIjKl");
    await c.sairDoGrupo("omni-abc123", G);
    expect(await c.criarGrupo("omni-abc123", "Novo", ["5547900000013", "abc"], "Descrição")).toBe(G);
    expect(chamadas.map((x) => x.body)).toEqual([
      { subject: "Missão 5851 - Cais" },
      { description: "Nova descrição" },
      { image: Buffer.from("jpeg").toString("base64") },
      { action: "add", participants: ["5547900000013"] },
      null,
      null,
      { subject: "Novo", participants: ["5547900000013"], description: "Descrição" },
    ]);
    await expect(c.mudarNomeDoGrupo("omni-abc123", "5547900000013@s.whatsapp.net", "x")).rejects.toMatchObject({ code: "destino_invalido" });
    await expect(c.participantesDoGrupo("omni-abc123", G, "remove", ["abc"])).rejects.toMatchObject({ code: "destino_invalido" });
  });
});

describe("meu perfil pela Evolution", () => {
  it("nome, recado, foto, tirar foto e perfil comercial", async () => {
    const { c, chamadas } = evolution({
      "POST chat/updateProfileName/omni-abc123": [{ status: 201, body: {} }],
      "POST chat/updateProfileStatus/omni-abc123": [{ status: 201, body: {} }],
      "POST chat/updateProfilePicture/omni-abc123": [{ status: 201, body: {} }],
      "DELETE chat/removeProfilePicture/omni-abc123": [{ status: 200, body: {} }],
      "POST chat/fetchBusinessProfile/omni-abc123": [
        { status: 200, body: { isBusiness: true, description: "Filtragem", address: "Itajaí", email: "c@exemplo.invalid", category: "Serviços", website: ["https://exemplo.invalid"] } },
        { status: 200, body: { isBusiness: false } },
      ],
    });
    await c.mudarMeuNome("omni-abc123", " Equipe ");
    await c.mudarMeuRecado("omni-abc123", "Em campo");
    await c.mudarMinhaFoto("omni-abc123", Buffer.from("jpeg"));
    await c.tirarMinhaFoto("omni-abc123");
    expect(await c.perfilComercial("omni-abc123", "5547900000001")).toEqual({ descricao: "Filtragem", endereco: "Itajaí", email: "c@exemplo.invalid", categoria: "Serviços", sites: ["https://exemplo.invalid"] });
    expect(await c.perfilComercial("omni-abc123", "5547900000001")).toBeNull();
    expect(chamadas.slice(0, 3).map((x) => x.body)).toEqual([{ name: "Equipe" }, { status: "Em campo" }, { picture: Buffer.from("jpeg").toString("base64") }]);
    await expect(c.mudarMeuNome("omni-abc123", "x".repeat(26))).rejects.toMatchObject({ code: "texto_invalido" });
  });
});


describe("duração dos áudios (tempo total antes do play, 02/12/2026)", () => {
  const audio = (id: string, message: Record<string, unknown>) =>
    lerEventoWebhook({ event: "messages.upsert", instance: "omni-abc123", data: { key: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: false, id }, pushName: "Bruno", message, messageTimestamp: 1793000000 } })[0];

  it("o webhook e o histórico guardam a duração que o WhatsApp manda no áudio (também em temporária)", () => {
    expect(audio("A1", { audioMessage: { seconds: 12, ptt: true, mimetype: "audio/ogg; codecs=opus" } })).toMatchObject({ tipo: "mensagem", conteudo: "audio", detalhe: { segundos: 12 } });
    expect(audio("A2", { ephemeralMessage: { message: { audioMessage: { seconds: 7 } } } })).toMatchObject({ detalhe: { segundos: 7 } });
    for (const seconds of [0, -3, 1.5, "doze", null, 100_000]) {
      const ev = audio("A3", { audioMessage: { seconds } }) as { conteudo?: string; detalhe?: unknown };
      expect([ev.conteudo, ev.detalhe ?? null], String(seconds)).toEqual(["audio", null]);
    }
    const historico = lerMensagemEvolution("omni-abc123", { key: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: true, id: "A4" }, message: { audioMessage: { seconds: 65 } }, messageTimestamp: 1793000000 });
    expect(historico).toMatchObject({ conteudo: "audio", detalhe: { segundos: 65 } });
  });

  it("áudios de antes: só os áudios da conversa, pelo endereço e pelo @lid, página a página, sem baixar arquivo", async () => {
    const { c, chamadas } = evolution({
      "POST chat/findMessages/omni-abc123": [
        { status: 200, body: { messages: { total: 3, pages: 2, records: [{ key: { id: "A1" }, message: { audioMessage: { seconds: 12 } } }, { key: { id: "A2" }, message: { ephemeralMessage: { message: { audioMessage: { seconds: 3 } } } } }] } } },
        { status: 200, body: { messages: { total: 3, pages: 2, records: [{ key: { id: "A3" }, message: { audioMessage: {} } }, { key: { id: "A5" }, message: null }] } } },
        { status: 200, body: { messages: { total: 1, pages: 1, records: [{ key: { id: "A4" }, message: { audioMessage: { seconds: 61 } } }] } } },
      ],
    });
    const r = await c.duracoesDosAudios("omni-abc123", ["5547900000078@s.whatsapp.net", "123456789012@lid"]);
    expect(Object.fromEntries(r)).toEqual({ A1: 12, A2: 3, A4: 61 });
    const corpo = (jid: string, page: number) => ({ where: { key: { remoteJid: jid, remoteJidAlt: jid }, messageType: "audioMessage" }, page, offset: 200 });
    expect(chamadas.map((x) => x.body)).toEqual([corpo("5547900000078@s.whatsapp.net", 1), corpo("5547900000078@s.whatsapp.net", 2), corpo("123456789012@lid", 1)]);
    expect(chamadas.some((x) => x.rota.startsWith("chat/getBase64"))).toBe(false);
  });

  it("para no limite de páginas e avisa quando a Evolution falha", async () => {
    const pagina = { status: 200, body: { messages: { total: 9999, pages: 50, records: [] } } };
    const { c, chamadas } = evolution({ "POST chat/findMessages/omni-abc123": [pagina, pagina, pagina] });
    await c.duracoesDosAudios("omni-abc123", ["5547900000078@s.whatsapp.net"], 2);
    expect(chamadas).toHaveLength(2);
    const falha = evolution({ "POST chat/findMessages/omni-abc123": [{ status: 500, body: {} }] });
    await expect(falha.c.duracoesDosAudios("omni-abc123", ["5547900000078@s.whatsapp.net"])).rejects.toBeInstanceOf(WhatsAppError);
  });

  it("figurinhas das mensagens (08/12/2026): só o tipo figurinha, página a página, com o SHA-256 do arquivo e sem baixar nada", async () => {
    const sha = (n: number) => Buffer.alloc(32, n).toString("base64");
    const { c, chamadas } = evolution({
      "POST chat/findMessages/omni-abc123": [
        {
          status: 200,
          body: {
            messages: {
              total: 4,
              pages: 2,
              records: [
                { key: { id: "3EB0F1", fromMe: true }, messageTimestamp: 1793000000, message: { stickerMessage: { fileSha256: sha(1), mimetype: "image/webp", audioMessage: { directPath: "/v/som" } } } },
                // A Evolution pode guardar os bytes como objeto ({ 0: …, 1: … }).
                { key: { id: "3EB0F2", fromMe: false }, messageTimestamp: "1792000000", message: { stickerMessage: { fileSha256: { ...Buffer.alloc(32, 2) }, isLottie: true } } },
                { key: { id: "3EB0F3" }, messageTimestamp: 1791000000, message: { stickerMessage: {} } },
              ],
            },
          },
        },
        { status: 200, body: { messages: { total: 4, pages: 2, records: [{ key: { id: "id inválido!" }, messageTimestamp: 1, message: { stickerMessage: { fileSha256: sha(4) } } }] } } },
      ],
    });
    const r = await c.figurinhasDasMensagens("omni-abc123");
    expect(r).toEqual([
      { waId: "3EB0F1", deMim: true, em: new Date(1793000000 * 1000), sha256: sha(1), lottie: false, som: true },
      { waId: "3EB0F2", deMim: false, em: new Date(1792000000 * 1000), sha256: sha(2), lottie: true, som: false },
    ]);
    expect(chamadas.map((x) => x.body)).toEqual([1, 2].map((page) => ({ where: { messageType: "stickerMessage" }, page, offset: 200 })));
    const falha = evolution({ "POST chat/findMessages/omni-abc123": [{ status: 500, body: {} }] });
    await expect(falha.c.figurinhasDasMensagens("omni-abc123")).rejects.toBeInstanceOf(WhatsAppError);
  });
});

describe("corte de texto sem partir emoji (03/12/2026)", () => {
  it("não deixa meio emoji no fim, tira o nulo e troca a metade solta", () => {
    const longo = "a".repeat(299) + "😀b";
    expect(cortarTexto(longo, 300)).toBe("a".repeat(299));
    expect(cortarTexto(longo, 301)).toBe("a".repeat(299) + "😀");
    expect(cortarTexto("ok\u0000!", 10)).toBe("ok!");
    expect(cortarTexto("x\ud83d", 10)).toBe("x�");
    expect(cortarTexto("\ude00y", 10)).toBe("�y");
    expect(cortarTexto("👍", 16)).toBe("👍");
  });

  it("a citação com emoji no corte vira JSON que o Postgres aceita (o lote do worker falhava com 22P02)", () => {
    const [r] = lerEventoWebhook({
      event: "messages.upsert",
      instance: "omni-teste01",
      data: {
        key: { remoteJid: "5547900000078@s.whatsapp.net", fromMe: false, id: "M9" },
        pushName: "Bruno",
        message: { conversation: "Certo" },
        contextInfo: { stanzaId: "Q1", quotedMessage: { conversation: "b".repeat(299) + "🔧 depois" } },
        messageTimestamp: 1764100000,
      },
    });
    const texto = (r as { citada: { texto: string } }).citada.texto;
    expect(texto).toBe("b".repeat(299));
    expect(JSON.stringify(texto)).not.toMatch(/\\ud[89a-f]/i);
  });
});
