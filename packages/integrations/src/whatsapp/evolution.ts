import { z } from "zod";

import { segundosDoAudio } from "./duracao-audio.ts";
import { WhatsAppError, type ChaveDaMensagem, type ConfigWebhook, type EstadoConexao, type FigurinhaNaMensagem, type ProdutoDoCatalogo, type WhatsApp } from "./tipos.ts";

/**
 * Evolution API 2.3.7 (Baileys, pareamento por QR code) — a Evolution própria
 * do Omni (deploy/evolution), nunca a do Prisma. A chave geral só existe no
 * servidor do Omni; nunca vai para o navegador, para erros ou para log.
 * Respostas conferidas em 05/11/2026 contra a Evolution local.
 */

/** Nome da instância no provedor: gerado pelo Omni, nunca digitado. */
export const INSTANCIA_VALIDA = /^omni-[a-z0-9]{6,32}$/;

/** Eventos que o Omni recebe pelo webhook (um endereço só, sem base64 de mídia). */
// GROUP_UPDATE (23/12/2026): é o nome que a Evolution aceita; ela só o manda com o patch-nome-do-grupo da imagem.
// GROUPS_UPSERT (30/12/2026): este número entrou num grupo.
export const EVENTOS_WEBHOOK = ["MESSAGES_UPSERT", "SEND_MESSAGE", "MESSAGES_UPDATE", "MESSAGES_DELETE", "MESSAGES_EDITED", "CONNECTION_UPDATE", "PRESENCE_UPDATE", "GROUP_UPDATE", "GROUPS_UPSERT"] as const;

/**
 * Configurações de cada número: não fica "online" nem marca como lido por conta própria.
 * Pede o histórico completo no pareamento: ele fica só na Evolution e o Omni importa
 * apenas os grupos escolhidos (os demais são apagados de lá depois da importação).
 *
 * readStatus ligado (07/12/2026): na Evolution 2.3.7 é ele que deixa o Baileys receber o
 * status@broadcast (`shouldIgnoreJid` descarta todo JID de broadcast com ele desligado) — sem
 * isso nenhum status chegava ao Omni. A leitura automática que o nome sugere fica desligada
 * na imagem do Omni (deploy/evolution/patch-status.mjs): só ver no Omni marca como visto.
 */
export const CONFIG_NUMERO = {
  rejectCall: false,
  msgCall: "",
  groupsIgnore: false,
  alwaysOnline: false,
  readMessages: false,
  readStatus: true,
  syncFullHistory: true,
} as const;

/** Os campos de CONFIG_NUMERO que a Evolution devolve em settings/find. */
const CAMPOS_CONFERIDOS = ["rejectCall", "groupsIgnore", "alwaysOnline", "readMessages", "readStatus", "syncFullHistory"] as const;

/** Cabeçalho com o segredo que o webhook do Omni confere. */
export const CABECALHO_WEBHOOK = "x-omni-webhook-key";

export type EvolutionOptions = { url: string; chave: string; fetch?: typeof fetch; timeoutMs?: number };

const ESTADOS: Record<string, EstadoConexao> = { open: "conectado", connecting: "conectando", close: "desconectado" };

/** "5547999999999@s.whatsapp.net" → "5547999999999". */
export const telefoneDoJid = (jid: string | null | undefined) => (jid ? (jid.match(/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1] ?? null) : null);

/** Destino aceito: número com DDI (só dígitos) ou JID de pessoa/grupo. */
const DESTINO = /^(\d{10,15}|\d{8,15}@s\.whatsapp\.net|[\d-]{6,40}@g\.us)$/;
const GRUPO = /^[\d-]{6,40}@g\.us$/;
/** O que o chat/updateMessage da Evolution edita (texto e legenda de foto ou vídeo). */
const TIPOS_EDITAVEIS = new Set(["conversation", "extendedTextMessage", "imageMessage", "videoMessage"]);
/** Tempo limite da chamada e, se houver, o sinal de quem pediu (o navegador que desistiu). */
const comPrazo = (ms: number, sinal?: AbortSignal) => (sinal ? AbortSignal.any([AbortSignal.timeout(ms), sinal]) : AbortSignal.timeout(ms));

const chaveEvolution = (c: ChaveDaMensagem) => ({ remoteJid: c.remoteJid, fromMe: c.fromMe, id: c.id, ...(c.participant ? { participant: c.participant } : {}) });

export class EvolutionClient implements WhatsApp {
  private readonly base: string;

  constructor(private readonly o: EvolutionOptions) {
    if (!o.chave || o.chave.length < 32) throw new Error("Chave da Evolution inválida");
    const u = new URL(o.url);
    if (!["http:", "https:"].includes(u.protocol)) throw new Error("Endereço da Evolution inválido");
    this.base = o.url.replace(/\/+$/, "");
  }

  private async chamar(
    metodo: "GET" | "POST" | "DELETE",
    rota: string,
    instancia: string | null,
    corpo?: unknown,
    opcoes: { consulta?: Record<string, string>; timeoutMs?: number; sinal?: AbortSignal } = {},
  ): Promise<{ status: number; dados: unknown }> {
    if (instancia !== null && !INSTANCIA_VALIDA.test(instancia)) throw new WhatsAppError("Número do WhatsApp inválido", 400, "instancia_invalida");
    const url = `${this.base}/${rota}${instancia ? `/${instancia}` : ""}${opcoes.consulta ? `?${new URLSearchParams(opcoes.consulta)}` : ""}`;
    let r: Response;
    try {
      r = await (this.o.fetch ?? fetch)(url, {
        method: metodo,
        headers: { apikey: this.o.chave, ...(corpo ? { "Content-Type": "application/json" } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: comPrazo(opcoes.timeoutMs ?? this.o.timeoutMs ?? 15_000, opcoes.sinal),
        redirect: "error",
      });
    } catch (erro) {
      // Quem pediu desistiu (o navegador fechou a tela): não é falha da Evolution.
      if (opcoes.sinal?.aborted) throw new WhatsAppError("Pedido cancelado", 499, "cancelado");
      // Sem resposta no prazo (504) não é o mesmo que fora do ar (503, reiniciando no deploy): o pedido
      // preso é defeito e vira erro do sistema; a conexão recusada só se durar (server/falhas-passageiras.ts).
      if (erro instanceof Error && erro.name === "TimeoutError") throw new WhatsAppError("Evolution sem resposta no prazo", 504, "indisponivel");
      throw new WhatsAppError("Evolution fora do ar", 503, "indisponivel");
    }
    let texto: string;
    try {
      texto = await r.text();
    } catch (erro) {
      // A resposta começou e parou no meio ("terminated"): a Evolution recebeu o pedido, então não é o
      // mesmo que fora do ar (503) — repetir um envio poderia duplicar a mensagem.
      if (opcoes.sinal?.aborted) throw new WhatsAppError("Pedido cancelado", 499, "cancelado");
      if (erro instanceof Error && erro.name === "TimeoutError") throw new WhatsAppError("Evolution sem resposta no prazo", 504, "indisponivel");
      throw new WhatsAppError("Evolution interrompeu a resposta", 502, "interrompida");
    }
    let dados: unknown = null;
    try {
      dados = texto ? JSON.parse(texto) : null;
    } catch {
      dados = null;
    }
    return { status: r.status, dados };
  }

  private falha(rota: string, status: number): never {
    throw new WhatsAppError(`Evolution respondeu ${status} em ${rota}`, status, status === 401 ? "chave_recusada" : status === 404 ? "inexistente" : undefined);
  }

  async criarNumero(instancia: string, webhook: ConfigWebhook): Promise<void> {
    const r = await this.chamar("POST", "instance/create", null, { instanceName: instancia, integration: "WHATSAPP-BAILEYS", qrcode: false, ...CONFIG_NUMERO });
    // 403 = já existe (recriar depois de uma falha no meio): segue para configurar.
    if (r.status !== 201 && r.status !== 200 && r.status !== 403) this.falha("instance/create", r.status);
    await this.configurarNumero(instancia, webhook);
  }

  async configurarNumero(instancia: string, webhook: ConfigWebhook): Promise<void> {
    if (!webhook.segredo || webhook.segredo.length < 32) throw new WhatsAppError("Segredo do webhook inválido", 400);
    const s = await this.chamar("POST", "settings/set", instancia, CONFIG_NUMERO);
    if (s.status < 200 || s.status >= 300) this.falha("settings/set", s.status);
    await this.gravarWebhook(instancia, webhook);
  }

  /**
   * Garante que as configurações do número são as do Omni (número criado antes de uma mudança, como
   * o readStatus dos status): lê o que está gravado e só grava de novo se algo difere. Devolve se gravou.
   */
  async garantirConfiguracao(instancia: string): Promise<boolean> {
    const f = await this.chamar("GET", "settings/find", instancia);
    if (f.status < 200 || f.status >= 300) this.falha("settings/find", f.status);
    const atual = z.record(z.string(), z.unknown()).nullable().safeParse(f.dados);
    if (atual.success && atual.data && CAMPOS_CONFERIDOS.every((c) => atual.data![c] === CONFIG_NUMERO[c])) return false;
    const s = await this.chamar("POST", "settings/set", instancia, CONFIG_NUMERO);
    if (s.status < 200 || s.status >= 300) this.falha("settings/set", s.status);
    return true;
  }

  /**
   * Garante que o webhook do número tem todos os eventos que o Omni lê (número configurado antes de
   * um evento novo, como a presença): lê o que está gravado e só grava de novo se faltar algum.
   */
  async garantirEventosDoWebhook(instancia: string, webhook: ConfigWebhook): Promise<void> {
    if (!webhook.segredo || webhook.segredo.length < 32) throw new WhatsAppError("Segredo do webhook inválido", 400);
    const f = await this.chamar("GET", "webhook/find", instancia);
    const eventos = z.object({ enabled: z.boolean(), events: z.array(z.string()) }).loose().safeParse(f.dados);
    if (eventos.success && eventos.data.enabled && EVENTOS_WEBHOOK.every((e) => eventos.data.events.includes(e))) return;
    await this.gravarWebhook(instancia, webhook);
  }

  private async gravarWebhook(instancia: string, webhook: ConfigWebhook): Promise<void> {
    const w = await this.chamar("POST", "webhook/set", instancia, {
      webhook: { enabled: true, url: webhook.url, headers: { [CABECALHO_WEBHOOK]: webhook.segredo }, byEvents: false, base64: false, events: [...EVENTOS_WEBHOOK] },
    });
    if (w.status < 200 || w.status >= 300) this.falha("webhook/set", w.status);
    // Confere o que ficou gravado (a Evolution não tem escrita condicional).
    const f = await this.chamar("GET", "webhook/find", instancia);
    const gravado = z
      .object({ enabled: z.boolean(), url: z.string().nullable(), events: z.array(z.string()), webhookBase64: z.boolean(), headers: z.record(z.string(), z.unknown()).nullable().optional() })
      .safeParse(f.dados);
    if (
      !gravado.success ||
      !gravado.data.enabled ||
      gravado.data.url !== webhook.url ||
      gravado.data.webhookBase64 ||
      gravado.data.headers?.[CABECALHO_WEBHOOK] !== webhook.segredo ||
      !EVENTOS_WEBHOOK.every((e) => gravado.data.events.includes(e))
    ) {
      throw new WhatsAppError("Webhook não ficou configurado na Evolution", 502, "webhook_divergente");
    }
  }

  async qrCode(instancia: string) {
    const r = await this.chamar("GET", "instance/connect", instancia);
    if (r.status === 404) return { imagem: null, codigoPareamento: null, estado: "inexistente" as const };
    if (r.status !== 200) this.falha("instance/connect", r.status);
    const qr = z.object({ base64: z.string().optional(), pairingCode: z.string().nullable().optional() }).safeParse(r.dados);
    const imagem = qr.success && qr.data.base64?.startsWith("data:image/png;base64,") ? qr.data.base64 : null;
    if (imagem) return { imagem, codigoPareamento: qr.data?.pairingCode ?? null, estado: "conectando" as const };
    // Já conectado: a Evolution devolve o estado em vez do QR.
    return { imagem: null, codigoPareamento: null, estado: (await this.estado(instancia)).estado };
  }

  async estado(instancia: string) {
    const r = await this.chamar("GET", "instance/fetchInstances", null);
    if (r.status !== 200) this.falha("instance/fetchInstances", r.status);
    const lista = z
      .array(z.object({ name: z.string(), connectionStatus: z.string().nullable().optional(), ownerJid: z.string().nullable().optional(), profileName: z.string().nullable().optional() }).loose())
      .safeParse(r.dados);
    if (!lista.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    const i = lista.data.find((x) => x.name === instancia);
    if (!i) return { estado: "inexistente" as const, telefone: null, nomePerfil: null };
    return { estado: ESTADOS[i.connectionStatus ?? ""] ?? ("desconectado" as const), telefone: telefoneDoJid(i.ownerJid), nomePerfil: i.profileName ?? null };
  }

  async desconectar(instancia: string): Promise<void> {
    const r = await this.chamar("DELETE", "instance/logout", instancia);
    // 400/404: já estava desconectado.
    if (r.status !== 200 && r.status !== 400 && r.status !== 404) this.falha("instance/logout", r.status);
  }

  async remover(instancia: string): Promise<void> {
    const r = await this.chamar("DELETE", "instance/delete", instancia);
    if (r.status !== 200 && r.status !== 404) this.falha("instance/delete", r.status);
  }

  async enviarArquivo(instancia: string, para: string, arquivo: { conteudo: Buffer; mimetype: string; nome: string; legenda?: string; tipo?: "imagem" | "video" | "audio" | "documento" }) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!arquivo.conteudo.length || arquivo.conteudo.length > 16 * 1024 * 1024) throw new WhatsAppError("Arquivo vazio ou grande demais", 400, "arquivo_invalido");
    const prefixo = arquivo.mimetype.split("/")[0];
    const tipo = arquivo.tipo ?? (prefixo === "image" ? "imagem" : prefixo === "video" ? "video" : prefixo === "audio" ? "audio" : "documento");
    const mediatype = tipo === "imagem" ? "image" : tipo === "video" ? "video" : tipo === "audio" ? "audio" : "document";
    const r = await this.chamar(
      "POST",
      "message/sendMedia",
      instancia,
      {
        number: para,
        mediatype,
        mimetype: arquivo.mimetype,
        caption: arquivo.legenda ?? "",
        media: arquivo.conteudo.toString("base64"),
        fileName: arquivo.nome,
        delay: 0,
      },
      { timeoutMs: 120_000 },
    );
    if (r.status !== 200 && r.status !== 201) this.falha("message/sendMedia", r.status);
    const k = z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }) }).safeParse(r.dados);
    if (!k.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { id: k.data.key.id, jid: k.data.key.remoteJid };
  }

  async enviarAudio(instancia: string, para: string, audio: Buffer) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!audio.length || audio.length > 16 * 1024 * 1024) throw new WhatsAppError("Áudio vazio ou grande demais", 400, "arquivo_invalido");
    // encoding: a Evolution passa pelo ffmpeg e manda como mensagem de voz (ptt, audio/ogg; codecs=opus).
    const r = await this.chamar("POST", "message/sendWhatsAppAudio", instancia, { number: para, audio: audio.toString("base64"), encoding: true, delay: 0 }, { timeoutMs: 120_000 });
    if (r.status !== 200 && r.status !== 201) this.falha("message/sendWhatsAppAudio", r.status);
    const k = z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }) }).safeParse(r.dados);
    if (!k.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { id: k.data.key.id, jid: k.data.key.remoteJid };
  }

  async conversas(instancia: string) {
    const r = await this.chamar("POST", "chat/findChats", instancia, {});
    if (r.status !== 200) this.falha("chat/findChats", r.status);
    const lista = z
      .array(
        z
          .object({
            remoteJid: z.string(),
            name: z.string().nullable().optional(),
            pushName: z.string().nullable().optional(),
            profilePicUrl: z.string().nullable().optional(),
            lastMessage: z.object({ messageTimestamp: z.union([z.number(), z.string()]).optional() }).loose().nullable().optional(),
          })
          .loose(),
      )
      .safeParse(r.dados);
    if (!lista.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    const vistos = new Set<string>();
    return lista.data
      .filter((c) => /^([\d-]{6,40}@g\.us|\d{5,20}@(s\.whatsapp\.net|lid))$/.test(c.remoteJid) && !vistos.has(c.remoteJid) && Boolean(vistos.add(c.remoteJid)))
      .map((c) => {
        const ts = Number(c.lastMessage?.messageTimestamp);
        return {
          jid: c.remoteJid,
          grupo: c.remoteJid.endsWith("@g.us"),
          nome: (c.name ?? c.pushName)?.trim() || null,
          foto: c.profilePicUrl && /^https:\/\/([a-z0-9-]+\.)*whatsapp\.net\//.test(c.profilePicUrl) ? c.profilePicUrl : null,
          ultimaEm: Number.isFinite(ts) && ts > 1_000_000_000 ? new Date(ts * 1000) : null,
        };
      });
  }

  async contatos(instancia: string) {
    const r = await this.chamar("POST", "chat/findContacts", instancia, {});
    if (r.status !== 200) this.falha("chat/findContacts", r.status);
    const lista = z
      .array(
        z
          .object({
            remoteJid: z.string(),
            pushName: z.string().nullable().optional(),
            profilePicUrl: z.string().nullable().optional(),
            // Patch do Omni na Evolution (patch-lid): o outro identificador da mesma pessoa.
            lidJid: z.string().nullable().optional(),
            pnJid: z.string().nullable().optional(),
          })
          .loose(),
      )
      .safeParse(r.dados);
    if (!lista.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return lista.data
      .filter((c) => /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(c.remoteJid))
      .map((c) => {
        const nome = c.pushName?.trim() || null;
        // A Evolution põe o próprio número quando não sabe o nome: isso não é nome.
        const soNumero = nome !== null && nome.replace(/\D/g, "") === c.remoteJid.split("@")[0];
        const pelo = c.remoteJid.endsWith("@lid") ? c.pnJid : c.lidJid;
        const outro = pelo && /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(pelo) && pelo.endsWith("@lid") !== c.remoteJid.endsWith("@lid") ? pelo : null;
        return {
          jid: c.remoteJid,
          nome: soNumero || (nome !== null && /^[\d\s+().-]+$/.test(nome)) ? null : nome,
          foto: c.profilePicUrl && /^https:\/\/([a-z0-9-]+\.)*whatsapp\.net\//.test(c.profilePicUrl) ? c.profilePicUrl : null,
          outro,
        };
      });
  }

  async numerosNoWhatsApp(instancia: string, numeros: string[]) {
    const lista = numeros.filter((n) => /^\d{8,15}$/.test(n)).slice(0, 20);
    if (!lista.length) return [];
    const r = await this.chamar("POST", "chat/whatsappNumbers", instancia, { numbers: lista }, { timeoutMs: 15_000 });
    if (r.status !== 200 && r.status !== 201) this.falha("chat/whatsappNumbers", r.status);
    const itens = z
      .array(z.object({ exists: z.boolean(), jid: z.string().nullable().optional(), number: z.union([z.string(), z.number()]).nullable().optional() }).loose())
      .safeParse(r.dados);
    if (!itens.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return itens.data.map((i, k) => {
      const jid = i.jid && /^\d{8,20}@s\.whatsapp\.net$/.test(i.jid) ? i.jid : null;
      return { numero: String(i.number ?? lista[k] ?? "").replace(/\D/g, ""), existe: i.exists && jid !== null, jid };
    });
  }

  async reagir(instancia: string, chave: ChaveDaMensagem, emoji: string): Promise<void> {
    if (emoji.length > 16) throw new WhatsAppError("Reação inválida", 400, "reacao_invalida");
    const r = await this.chamar("POST", "message/sendReaction", instancia, { key: chaveEvolution(chave), reaction: emoji });
    if (r.status >= 400) this.falha("message/sendReaction", r.status);
  }

  async apagarParaTodos(instancia: string, chave: ChaveDaMensagem): Promise<void> {
    const r = await this.chamar("DELETE", "chat/deleteMessageForEveryone", instancia, chaveEvolution(chave));
    if (r.status >= 400) this.falha("chat/deleteMessageForEveryone", r.status);
  }

  async editar(instancia: string, chave: ChaveDaMensagem, texto: string): Promise<void> {
    if (!texto.trim() || texto.length > 4096) throw new WhatsAppError("Mensagem vazia ou longa demais", 400, "texto_invalido");
    const gravada = await this.mensagemGravada(instancia, chave.id);
    if (!gravada) throw new WhatsAppError("Mensagem não encontrada na Evolution", 404, "mensagem_inexistente");
    if (!TIPOS_EDITAVEIS.has(gravada.tipo)) throw new WhatsAppError("A Evolution não edita este tipo de mensagem", 400, "mensagem_nao_editavel");
    const key = chaveEvolution({ ...chave, remoteJid: gravada.remoteJid });
    const r = await this.chamar("POST", "chat/updateMessage", instancia, { number: gravada.remoteJid, key, text: texto });
    if (r.status >= 400) this.falha("chat/updateMessage", r.status);
  }

  /**
   * O endereço e o tipo com que a Evolution gravou a mensagem. A edição só passa pelo mesmo endereço
   * ("RemoteJid does not match", 400): a mensagem digitada no celular fica gravada pelo @lid do contato,
   * e o Omni guarda a conversa pelo telefone — a Evolution troca um pelo outro só no webhook (16/12/2026).
   */
  private async mensagemGravada(instancia: string, id: string): Promise<{ remoteJid: string; tipo: string } | null> {
    const r = await this.chamar("POST", "chat/findMessages", instancia, { where: { key: { id } }, page: 1, offset: 1 });
    if (r.status !== 200) this.falha("chat/findMessages", r.status);
    const m = z
      .object({ messages: z.object({ records: z.array(z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }).loose(), messageType: z.string() }).loose()) }) })
      .safeParse(r.dados);
    if (!m.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    const x = m.data.messages.records.find((y) => y.key.id === id);
    return x ? { remoteJid: x.key.remoteJid, tipo: x.messageType } : null;
  }

  async fotoDoPerfil(instancia: string, jid: string): Promise<string | null> {
    const r = await this.chamar("POST", "chat/fetchProfilePictureUrl", instancia, { number: jid }, { timeoutMs: 8_000 });
    if (r.status >= 400) return null;
    const url = (r.dados as { profilePictureUrl?: unknown } | null)?.profilePictureUrl;
    return typeof url === "string" && url ? url : null;
  }

  async infoGrupo(instancia: string, jid: string) {
    if (!/^[\d-]{6,40}@g\.us$/.test(jid)) throw new WhatsAppError("Grupo inválido", 400, "destino_invalido");
    let r;
    try {
      r = await this.chamar("GET", "group/findGroupInfos", instancia, undefined, { consulta: { groupJid: jid }, timeoutMs: 8_000 });
    } catch {
      return null; // a Evolution consulta o WhatsApp: pode demorar; o nome fica para depois
    }
    if (r.status !== 200) return null;
    const g = z.object({ subject: z.string().nullable().optional(), size: z.number().nullable().optional() }).loose().safeParse(r.dados);
    return g.success ? { nome: g.data.subject?.trim() || null, participantes: g.data.size ?? null } : null;
  }

  async mensagens(instancia: string, filtro: { jid?: string; desde?: Date }, pagina: number, porPagina = 100) {
    const where: Record<string, unknown> = {};
    if (filtro.jid) where.key = { remoteJid: filtro.jid };
    if (filtro.desde) where.messageTimestamp = { gte: Math.floor(filtro.desde.getTime() / 1000) };
    const r = await this.chamar("POST", "chat/findMessages", instancia, { where, page: pagina, offset: Math.min(Math.max(porPagina, 1), 200) });
    if (r.status !== 200) this.falha("chat/findMessages", r.status);
    const m = z
      .object({ messages: z.object({ total: z.number(), pages: z.number(), records: z.array(z.unknown()) }) })
      .safeParse(r.dados);
    if (!m.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { registros: m.data.messages.records, paginas: m.data.messages.pages, total: m.data.messages.total };
  }

  /**
   * Duração de cada áudio da conversa guardado na Evolution (id da mensagem → segundos), pelo
   * `audioMessage.seconds` que o WhatsApp manda na mensagem: sem baixar arquivo nenhum. Para os áudios
   * de antes de o Omni guardar a duração. `jids`: o endereço da conversa e o @lid (remoteJid ou
   * remoteJidAlt na Evolution). Até `maxPaginas` páginas de 200 por endereço, das mais novas.
   */
  /**
   * As figurinhas das mensagens guardadas na Evolution — o histórico do pareamento e as que chegaram
   * depois —, das mais novas: id da mensagem, se fui eu que mandei, quando e o SHA-256 do arquivo (o
   * mesmo que identifica a favorita do celular). Sem baixar arquivo. Até `maxPaginas` páginas de 200.
   */
  async figurinhasDasMensagens(instancia: string, maxPaginas = 25): Promise<FigurinhaNaMensagem[]> {
    const r: FigurinhaNaMensagem[] = [];
    const base64 = (v: unknown) =>
      typeof v === "string" ? v : v && typeof v === "object" ? Buffer.from(Object.values(v as Record<string, number>)).toString("base64") : null;
    for (let pagina = 1; pagina <= maxPaginas; pagina += 1) {
      const resposta = await this.chamar("POST", "chat/findMessages", instancia, { where: { messageType: "stickerMessage" }, page: pagina, offset: 200 });
      if (resposta.status !== 200) this.falha("chat/findMessages", resposta.status);
      const m = z
        .object({
          messages: z.object({
            pages: z.number(),
            records: z.array(
              z
                .object({
                  key: z.object({ id: z.string(), fromMe: z.boolean().nullable().optional() }).loose(),
                  messageTimestamp: z.union([z.number(), z.string()]).nullable().optional(),
                  message: z.record(z.string(), z.unknown()).nullable().optional(),
                })
                .loose(),
            ),
          }),
        })
        .safeParse(resposta.dados);
      if (!m.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
      for (const x of m.data.messages.records) {
        const fig = x.message?.stickerMessage as Record<string, unknown> | undefined;
        const sha256 = base64(fig?.fileSha256);
        const segundos = Number(x.messageTimestamp);
        if (!fig || !sha256 || !/^[A-Za-z0-9+/]{43}=$/.test(sha256) || !Number.isFinite(segundos) || !/^[A-Za-z0-9]{6,128}$/.test(x.key.id)) continue;
        const som = fig.audioMessage && typeof fig.audioMessage === "object" ? Boolean((fig.audioMessage as Record<string, unknown>).directPath) : false;
        r.push({ waId: x.key.id, deMim: x.key.fromMe === true, em: new Date(segundos * 1000), sha256, lottie: fig.isLottie === true || /was|lottie/i.test(String(fig.mimetype ?? "")), som });
      }
      if (pagina >= m.data.messages.pages) break;
    }
    return r;
  }

  async duracoesDosAudios(instancia: string, jids: string[], maxPaginas = 5): Promise<Map<string, number>> {
    const r = new Map<string, number>();
    for (const jid of new Set(jids)) {
      for (let pagina = 1; pagina <= maxPaginas; pagina += 1) {
        const resposta = await this.chamar("POST", "chat/findMessages", instancia, {
          where: { key: { remoteJid: jid, remoteJidAlt: jid }, messageType: "audioMessage" },
          page: pagina,
          offset: 200,
        });
        if (resposta.status !== 200) this.falha("chat/findMessages", resposta.status);
        const m = z
          .object({ messages: z.object({ pages: z.number(), records: z.array(z.object({ key: z.object({ id: z.string() }).loose(), message: z.record(z.string(), z.unknown()).nullable().optional() }).loose()) }) })
          .safeParse(resposta.dados);
        if (!m.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
        for (const x of m.data.messages.records) {
          const segundos = x.message ? segundosDoAudio(x.message) : null;
          if (segundos) r.set(x.key.id, segundos);
        }
        if (pagina >= m.data.messages.pages) break;
      }
    }
    return r;
  }

  async midia(instancia: string, waId: string, opcoes: { sinal?: AbortSignal; som?: boolean } = {}) {
    if (!/^[A-Za-z0-9]{6,128}$/.test(waId)) throw new WhatsAppError("Mensagem inválida", 400);
    // Mídia antiga: a Evolution pede o arquivo de novo ao celular do dono e espera até 30 s
    // (deploy/evolution/patch-reenvio-midia.mjs), mais 5 s e o endereço antigo; 60 s cobrem.
    // Som da figurinha (patch-figurinha-com-som da imagem): as chaves do som ficam na Evolution.
    const pedir = () =>
      this.chamar(
        "POST",
        "chat/getBase64FromMediaMessage",
        instancia,
        { message: { key: { id: waId } }, convertToMp4: false, ...(opcoes.som ? { omniSomDaFigurinha: true } : {}) },
        { timeoutMs: 60_000, sinal: opcoes.sinal },
      );
    // Conexão que caiu no meio do arquivo: é só leitura, então pede mais uma vez.
    const r = await pedir().catch((erro: unknown) => {
      if (erro instanceof WhatsAppError && erro.code === "interrompida") return pedir();
      throw erro;
    });
    if (r.status === 400 || r.status === 404) throw new WhatsAppError("Arquivo não encontrado", 404, "inexistente");
    // 201 com `null`: a mensagem guardada não tem arquivo (só messageContextInfo).
    if (r.dados === null && (r.status === 200 || r.status === 201)) throw new WhatsAppError("Mensagem sem arquivo", 404, "inexistente");
    if (r.status !== 200 && r.status !== 201) this.falha("chat/getBase64FromMediaMessage", r.status);
    const m = z.object({ base64: z.string().min(1), mimetype: z.string(), fileName: z.string().nullable().optional() }).loose().safeParse(r.dados);
    if (!m.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    const mimetype = m.data.mimetype.split(";")[0]!.trim().toLowerCase();
    // Evolution sem o patch ignora o pedido do som e devolve a imagem: não é o som.
    if (opcoes.som && !mimetype.startsWith("audio/")) throw new WhatsAppError("Figurinha sem som", 404, "inexistente");
    return { conteudo: Buffer.from(m.data.base64, "base64"), mimetype, nome: m.data.fileName ?? null };
  }

  async enviarTexto(instancia: string, para: string, texto: string, opcoes: { citada?: ChaveDaMensagem & { texto?: string | null }; mencoes?: string[]; mencionarTodos?: boolean } = {}) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!texto.trim() || texto.length > 4096) throw new WhatsAppError("Mensagem vazia ou longa demais", 400, "texto_invalido");
    const citada = opcoes.citada
      ? { quoted: { key: { remoteJid: opcoes.citada.remoteJid, fromMe: opcoes.citada.fromMe, id: opcoes.citada.id, ...(opcoes.citada.participant ? { participant: opcoes.citada.participant } : {}) }, message: { conversation: opcoes.citada.texto ?? "" } } }
      : {};
    // A prévia dos links fica com o WhatsApp de quem recebe (como no celular).
    // Marcações (grupo): o texto traz "@<número>" e a lista diz quem foi marcado.
    const mencoes = (opcoes.mencoes ?? []).filter((j) => /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(j)).slice(0, 50);
    const r = await this.chamar("POST", "message/sendText", instancia, { number: para, text: texto, delay: 0, linkPreview: true, ...citada, ...(opcoes.mencionarTodos ? { mentionsEveryOne: true } : mencoes.length ? { mentioned: mencoes } : {}) });
    if (r.status !== 200 && r.status !== 201) this.falha("message/sendText", r.status);
    const k = z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }) }).safeParse(r.dados);
    if (!k.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { id: k.data.key.id, jid: k.data.key.remoteJid };
  }

  /** Perfil de um número no WhatsApp: nome de perfil, recado, foto e, se for conta comercial, os dados dela. */
  async perfil(instancia: string, numero: string): Promise<PerfilWhatsApp | null> {
    if (!/^\d{8,15}$/.test(numero)) throw new WhatsAppError("Número inválido", 400, "destino_invalido");
    const r = await this.chamar("POST", "chat/fetchProfile", instancia, { number: numero }, { timeoutMs: 12_000 });
    if (r.status >= 400) return null;
    const p = z
      .object({
        name: z.string().nullish(),
        picture: z.string().nullish(),
        status: z.union([z.string(), z.object({ status: z.string().nullish() }).loose()]).nullish(),
        isBusiness: z.boolean().nullish(),
        email: z.string().nullish(),
        description: z.string().nullish(),
        website: z.string().nullish(),
      })
      .loose()
      .safeParse(r.dados);
    if (!p.success) return null;
    const recado = typeof p.data.status === "string" ? p.data.status : (p.data.status?.status ?? null);
    return {
      nome: p.data.name?.trim() || null,
      foto: p.data.picture || null,
      recado: recado?.trim() || null,
      comercial: p.data.isBusiness ? { descricao: p.data.description?.trim() || null, email: p.data.email || null, site: p.data.website || null } : null,
    };
  }

  private chaveEnviada(rota: string, r: { status: number; dados: unknown }) {
    if (r.status !== 200 && r.status !== 201) this.falha(rota, r.status);
    const k = z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }) }).safeParse(r.dados);
    if (!k.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { id: k.data.key.id, jid: k.data.key.remoteJid };
  }

  /** Enquete: pergunta (até 255), 2 a 12 opções (até 100 cada, sem repetir) e se aceita mais de uma resposta. */
  async enviarEnquete(instancia: string, para: string, e: { pergunta: string; opcoes: string[]; multipla: boolean }) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    const opcoes = [...new Set(e.opcoes.map((x) => x.trim()).filter(Boolean))];
    if (!e.pergunta.trim() || e.pergunta.length > 255 || opcoes.length < 2 || opcoes.length > 12 || opcoes.some((x) => x.length > 100)) {
      throw new WhatsAppError("Enquete inválida", 400, "texto_invalido");
    }
    const r = await this.chamar("POST", "message/sendPoll", instancia, { number: para, name: e.pergunta.trim(), selectableCount: e.multipla ? 0 : 1, values: opcoes });
    return this.chaveEnviada("message/sendPoll", r);
  }

  /** Cartão de contato (até 10): nome e telefone (só dígitos, com DDI). */
  async enviarContato(instancia: string, para: string, contatos: Array<{ nome: string; telefone: string }>) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!contatos.length || contatos.length > 10 || contatos.some((c) => !c.nome.trim() || c.nome.length > 120 || !/^\d{8,15}$/.test(c.telefone))) {
      throw new WhatsAppError("Contato inválido", 400, "texto_invalido");
    }
    const r = await this.chamar("POST", "message/sendContact", instancia, {
      number: para,
      contact: contatos.map((c) => ({ fullName: c.nome.trim(), wuid: c.telefone, phoneNumber: `+${c.telefone}` })),
    });
    return this.chaveEnviada("message/sendContact", r);
  }

  /** Localização: o ponto e, se houver, o nome e o endereço. */
  async enviarLocalizacao(instancia: string, para: string, l: { lat: number; lng: number; nome?: string | null; endereco?: string | null }) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!Number.isFinite(l.lat) || !Number.isFinite(l.lng) || Math.abs(l.lat) > 90 || Math.abs(l.lng) > 180) throw new WhatsAppError("Localização inválida", 400, "texto_invalido");
    const r = await this.chamar("POST", "message/sendLocation", instancia, {
      number: para,
      latitude: l.lat,
      longitude: l.lng,
      ...(l.nome?.trim() ? { name: l.nome.trim().slice(0, 200) } : {}),
      ...(l.endereco?.trim() ? { address: l.endereco.trim().slice(0, 300) } : {}),
    });
    return this.chaveEnviada("message/sendLocation", r);
  }

  /** Catálogo de uma conta comercial (o próprio número sem `numero`): produtos visíveis, até umas 50. */
  async catalogo(instancia: string, numero?: string): Promise<{ comercial: boolean; produtos: ProdutoDoCatalogo[] }> {
    if (numero !== undefined && !/^\d{8,15}$/.test(numero)) throw new WhatsAppError("Número inválido", 400, "destino_invalido");
    const r = await this.chamar("POST", "business/getCatalog", instancia, { ...(numero ? { number: numero } : {}), limit: 10 }, { timeoutMs: 30_000 });
    if (r.status >= 400) this.falha("business/getCatalog", r.status);
    const texto = z.string().max(4000).nullish().transform((v) => v || null);
    const p = z
      .object({
        isBusiness: z.boolean().optional(),
        catalog: z
          .array(
            z
              .object({
                id: z.string().max(80),
                name: texto,
                description: texto,
                price: z.number().nullish(),
                currency: z.string().max(8).nullish(),
                url: texto,
                isHidden: z.boolean().optional(),
                imageUrls: z.object({ requested: texto, original: texto }).partial().nullish(),
              })
              .loose(),
          )
          .max(200)
          .optional(),
      })
      .loose()
      .safeParse(r.dados);
    if (!p.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return {
      comercial: p.data.isBusiness ?? false,
      produtos: (p.data.catalog ?? [])
        .filter((x) => !x.isHidden && x.name)
        .map((x) => ({
          id: x.id,
          nome: x.name!,
          descricao: x.description,
          // O WhatsApp guarda o preço em milésimos da moeda.
          preco: typeof x.price === "number" && Number.isFinite(x.price) && x.price > 0 ? x.price / 1000 : null,
          moeda: x.currency ?? null,
          link: x.url && /^https?:\/\//.test(x.url) ? x.url : null,
          imagem: x.imageUrls?.requested ?? x.imageUrls?.original ?? null,
        })),
    };
  }

  /** Figurinha (a Evolution converte a imagem para figurinha do WhatsApp). */
  async enviarFigurinha(instancia: string, para: string, imagem: Buffer) {
    if (!DESTINO.test(para)) throw new WhatsAppError("Destino inválido", 400, "destino_invalido");
    if (!imagem.length || imagem.length > 1024 * 1024) throw new WhatsAppError("Figurinha inválida", 400, "arquivo_invalido");
    // WebP (talvez animada) vai como está: a conversão da Evolution recomprimiria.
    const webp = imagem.subarray(0, 4).toString("latin1") === "RIFF" && imagem.subarray(8, 12).toString("latin1") === "WEBP";
    const r = await this.chamar("POST", "message/sendSticker", instancia, { number: para, sticker: imagem.toString("base64"), ...(webp ? { notConvertSticker: true } : {}) }, { timeoutMs: 60_000 });
    if (r.status !== 200 && r.status !== 201) this.falha("message/sendSticker", r.status);
    const k = z.object({ key: z.object({ id: z.string(), remoteJid: z.string() }) }).safeParse(r.dados);
    if (!k.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return { id: k.data.key.id, jid: k.data.key.remoteJid };
  }

  // ------------------------------------------------------------ meu perfil

  async mudarMeuNome(instancia: string, nome: string) {
    if (!nome.trim() || nome.length > 25) throw new WhatsAppError("Nome com até 25 caracteres", 400, "texto_invalido");
    const r = await this.chamar("POST", "chat/updateProfileName", instancia, { name: nome.trim() });
    if (r.status >= 400) this.falha("chat/updateProfileName", r.status);
  }

  async mudarMeuRecado(instancia: string, recado: string) {
    if (recado.length > 139) throw new WhatsAppError("Recado com até 139 caracteres", 400, "texto_invalido");
    const r = await this.chamar("POST", "chat/updateProfileStatus", instancia, { status: recado });
    if (r.status >= 400) this.falha("chat/updateProfileStatus", r.status);
  }

  async mudarMinhaFoto(instancia: string, imagem: Buffer) {
    if (!imagem.length || imagem.length > 5 * 1024 * 1024) throw new WhatsAppError("Imagem inválida", 400, "arquivo_invalido");
    const r = await this.chamar("POST", "chat/updateProfilePicture", instancia, { picture: imagem.toString("base64") }, { timeoutMs: 30_000 });
    if (r.status >= 400) this.falha("chat/updateProfilePicture", r.status);
  }

  async tirarMinhaFoto(instancia: string) {
    const r = await this.chamar("DELETE", "chat/removeProfilePicture", instancia);
    if (r.status >= 400) this.falha("chat/removeProfilePicture", r.status);
  }

  /** Perfil comercial (conta comercial do WhatsApp); null se não for conta comercial. */
  async perfilComercial(instancia: string, numero: string): Promise<PerfilComercial | null> {
    if (!/^\d{8,15}$/.test(numero)) throw new WhatsAppError("Número inválido", 400, "destino_invalido");
    const r = await this.chamar("POST", "chat/fetchBusinessProfile", instancia, { number: numero }, { timeoutMs: 12_000 });
    if (r.status >= 400) return null;
    const p = z
      .object({
        isBusiness: z.boolean().nullish(),
        description: z.string().nullish(),
        address: z.string().nullish(),
        email: z.string().nullish(),
        category: z.string().nullish(),
        website: z.union([z.array(z.string()), z.string()]).nullish(),
      })
      .loose()
      .safeParse(r.dados);
    if (!p.success || !p.data.isBusiness) return null;
    const sites = Array.isArray(p.data.website) ? p.data.website : p.data.website ? [p.data.website] : [];
    return {
      descricao: p.data.description?.trim() || null,
      endereco: p.data.address?.trim() || null,
      email: p.data.email || null,
      categoria: p.data.category || null,
      sites: sites.filter(Boolean).slice(0, 2),
    };
  }

  // ------------------------------------------------------------ grupos (como no WhatsApp Web)

  private grupoValido(jid: string) {
    if (!GRUPO.test(jid)) throw new WhatsAppError("Grupo inválido", 400, "destino_invalido");
  }

  /** Dados do grupo com os participantes (nome, descrição, foto, quem administra, configurações). */
  async dadosDoGrupo(instancia: string, jid: string): Promise<DadosDoGrupo | null> {
    this.grupoValido(jid);
    const r = await this.chamar("GET", "group/findGroupInfos", instancia, undefined, { consulta: { groupJid: jid }, timeoutMs: 12_000 });
    if (r.status === 404) return null;
    if (r.status !== 200) this.falha("group/findGroupInfos", r.status);
    const g = z
      .object({
        subject: z.string().nullish(),
        desc: z.string().nullish(),
        pictureUrl: z.string().nullish(),
        owner: z.string().nullish(),
        creation: z.number().nullish(),
        restrict: z.boolean().nullish(),
        announce: z.boolean().nullish(),
        participants: z.array(z.object({ id: z.string(), phoneNumber: z.string().nullish(), admin: z.string().nullish() }).loose()).nullish(),
      })
      .loose()
      .safeParse(r.dados);
    if (!g.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return {
      nome: g.data.subject?.trim() || null,
      descricao: g.data.desc?.trim() || null,
      foto: g.data.pictureUrl || null,
      dono: g.data.owner ?? null,
      criadoEm: g.data.creation ? new Date(g.data.creation * 1000) : null,
      // restrict: só admins editam os dados do grupo; announce: só admins mandam mensagem.
      soAdminsEditam: Boolean(g.data.restrict),
      soAdminsEnviam: Boolean(g.data.announce),
      participantes: (g.data.participants ?? []).map((p) => ({
        jid: p.id,
        telefone: telefoneDoJid(p.phoneNumber ?? p.id),
        admin: p.admin === "superadmin" ? "dono" : p.admin === "admin" ? "admin" : null,
      })),
    };
  }

  /**
   * Todos os grupos de que o número participa, numa consulta ao WhatsApp. A Evolution lê também a
   * foto de cada grupo, um por vez: demora com muitos grupos, então é só para o número recém-conectado.
   */
  async nomesDosGrupos(instancia: string): Promise<Array<{ jid: string; nome: string | null }>> {
    const r = await this.chamar("GET", "group/fetchAllGroups", instancia, undefined, { consulta: { getParticipants: "false" }, timeoutMs: 180_000 });
    if (r.status !== 200) this.falha("group/fetchAllGroups", r.status);
    const lista = z.array(z.object({ id: z.string(), subject: z.string().nullish() }).loose()).safeParse(r.dados);
    if (!lista.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return lista.data.filter((g) => GRUPO.test(g.id)).map((g) => ({ jid: g.id, nome: g.subject?.trim() || null }));
  }

  private async noGrupo(rota: string, metodo: "POST" | "DELETE" | "GET", instancia: string, jid: string, corpo?: unknown) {
    this.grupoValido(jid);
    const r = await this.chamar(metodo, rota, instancia, corpo, { consulta: { groupJid: jid }, timeoutMs: 20_000 });
    if (r.status >= 400) this.falha(rota, r.status);
    return r.dados;
  }

  async mudarNomeDoGrupo(instancia: string, jid: string, nome: string) {
    if (!nome.trim() || nome.length > 100) throw new WhatsAppError("Nome inválido", 400, "texto_invalido");
    await this.noGrupo("group/updateGroupSubject", "POST", instancia, jid, { subject: nome.trim() });
  }

  async mudarDescricaoDoGrupo(instancia: string, jid: string, descricao: string) {
    if (descricao.length > 2048) throw new WhatsAppError("Descrição longa demais", 400, "texto_invalido");
    await this.noGrupo("group/updateGroupDescription", "POST", instancia, jid, { description: descricao });
  }

  /** Foto do grupo (JPEG/PNG em base64; o WhatsApp recorta quadrada). */
  async mudarFotoDoGrupo(instancia: string, jid: string, imagem: Buffer) {
    if (!imagem.length || imagem.length > 5 * 1024 * 1024) throw new WhatsAppError("Imagem inválida", 400, "arquivo_invalido");
    await this.noGrupo("group/updateGroupPicture", "POST", instancia, jid, { image: imagem.toString("base64") });
  }

  /** Adicionar, remover, tornar admin ou tirar de admin (números com DDI ou JIDs). */
  async participantesDoGrupo(instancia: string, jid: string, acao: "add" | "remove" | "promote" | "demote", participantes: string[]) {
    const validos = participantes.filter((p) => /^(\d{10,15}|\d{5,20}@(s\.whatsapp\.net|lid))$/.test(p));
    if (!validos.length || validos.length > 50) throw new WhatsAppError("Participantes inválidos", 400, "destino_invalido");
    await this.noGrupo("group/updateParticipant", "POST", instancia, jid, { action: acao, participants: validos });
  }

  /** Configurações: só admins editam os dados / só admins enviam mensagens. */
  async configurarGrupo(instancia: string, jid: string, acao: "announcement" | "not_announcement" | "locked" | "unlocked") {
    await this.noGrupo("group/updateSetting", "POST", instancia, jid, { action: acao });
  }

  async linkDoGrupo(instancia: string, jid: string, novo = false): Promise<string> {
    const d = await this.noGrupo(novo ? "group/revokeInviteCode" : "group/inviteCode", novo ? "POST" : "GET", instancia, jid);
    const codigo = z.object({ inviteCode: z.string().optional(), revokedInviteCode: z.string().optional() }).loose().safeParse(d);
    const c = codigo.success ? (codigo.data.inviteCode ?? codigo.data.revokedInviteCode) : undefined;
    if (!c || !/^[A-Za-z0-9]{10,40}$/.test(c)) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return `https://chat.whatsapp.com/${c}`;
  }

  async sairDoGrupo(instancia: string, jid: string) {
    await this.noGrupo("group/leaveGroup", "DELETE", instancia, jid);
  }

  /** Cria o grupo com estes números (DDI + número); devolve o JID do grupo. */
  async criarGrupo(instancia: string, nome: string, participantes: string[], descricao?: string): Promise<string> {
    if (!nome.trim() || nome.length > 100) throw new WhatsAppError("Nome inválido", 400, "texto_invalido");
    const validos = participantes.filter((p) => /^\d{10,15}$/.test(p));
    if (!validos.length || validos.length > 256) throw new WhatsAppError("Participantes inválidos", 400, "destino_invalido");
    const r = await this.chamar("POST", "group/create", instancia, { subject: nome.trim(), participants: validos, ...(descricao ? { description: descricao } : {}) }, { timeoutMs: 30_000 });
    if (r.status !== 200 && r.status !== 201) this.falha("group/create", r.status);
    const g = z.object({ id: z.string().regex(GRUPO) }).loose().safeParse(r.dados);
    if (!g.success) throw new WhatsAppError("Resposta inesperada da Evolution", 502);
    return g.data.id;
  }
}

/** Dados de um grupo, como o WhatsApp Web mostra. */
export type DadosDoGrupo = {
  nome: string | null;
  descricao: string | null;
  foto: string | null;
  dono: string | null;
  criadoEm: Date | null;
  soAdminsEditam: boolean;
  soAdminsEnviam: boolean;
  participantes: Array<{ jid: string; telefone: string | null; admin: "dono" | "admin" | null }>;
};

/** Perfil de um número no WhatsApp (o que o WhatsApp Web mostra nos dados do contato). */
export type PerfilWhatsApp = {
  nome: string | null;
  foto: string | null;
  recado: string | null;
  comercial: { descricao: string | null; email: string | null; site: string | null } | null;
};

/** Perfil da conta comercial do WhatsApp. */
export type PerfilComercial = { descricao: string | null; endereco: string | null; email: string | null; categoria: string | null; sites: string[] };

