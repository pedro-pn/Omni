import { z } from "zod";

import { segundosDoAudio } from "./duracao-audio.ts";
import { INSTANCIA_VALIDA, telefoneDoJid } from "./evolution.ts";
import { bytesDe, comoLista, linkDaWeb, o, s } from "./leitura.ts";
import { respostaDaMetaAi, type FonteDaMetaAi } from "./meta-ai.ts";
import { cortarTexto } from "./texto.ts";

/**
 * Eventos do webhook da Evolution → eventos do Omni. Só o necessário: chaves,
 * URLs de mídia, base64, miniaturas e o `apikey` que a Evolution põe no corpo
 * nunca saem daqui. Status (stories), canais, reações e mensagens de protocolo
 * são ignorados.
 */

export type TipoMensagemWhatsApp = "texto" | "imagem" | "video" | "audio" | "documento" | "figurinha" | "localizacao" | "contato" | "enquete" | "outro";
export type StatusMensagemWhatsApp = "enviada" | "entregue" | "lida" | "erro";
/** O que a mensagem traz além do texto, para mostrar como o WhatsApp (0097). */
export type DetalheDaMensagemWhatsApp = {
  localizacao?: { lat: number; lng: number; nome: string | null; endereco: string | null; aoVivo?: boolean };
  contatos?: Array<{ nome: string; telefones: string[] }>;
  gif?: true;
  /** O WhatsApp só abre no celular (também no WhatsApp Web): o Omni mostra o aviso, sem o conteúdo. */
  visualizacaoUnica?: true;
  /** Figurinha animada do próprio WhatsApp (Lottie, arquivo .was): a tela anima com o lottie. */
  lottie?: true;
  /** Figurinha com som (18/12/2026): o som vem à parte (mídia com `?som=1`); a duração, quando o WhatsApp manda. */
  som?: { segundos?: number };
  /** Enquete: as opções, se aceita mais de uma resposta e o segredo dela (base64; para votar). */
  enquete?: { opcoes: string[]; multipla: boolean; segredo?: string };
  /** Áudio: a duração em segundos que o WhatsApp manda na própria mensagem (mostrada antes do play). */
  segundos?: number;
  /** Mensagem de empresa com botões ou lista (robô de atendimento): o que mostrar e tocar para responder. */
  empresa?: MensagemDeEmpresa;
  /** Resposta da Meta AI (encaminhada ou na conversa): as fontes que ela citou. O texto vai no corpo. */
  metaAi?: { fontes?: FonteDaMetaAi[] };
};

/**
 * Uma opção de mensagem de empresa. `responder` vai ao robô como a resposta do WhatsApp (o `valor` é o id
 * que ele espera); `link`, `ligar` e `copiar` levam o endereço, o telefone ou o código; `celular` é o
 * que só o celular faz (formulário, pagamento, localização…).
 */
export type OpcaoDeEmpresa = { texto: string; acao: "responder" | "link" | "ligar" | "copiar" | "celular"; valor?: string; /** Modelo: a posição do botão (vai na resposta). */ indice?: number };
/**
 * Mensagem de empresa com opções (14/12/2026). `formato` diz como responder: `botoes` (buttonsMessage →
 * buttonsResponseMessage), `lista` (listMessage → listResponseMessage), `modelo` (templateMessage →
 * templateButtonReplyMessage) e `fluxo` (interactiveMessage → interactiveResponseMessage).
 */
export type MensagemDeEmpresa = {
  formato: "botoes" | "lista" | "modelo" | "fluxo";
  titulo?: string;
  rodape?: string;
  botoes?: OpcaoDeEmpresa[];
  /** Lista: o texto do botão que abre e as seções com as linhas (id que o robô espera, texto e descrição). */
  lista?: { botao: string; secoes: Array<{ titulo?: string; linhas: Array<{ id?: string; texto: string; descricao?: string }> }> };
};
/** Presença de alguém na conversa, como o WhatsApp mostra (digitando, gravando áudio, online, visto por último). */
export type PresencaWhatsApp = "digitando" | "gravando" | "online" | "offline" | "pausado";

export type EventoWhatsApp =
  | {
      tipo: "mensagem";
      instancia: string;
      /** Conversa: pessoa (pelo número, …@s.whatsapp.net, quando ele vem; senão …@lid) ou grupo (…@g.us). */
      chatJid: string;
      /** Id de privacidade da pessoa (…@lid), quando veio junto: liga as mensagens que chegam só com ele. */
      lid: string | null;
      grupo: boolean;
      /** Telefone da conversa com pessoa, quando o JID traz o número. */
      telefone: string | null;
      id: string;
      deMim: boolean;
      autorJid: string | null;
      autorNome: string | null;
      conteudo: TipoMensagemWhatsApp;
      texto: string | null;
      arquivo: string | null;
      em: Date;
      /** Resposta: a mensagem citada (id no WhatsApp, um trecho e quem escreveu). */
      citada?: { id: string; texto: string | null; autorJid: string | null } | null;
      encaminhada?: boolean;
      /** Quem foi marcado (contextInfo.mentionedJid): o texto traz "@<número>" desses JIDs. */
      mencoes?: string[];
      /** Localização, contato, GIF, visualização única. */
      detalhe?: DetalheDaMensagemWhatsApp | null;
      /** Mensagem temporária: some depois destes segundos (contextInfo.expiration). */
      expiracao?: number;
    }
  /** Ligou (24 h, 7 ou 90 dias) ou desligou (0) as mensagens temporárias da conversa. */
  | { tipo: "temporarias"; instancia: string; chatJid: string; lid: string | null; segundos: number }
  /** Reação a uma mensagem (emoji vazio = tirou). */
  | { tipo: "reacao"; instancia: string; chatJid: string; lid: string | null; alvoId: string; deMim: boolean; autorJid: string | null; autorNome: string | null; emoji: string; em: Date }
  /** Apagada para todos. */
  | { tipo: "apagada"; instancia: string; chatJid: string; lid: string | null; id: string }
  /** Editada (o texto novo). */
  | { tipo: "edicao"; instancia: string; chatJid: string; lid: string | null; id: string; texto: string; em: Date }
  /** Fixada ou desafixada na conversa. */
  | { tipo: "fixada"; instancia: string; chatJid: string; lid: string | null; id: string; fixar: boolean }
  | { tipo: "status"; instancia: string; chatJid: string; id: string; status: StatusMensagemWhatsApp }
  /** Status (story) de um contato ou meu (status@broadcast). */
  | { tipo: "status-contato"; instancia: string; id: string; deMim: boolean; autorJid: string | null; autorNome: string | null; conteudo: "texto" | "imagem" | "video" | "audio" | "outro"; texto: string | null; fundo: string | null; em: Date }
  /** Status apagado por quem postou. */
  | { tipo: "status-apagado"; instancia: string; id: string }
  /** Voto numa enquete (decifrado pela Evolution): a escolha atual de quem votou (vazia = tirou o voto). */
  | { tipo: "voto"; instancia: string; chatJid: string; lid: string | null; enqueteId: string; deMim: boolean; votante: string | null; opcoes: string[]; em: Date }
  /** Entrei num grupo (me adicionaram, criei ou entrei pelo link). JIDs de quem adicionou e de quem criou, pelo número quando se sabe. */
  | { tipo: "entrada-no-grupo"; instancia: string; chatJid: string; nome: string | null; autor: string | null; autorLid: string | null; criador: string | null }
  /** Nome atual do grupo (grupo renomeado, por qualquer participante). */
  | { tipo: "nome-do-grupo"; instancia: string; chatJid: string; nome: string }
  /** Presença (não é guardada): quem, na conversa, está digitando/gravando/online; "visto" quando o WhatsApp manda. */
  | { tipo: "presenca"; instancia: string; chatJid: string; lid: null; quem: string; estado: PresencaWhatsApp; visto: Date | null }
  /** motivo: código do WhatsApp ao fechar (401 tirou o aparelho, 403 recusou…; `statusReason` da Evolution). */
  | { tipo: "conexao"; instancia: string; estado: "conectado" | "conectando" | "desconectado"; telefone: string | null; nomePerfil: string | null; motivo: number | null };

const JID_PESSOA = /^\d{5,20}(?::\d+)?@(s\.whatsapp\.net|lid)$/;
const JID_GRUPO = /^[\d-]{6,40}@g\.us$/;

const chaveSchema = z
  .object({
    remoteJid: z.string(),
    fromMe: z.boolean(),
    id: z.string().min(1).max(128),
    participant: z.string().nullable().optional(),
    // Evolution 2.3: o número real quando o JID vem como …@lid.
    remoteJidAlt: z.string().nullable().optional(),
    participantAlt: z.string().nullable().optional(),
    senderPn: z.string().nullable().optional(),
  })
  .loose();

const mensagemSchema = z
  .object({
    key: chaveSchema,
    pushName: z.string().nullable().optional(),
    message: z.record(z.string(), z.unknown()).nullable().optional(),
    // A Evolution (prepareMessage) troca extendedTextMessage por conversation e apaga o original:
    // o contextInfo do texto (citação, marcações, encaminhada, temporária) vem só aqui, por fora.
    contextInfo: z.record(z.string(), z.unknown()).nullable().optional(),
    messageTimestamp: z.union([z.number(), z.string()]).optional(),
  })
  .loose();

/** Tira os invólucros (temporária, visualização única, documento com legenda, resposta da Meta AI encaminhada). */
function desembrulhar(m: Record<string, unknown>): Record<string, unknown> {
  for (let i = 0; i < 4; i += 1) {
    const dentro =
      o(m.ephemeralMessage).message ??
      o(m.viewOnceMessage).message ??
      o(m.viewOnceMessageV2).message ??
      o(m.viewOnceMessageV2Extension).message ??
      o(m.documentWithCaptionMessage).message ??
      // Resposta da Meta AI que alguém encaminhou.
      o(m.botForwardedMessage).message ??
      // Foto/vídeo de um álbum: chega embrulhada na mensagem "filha" do álbum.
      o(m.associatedChildMessage).message ??
      // Figurinha com som: a figurinha (com o som dentro) num invólucro que o aparelho antigo pula.
      o(m.audioStickerMessage).message;
    if (!dentro || typeof dentro !== "object") break;
    m = dentro as Record<string, unknown>;
  }
  return m;
}

const MAX_BOTOES = 10;
const MAX_LINHAS = 50;

/** Os parâmetros em JSON de um botão do fluxo nativo ({} quando não abre). */
function jsonDe(v: unknown): Record<string, unknown> {
  if (typeof v !== "string" || !v || v.length > 50_000) return {};
  try {
    return o(JSON.parse(v));
  } catch {
    return {};
  }
}

const telefoneDoBotao = (v: unknown) => (typeof v === "string" && /^\+?[\d\s().-]{6,30}$/.test(v.trim()) ? v.trim() : null);

/** Seções de uma lista (listMessage ou o single_select do fluxo nativo): até 50 linhas no total. */
function secoesDaLista(bruto: unknown): NonNullable<MensagemDeEmpresa["lista"]>["secoes"] {
  const secoes: NonNullable<MensagemDeEmpresa["lista"]>["secoes"] = [];
  let total = 0;
  for (const x of comoLista(bruto).slice(0, 10)) {
    const linhas: NonNullable<MensagemDeEmpresa["lista"]>["secoes"][number]["linhas"] = [];
    for (const r of comoLista(o(x).rows)) {
      if (total >= MAX_LINHAS) break;
      const texto = s(o(r).title, 100) ?? s(o(r).header, 100);
      if (!texto) continue;
      const id = s(o(r).rowId ?? o(r).id, 256);
      const descricao = s(o(r).description, 300);
      linhas.push({ texto, ...(id ? { id } : {}), ...(descricao ? { descricao } : {}) });
      total += 1;
    }
    const titulo = s(o(x).title, 100);
    if (linhas.length) secoes.push({ ...(titulo ? { titulo } : {}), linhas });
  }
  return secoes;
}

/** Um botão do fluxo nativo (quick_reply, cta_url, cta_call, cta_copy; o resto só no celular). */
function botaoDoFluxo(nome: string, p: Record<string, unknown>): OpcaoDeEmpresa | null {
  const texto = s(p.display_text, 100) ?? s(p.flow_cta, 100) ?? s(p.title, 100);
  if (!texto) return null;
  if (nome === "quick_reply") {
    const id = s(p.id, 256);
    return { texto, acao: "responder", ...(id ? { valor: id } : {}) };
  }
  const valor =
    nome === "cta_url" ? (linkDaWeb(p.url) ?? linkDaWeb(p.merchant_url)) : nome === "cta_call" ? telefoneDoBotao(p.phone_number ?? p.phoneNumber) : nome === "cta_copy" ? s(p.copy_code, 256) : null;
  const acao = ({ cta_url: "link", cta_call: "ligar", cta_copy: "copiar" } as const)[nome as "cta_url"];
  return valor && acao ? { texto, acao, valor } : { texto, acao: "celular" };
}

/**
 * Mensagem de empresa (robô de atendimento) com botões, lista, modelo ou fluxo nativo: o texto que
 * aparece no balão e as opções (14/12/2026; antes, botões e lista viravam "Mensagem que o Omni ainda
 * não mostra" e só dava para responder pelo celular). null quando a mensagem não é de empresa.
 */
function mensagemDeEmpresa(m: Record<string, unknown>): { texto: string; empresa: MensagemDeEmpresa } | null {
  const t = o(m.templateMessage);
  const interativa = "interactiveMessage" in m ? o(m.interactiveMessage) : o(t.interactiveMessageTemplate);
  let formato: MensagemDeEmpresa["formato"];
  let titulo: string | null;
  let corpo: string | null;
  let rodape: string | null;
  const botoes: OpcaoDeEmpresa[] = [];
  let lista: MensagemDeEmpresa["lista"];
  if ("buttonsMessage" in m) {
    const b = o(m.buttonsMessage);
    formato = "botoes";
    titulo = s(b.text, 200);
    corpo = s(b.contentText);
    rodape = s(b.footerText, 300);
    for (const x of comoLista(b.buttons)) {
      const nf = o(o(x).nativeFlowInfo);
      const id = s(o(x).buttonId, 256);
      const fluxo = s(nf.name, 60) ? botaoDoFluxo(String(nf.name), jsonDe(nf.paramsJson)) : null;
      const texto = s(o(o(x).buttonText).displayText, 100);
      const botao = fluxo ? (fluxo.acao === "responder" && id ? { ...fluxo, valor: id } : fluxo) : texto ? { texto, acao: "responder" as const, ...(id ? { valor: id } : {}) } : null;
      if (botao) botoes.push(botao);
    }
  } else if ("listMessage" in m) {
    const l = o(m.listMessage);
    formato = "lista";
    titulo = s(l.title, 200);
    corpo = s(l.description);
    rodape = s(l.footerText, 300);
    const secoes = secoesDaLista(l.sections);
    if (secoes.length) lista = { botao: s(l.buttonText, 40) ?? "Ver opções", secoes };
  } else if (Object.keys(interativa).length) {
    formato = "fluxo";
    titulo = s(o(interativa.header).title, 200);
    corpo = s(o(interativa.body).text);
    rodape = s(o(interativa.footer).text, 300);
    for (const x of comoLista(o(interativa.nativeFlowMessage).buttons)) {
      const nome = String(o(x).name ?? "");
      const p = jsonDe(o(x).buttonParamsJson);
      if (nome === "single_select") {
        const secoes = secoesDaLista(p.sections);
        if (secoes.length && !lista) lista = { botao: s(p.title, 40) ?? "Ver opções", secoes };
        continue;
      }
      const botao = botaoDoFluxo(nome, p);
      if (botao) botoes.push(botao);
    }
  } else if ("templateMessage" in m) {
    const h = o(t.hydratedTemplate ?? t.hydratedFourRowTemplate);
    formato = "modelo";
    titulo = s(h.hydratedTitleText, 200);
    corpo = s(h.hydratedContentText);
    rodape = s(h.hydratedFooterText, 300);
    comoLista(h.hydratedButtons).forEach((x, i) => {
      const indice = Number.isInteger(o(x).index) ? Number(o(x).index) : i;
      const r = o(o(x).quickReplyButton);
      const u = o(o(x).urlButton);
      const c = o(o(x).callButton);
      const texto = s(r.displayText ?? u.displayText ?? c.displayText, 100);
      if (!texto) return;
      if ("quickReplyButton" in o(x)) {
        const id = s(r.id, 256);
        botoes.push({ texto, acao: "responder", indice, ...(id ? { valor: id } : {}) });
      } else if ("urlButton" in o(x)) {
        const url = linkDaWeb(u.url);
        botoes.push(url ? { texto, acao: "link", valor: url } : { texto, acao: "celular" });
      } else {
        const tel = telefoneDoBotao(c.phoneNumber);
        botoes.push(tel ? { texto, acao: "ligar", valor: tel } : { texto, acao: "celular" });
      }
    });
  } else return null;
  // Sem corpo, o título (ou o rodapé, ou o nome do botão) é o texto do balão, sem repetir.
  const texto = corpo ?? titulo ?? rodape ?? lista?.botao ?? botoes[0]?.texto ?? null;
  if (!texto) return null;
  const empresa: MensagemDeEmpresa = {
    formato,
    ...(corpo && titulo ? { titulo } : {}),
    ...(rodape && rodape !== texto ? { rodape } : {}),
    ...(botoes.length ? { botoes: botoes.slice(0, MAX_BOTOES) } : {}),
    ...(lista ? { lista } : {}),
  };
  return { texto, empresa };
}

/** A opção tocada numa mensagem de empresa (undefined quando não é resposta; null sem texto). */
function respostaDeEmpresa(m: Record<string, unknown>): string | null | undefined {
  if ("buttonsResponseMessage" in m) {
    const r = o(m.buttonsResponseMessage);
    return s(r.selectedDisplayText) ?? s(r.selectedButtonId, 256);
  }
  if ("templateButtonReplyMessage" in m) {
    const r = o(m.templateButtonReplyMessage);
    return s(r.selectedDisplayText) ?? s(r.selectedId, 256);
  }
  if ("listResponseMessage" in m) {
    const r = o(m.listResponseMessage);
    return s(r.title) ?? s(o(r.singleSelectReply).selectedRowId, 256);
  }
  if ("interactiveResponseMessage" in m) {
    const r = o(m.interactiveResponseMessage);
    return s(o(r.body).text) ?? s(jsonDe(o(r.nativeFlowResponseMessage).paramsJson).id, 256);
  }
  return undefined;
}

/** Conteúdo da mensagem; null para o que o Omni ignora (reação, protocolo, enquete…). */
export function conteudoDaMensagem(bruta: Record<string, unknown>): { conteudo: TipoMensagemWhatsApp; texto: string | null; arquivo: string | null } | null {
  const m = desembrulhar(bruta);
  if ("conversation" in m) return { conteudo: "texto", texto: s(m.conversation), arquivo: null };
  if ("extendedTextMessage" in m) return { conteudo: "texto", texto: s(o(m.extendedTextMessage).text), arquivo: null };
  if ("imageMessage" in m) return { conteudo: "imagem", texto: s(o(m.imageMessage).caption), arquivo: null };
  if ("videoMessage" in m) return { conteudo: "video", texto: s(o(m.videoMessage).caption), arquivo: null };
  // Vídeo redondo (gravado na hora).
  if ("ptvMessage" in m) return { conteudo: "video", texto: null, arquivo: null };
  if ("audioMessage" in m) return { conteudo: "audio", texto: null, arquivo: null };
  if ("documentMessage" in m) {
    const d = o(m.documentMessage);
    return { conteudo: "documento", texto: s(d.caption), arquivo: s(d.fileName, 255) ?? s(d.title, 255) };
  }
  if ("stickerMessage" in m) return { conteudo: "figurinha", texto: null, arquivo: null };
  const enquete = o(m.pollCreationMessage ?? m.pollCreationMessageV2 ?? m.pollCreationMessageV3);
  if ("pollCreationMessage" in m || "pollCreationMessageV2" in m || "pollCreationMessageV3" in m) return { conteudo: "enquete", texto: s(enquete.name, 255), arquivo: null };
  if ("locationMessage" in m || "liveLocationMessage" in m) return { conteudo: "localizacao", texto: s(o(m.locationMessage).name ?? o(m.locationMessage).address), arquivo: null };
  if ("contactMessage" in m || "contactsArrayMessage" in m) return { conteudo: "contato", texto: s(o(m.contactMessage).displayName), arquivo: null };
  // Mensagens de empresa (botões, lista, modelo e interativa): o texto delas; as opções vão no detalhe.
  const empresa = mensagemDeEmpresa(m);
  if (empresa) return { conteudo: "texto", texto: empresa.texto, arquivo: null };
  // A opção que alguém tocou (no celular ou pelo Omni): o texto dela, citando a mensagem da empresa.
  const resposta = respostaDeEmpresa(m);
  if (resposta !== undefined) return resposta ? { conteudo: "texto", texto: resposta, arquivo: null } : { conteudo: "outro", texto: null, arquivo: null };
  const metaAi = respostaDaMetaAi(m);
  if (metaAi) return { conteudo: "texto", texto: metaAi.texto, arquivo: null };
  // Nada que se mostre: reação, protocolo, troca de chaves do grupo, edição criptografada dos
  // aparelhos novos (secretEncryptedMessage), aviso de histórico, cabeçalho do álbum (as fotos
  // chegam à parte). Se virassem mensagem, a conversa subia na lista com "[mensagem]".
  const ignorados = [
    "reactionMessage", "protocolMessage", "senderKeyDistributionMessage", "pollUpdateMessage", "messageContextInfo", "editedMessage",
    "keepInChatMessage", "pinInChatMessage", "secretEncryptedMessage", "messageHistoryNotice", "albumMessage", "encReactionMessage",
  ];
  const chaves = Object.keys(m).filter((k) => k !== "messageContextInfo");
  if (!chaves.length || chaves.every((k) => ignorados.includes(k))) return null;
  return { conteudo: "outro", texto: null, arquivo: null };
}

/** Telefones de um vCard (o "waid" do WhatsApp quando vem; senão os dígitos do número). */
export function telefonesDoVcard(vcard: string | null): string[] {
  if (!vcard) return [];
  const tels = vcard
    .split(/\r?\n/)
    .filter((l) => /^(item\d+\.)?TEL[;:]/i.test(l))
    .map((l) => /waid=(\d{8,15})/i.exec(l)?.[1] ?? l.slice(l.lastIndexOf(":") + 1).replace(/\D/g, ""))
    .filter((t) => t.length >= 8 && t.length <= 15);
  return [...new Set(tels)].slice(0, 5);
}

function nomeDoVcard(vcard: string | null): string | null {
  const fn = vcard?.split(/\r?\n/).find((l) => /^FN[;:]/i.test(l));
  return fn ? s(fn.slice(fn.indexOf(":") + 1).trim(), 120) : null;
}

/** O segredo da mensagem (32 bytes), em base64. */
function segredoDaMensagem(v: unknown): string | null {
  const b = bytesDe(v);
  return b && b.length === 32 ? b.toString("base64") : null;
}

/** Localização, contato, GIF e visualização única (null para mensagem sem nada disso). */
export function detalheDaMensagem(bruta: Record<string, unknown>): DetalheDaMensagemWhatsApp | null {
  const d: DetalheDaMensagemWhatsApp = {};
  // Visualização única: o invólucro (foto, vídeo ou voz) ou a marca na própria mídia.
  let externa: Record<string, unknown> = bruta;
  for (let i = 0; i < 3 && o(externa.ephemeralMessage).message; i += 1) externa = o(o(externa.ephemeralMessage).message);
  const m = desembrulhar(bruta);
  const midia = o(m.imageMessage ?? m.videoMessage ?? m.audioMessage);
  // Só foto, vídeo e voz são de visualização única: robô de empresa manda a lista e os botões dentro
  // do mesmo invólucro, só como embrulho (14/12/2026; antes o texto do menu sumia).
  const ehMidia = "imageMessage" in m || "videoMessage" in m || "audioMessage" in m || "ptvMessage" in m;
  if ((ehMidia && ("viewOnceMessage" in externa || "viewOnceMessageV2" in externa || "viewOnceMessageV2Extension" in externa)) || midia.viewOnce === true) d.visualizacaoUnica = true;
  if (o(m.videoMessage).gifPlayback === true) d.gif = true;
  // Duração do áudio, como o WhatsApp mostra antes de tocar (sem baixar o arquivo).
  const segundos = segundosDoAudio(m);
  if (segundos) d.segundos = segundos;
  const fig = o(m.stickerMessage);
  if ("stickerMessage" in m && (fig.isLottie === true || /was|lottie/i.test(String(fig.mimetype ?? "")))) d.lottie = true;
  const somDaFigurinha = o(fig.audioMessage);
  if ("stickerMessage" in m && (somDaFigurinha.directPath || somDaFigurinha.url)) {
    const s = Number(somDaFigurinha.seconds);
    d.som = Number.isInteger(s) && s > 0 && s <= 60 ? { segundos: s } : {};
  }
  const loc = o(m.locationMessage ?? m.liveLocationMessage);
  const lat = Number(loc.degreesLatitude);
  const lng = Number(loc.degreesLongitude);
  if (("locationMessage" in m || "liveLocationMessage" in m) && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    d.localizacao = { lat, lng, nome: s(loc.name, 200), endereco: s(loc.address, 300), ...("liveLocationMessage" in m ? { aoVivo: true } : {}) };
  }
  const brutos = "contactsArrayMessage" in m ? (Array.isArray(o(m.contactsArrayMessage).contacts) ? (o(m.contactsArrayMessage).contacts as unknown[]) : []) : "contactMessage" in m ? [m.contactMessage] : [];
  const contatos = brutos.slice(0, 10).flatMap((x) => {
    const vcard = s(o(x).vcard, 8000);
    const nome = s(o(x).displayName, 120) ?? nomeDoVcard(vcard);
    const telefones = telefonesDoVcard(vcard);
    return nome || telefones.length ? [{ nome: nome ?? telefones[0]!, telefones }] : [];
  });
  if (contatos.length) d.contatos = contatos;
  // Mensagem de empresa: título, rodapé, botões e lista (o texto vai no corpo da mensagem).
  const empresa = mensagemDeEmpresa(m)?.empresa;
  if (empresa && Object.keys(empresa).length > 1) d.empresa = empresa;
  const metaAi = respostaDaMetaAi(m);
  if (metaAi) d.metaAi = metaAi.fontes.length ? { fontes: metaAi.fontes } : {};
  const enquete = o(m.pollCreationMessage ?? m.pollCreationMessageV2 ?? m.pollCreationMessageV3);
  if (Array.isArray(enquete.options)) {
    const opcoes = enquete.options.flatMap((x) => (s(o(x).optionName, 100) ? [s(o(x).optionName, 100)!] : [])).slice(0, 12);
    if (opcoes.length) {
      const segredo = segredoDaMensagem(o(bruta.messageContextInfo).messageSecret);
      d.enquete = { opcoes, multipla: Number(enquete.selectableOptionsCount ?? 0) !== 1, ...(segredo ? { segredo } : {}) };
    }
  }
  return Object.keys(d).length ? d : null;
}

const pessoaValida = (jid: string | null | undefined) => (jid && JID_PESSOA.test(jid) ? jid : null);
/** JID sem o sufixo do aparelho (…:12@…). */
const semAparelho = (jid: string) => jid.replace(/:\d+@/, "@");

/** Conversa com pessoa: o JID pelo número quando a Evolution manda (remoteJid ou remoteJidAlt), e o @lid à parte. */
export function jidsDaPessoa(...candidatos: Array<string | null | undefined>): { jid: string | null; lid: string | null } {
  const validos = candidatos.map(pessoaValida).filter((j): j is string => j !== null).map(semAparelho);
  const numero = validos.find((j) => j.endsWith("@s.whatsapp.net")) ?? null;
  const lid = validos.find((j) => j.endsWith("@lid")) ?? null;
  return { jid: numero ?? lid, lid };
}

/** Status (story) de um contato ou meu: o que tem (texto, foto, vídeo, voz), a cor de fundo do texto e quem postou. */
function statusDoContato(instancia: string, dados: unknown): EventoWhatsApp | null {
  const p = mensagemSchema.safeParse(dados);
  if (!p.success || !p.data.message) return null;
  const k = p.data.key;
  const m = desembrulhar(p.data.message);
  if ("protocolMessage" in m) {
    const pm = o(m.protocolMessage);
    const id = s(o(pm.key).id, 128);
    const tipo = String(pm.type ?? "");
    return id && (tipo === "0" || tipo === "REVOKE") ? { tipo: "status-apagado", instancia, id } : null;
  }
  const c = conteudoDaMensagem(p.data.message);
  if (!c || c.conteudo === "outro") return null;
  const ts = Number(p.data.messageTimestamp);
  const em = Number.isFinite(ts) && ts > 1_000_000_000 ? new Date(ts * 1000) : new Date();
  const argb = Number(o(m.extendedTextMessage).backgroundArgb);
  const autor = k.fromMe ? null : (pessoaValida(k.participantAlt) ?? pessoaValida(k.participant));
  if (!k.fromMe && !autor) return null;
  return {
    tipo: "status-contato",
    instancia,
    id: k.id,
    deMim: k.fromMe,
    autorJid: autor ? semAparelho(autor) : null,
    autorNome: k.fromMe ? null : s(p.data.pushName, 120),
    conteudo: (["texto", "imagem", "video", "audio"] as const).find((t) => t === c.conteudo) ?? "outro",
    texto: c.texto,
    fundo: Number.isFinite(argb) && argb !== 0 ? `#${((argb >>> 0) & 0xffffff).toString(16).padStart(6, "0")}` : null,
    em,
  };
}

/** Uma mensagem no formato da Evolution (webhook ou chat/findMessages) → evento do Omni; null se não interessa. */
export function lerMensagemEvolution(instancia: string, dados: unknown): Extract<EventoWhatsApp, { tipo: "mensagem" }> | null {
  return mensagem(instancia, dados);
}

function mensagem(instancia: string, dados: unknown): Extract<EventoWhatsApp, { tipo: "mensagem" }> | null {
  const p = mensagemSchema.safeParse(dados);
  if (!p.success || !p.data.message) return null;
  const k = p.data.key;
  const grupo = JID_GRUPO.test(k.remoteJid);
  if (!grupo && !JID_PESSOA.test(k.remoteJid)) return null; // status@broadcast, canais, etc.
  const c = conteudoDaMensagem(p.data.message);
  if (!c) return null;
  const ts = Number(p.data.messageTimestamp);
  const em = Number.isFinite(ts) && ts > 1_000_000_000 ? new Date(ts * 1000) : new Date();
  // Em grupo, o autor é o participante; em conversa com pessoa, a própria pessoa (ou eu).
  const pessoa = grupo ? null : jidsDaPessoa(k.remoteJid, k.remoteJidAlt, k.senderPn);
  const autorJid = k.fromMe ? null : grupo ? (pessoaValida(k.participantAlt) ?? pessoaValida(k.participant)) : (pessoa?.jid ?? k.remoteJid);
  const ctx = contextoDaMensagem(p.data.message, p.data.contextInfo);
  const detalhe = detalheDaMensagem(p.data.message);
  // Visualização única: nem a legenda aparece fora do celular (como no WhatsApp Web).
  if (detalhe?.visualizacaoUnica) c.texto = null;
  return {
    tipo: "mensagem",
    ...(detalhe ? { detalhe } : {}),
    ...(ctx.expiracao ? { expiracao: ctx.expiracao } : {}),
    citada: ctx.citada,
    encaminhada: ctx.encaminhada,
    mencoes: ctx.mencoes,
    instancia,
    chatJid: pessoa?.jid ?? k.remoteJid,
    lid: pessoa?.lid ?? null,
    grupo,
    telefone: grupo ? null : (telefoneDoJid(k.remoteJid) ?? telefoneDoJid(k.remoteJidAlt) ?? telefoneDoJid(k.senderPn)),
    id: k.id,
    deMim: k.fromMe,
    autorJid,
    autorNome: k.fromMe ? null : s(p.data.pushName, 120),
    ...c,
    em,
  };
}

/** contextInfo de qualquer tipo de mensagem: a citada (resposta) e se foi encaminhada. */
function contextoDaMensagem(bruta: Record<string, unknown>, deFora?: Record<string, unknown> | null): {
  citada: { id: string; texto: string | null; autorJid: string | null } | null;
  encaminhada: boolean;
  mencoes: string[];
  expiracao: number | null;
} {
  const m = desembrulhar(bruta);
  // O de dentro da mensagem (imagem, vídeo… e o texto quando vem como extendedTextMessage) e, por
  // último, o de fora (data.contextInfo): é onde a Evolution deixa o do texto que virou conversation.
  for (const ctx of [...Object.values(m).map((v) => o(o(v).contextInfo)), o(deFora)]) {
    if (!Object.keys(ctx).length) continue;
    const id = s(ctx.stanzaId, 128);
    const citadaBruta = ctx.quotedMessage && typeof ctx.quotedMessage === "object" ? (ctx.quotedMessage as Record<string, unknown>) : null;
    const c = citadaBruta ? conteudoDaMensagem(citadaBruta) : null;
    const rotulo = c && !c.texto ? ({ imagem: "Foto", video: "Vídeo", audio: "Áudio", documento: c.arquivo ?? "Arquivo", figurinha: "Figurinha", localizacao: "Localização", contato: "Contato" } as Record<string, string>)[c.conteudo] ?? null : null;
    const textoCitado = c?.texto ?? rotulo;
    return {
      citada: id ? { id, texto: textoCitado ? cortarTexto(textoCitado, 300) : null, autorJid: pessoaValida(s(ctx.participant)) } : null,
      encaminhada: ctx.isForwarded === true,
      mencoes: Array.isArray(ctx.mentionedJid)
        ? [...new Set(ctx.mentionedJid.flatMap((j) => (typeof j === "string" && /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(j) ? [j] : [])))].slice(0, 50)
        : [],
      expiracao: Number(ctx.expiration) > 0 && Number(ctx.expiration) <= 7776000 ? Number(ctx.expiration) : null,
    };
  }
  return { citada: null, encaminhada: false, mencoes: [], expiracao: null };
}

/**
 * O que não é mensagem nova mas chega como mensagem: reação, fixar/desafixar e, na
 * mensagem de protocolo, apagar para todos e editar (a Evolution também manda à parte).
 */
function eventoEspecial(instancia: string, dados: unknown): EventoWhatsApp | null {
  const p = mensagemSchema.safeParse(dados);
  if (!p.success || !p.data.message) return null;
  const k = p.data.key;
  const grupo = JID_GRUPO.test(k.remoteJid);
  if (!grupo && !JID_PESSOA.test(k.remoteJid)) return null;
  const pessoa = grupo ? null : jidsDaPessoa(k.remoteJid, k.remoteJidAlt, k.senderPn);
  const onde = { instancia, chatJid: pessoa?.jid ?? k.remoteJid, lid: pessoa?.lid ?? null };
  const m = desembrulhar(p.data.message);
  const ts = Number(p.data.messageTimestamp);
  const em = Number.isFinite(ts) && ts > 1_000_000_000 ? new Date(ts * 1000) : new Date();
  if ("reactionMessage" in m) {
    const r = o(m.reactionMessage);
    const alvo = s(o(r.key).id, 128);
    if (!alvo) return null;
    const autorJid = k.fromMe ? null : grupo ? (pessoaValida(k.participantAlt) ?? pessoaValida(k.participant)) : (pessoa?.jid ?? null);
    return { tipo: "reacao", ...onde, alvoId: alvo, deMim: k.fromMe, autorJid, autorNome: k.fromMe ? null : s(p.data.pushName, 120), emoji: typeof r.text === "string" ? cortarTexto(r.text, 16) : "", em };
  }
  if ("pollUpdateMessage" in m) {
    // A Evolution troca os hashes pelos nomes das opções e diz quem votou (pollUpdates).
    const u = o(m.pollUpdateMessage);
    const enqueteId = s(o(u.pollCreationMessageKey).id, 128);
    const escolhidas = o(u.vote).selectedOptions;
    if (!enqueteId || !Array.isArray(escolhidas)) return null;
    const opcoes = escolhidas.flatMap((x) => (typeof x === "string" && x.trim() ? [cortarTexto(x, 100)] : [])).slice(0, 12);
    // Ainda cifrado (a Evolution não achou a chave): não dá para saber a escolha.
    if (escolhidas.length && !opcoes.length) return null;
    const pelaEvolution = Array.isArray(p.data.pollUpdates) ? (p.data.pollUpdates as unknown[]).flatMap((x) => (Array.isArray(o(x).voters) ? (o(x).voters as unknown[]) : [])) : [];
    const votante = k.fromMe ? null : (pelaEvolution.map((v) => pessoaValida(typeof v === "string" ? semAparelho(v) : null)).find(Boolean) ?? (grupo ? (pessoaValida(k.participantAlt) ?? pessoaValida(k.participant)) : (pessoa?.jid ?? null)));
    return { tipo: "voto", ...onde, enqueteId, deMim: k.fromMe, votante: votante ? semAparelho(votante) : null, opcoes, em };
  }
  if ("pinInChatMessage" in m) {
    const f = o(m.pinInChatMessage);
    const id = s(o(f.key).id, 128);
    const tipo = String(f.type ?? "");
    return id ? { tipo: "fixada", ...onde, id, fixar: tipo === "1" || tipo === "PIN_FOR_ALL" } : null;
  }
  if ("protocolMessage" in m) return eventoDeProtocolo(onde, o(m.protocolMessage), em);
  return null;
}

function eventoDeProtocolo(onde: { instancia: string; chatJid: string; lid: string | null }, pm: Record<string, unknown>, em: Date): EventoWhatsApp | null {
  const tipo = String(pm.type ?? "");
  // Ligou/desligou as mensagens temporárias (na conversa com pessoa chega assim; sem chave).
  if (tipo === "3" || tipo === "EPHEMERAL_SETTING") {
    const seg = Number(pm.ephemeralExpiration ?? 0);
    return { tipo: "temporarias", ...onde, segundos: Number.isFinite(seg) && seg >= 0 ? seg : 0 };
  }
  const id = s(o(pm.key).id, 128);
  if (!id) return null;
  if (tipo === "0" || tipo === "REVOKE") return { tipo: "apagada", ...onde, id };
  if (tipo === "14" || tipo === "MESSAGE_EDIT") {
    const ed = pm.editedMessage && typeof pm.editedMessage === "object" ? conteudoDaMensagem(pm.editedMessage as Record<string, unknown>) : null;
    return ed?.texto ? { tipo: "edicao", ...onde, id, texto: ed.texto, em } : null;
  }
  return null;
}

/** Conversa do evento à parte (apagada, editada): pessoa pelo número quando der, e o @lid. */
function ondeDaChave(instancia: string, chave: Record<string, unknown>): { instancia: string; chatJid: string; lid: string | null } | null {
  const remoto = s(chave.remoteJid, 200);
  if (!remoto) return null;
  if (JID_GRUPO.test(remoto)) return { instancia, chatJid: remoto, lid: null };
  if (!JID_PESSOA.test(remoto)) return null;
  const pessoa = jidsDaPessoa(remoto, s(chave.remoteJidAlt), s(chave.senderPn));
  return { instancia, chatJid: pessoa.jid ?? remoto, lid: pessoa.lid };
}

const PRESENCA: Record<string, PresencaWhatsApp> = { composing: "digitando", recording: "gravando", available: "online", unavailable: "offline", paused: "pausado" };

const STATUS: Record<string, StatusMensagemWhatsApp> = { SERVER_ACK: "enviada", DELIVERY_ACK: "entregue", READ: "lida", PLAYED: "lida", ERROR: "erro" };

/** Corpo do webhook → eventos do Omni (lista vazia para o que não interessa). */
export function lerEventoWebhook(corpo: unknown): EventoWhatsApp[] {
  const p = z.object({ event: z.string(), instance: z.string(), data: z.unknown() }).safeParse(corpo);
  if (!p.success || !INSTANCIA_VALIDA.test(p.data.instance)) return [];
  const evento = p.data.event.toLowerCase().replaceAll("_", ".");
  const instancia = p.data.instance;
  const lista = Array.isArray(p.data.data) ? p.data.data : [p.data.data];

  if (evento === "messages.upsert" || evento === "send.message") {
    return lista
      .map((d) => (o(o(d).key).remoteJid === "status@broadcast" ? statusDoContato(instancia, d) : (mensagem(instancia, d) ?? eventoEspecial(instancia, d))))
      .filter((e): e is NonNullable<typeof e> => e !== null);
  }
  if (evento === "messages.delete") {
    return lista.flatMap((d) => {
      const chave = o(o(d).key ?? d);
      const onde = ondeDaChave(instancia, chave);
      const id = s(chave.id, 128);
      return onde && id ? [{ tipo: "apagada" as const, ...onde, id }] : [];
    });
  }
  if (evento === "messages.edited") {
    return lista.flatMap((d) => {
      const pm = o(d);
      // Status apagado por quem postou: a Evolution manda o protocolMessage por aqui, não no upsert.
      if (o(pm.key).remoteJid === "status@broadcast") {
        const id = s(o(pm.key).id, 128);
        return id && (String(pm.type ?? "") === "0" || pm.type === "REVOKE") ? [{ tipo: "status-apagado" as const, instancia, id }] : [];
      }
      const onde = ondeDaChave(instancia, o(pm.key));
      const e = onde ? eventoDeProtocolo(onde, { ...pm, type: pm.type ?? "MESSAGE_EDIT" }, new Date()) : null;
      return e ? [e] : [];
    });
  }
  if (evento === "messages.update") {
    return lista.flatMap((d) => {
      const u = z
        .object({ keyId: z.string().optional(), messageId: z.string().optional(), remoteJid: z.string(), status: z.string(), key: z.object({ id: z.string() }).loose().optional() })
        .loose()
        .safeParse(d);
      const id = u.success ? (u.data.keyId ?? u.data.key?.id ?? null) : null;
      const status = u.success ? STATUS[u.data.status] : undefined;
      return u.success && id && status ? [{ tipo: "status" as const, instancia, chatJid: u.data.remoteJid, id, status }] : [];
    });
  }
  if (evento === "group.update") {
    // [{ id, subject }], do patch-nome-do-grupo da imagem da Evolution.
    return lista.flatMap((d) => {
      const g = z.object({ id: z.string(), subject: z.string() }).loose().safeParse(d);
      const nome = g.success ? s(g.data.subject, 120)?.trim() : null;
      return g.success && nome && JID_GRUPO.test(g.data.id) ? [{ tipo: "nome-do-grupo" as const, instancia, chatJid: g.data.id, nome }] : [];
    });
  }
  if (evento === "groups.upsert") {
    // O Baileys só o manda quando este número entra num grupo (grupo novo ou não), com os dados do grupo inteiros.
    return lista.flatMap((d) => {
      const g = o(d);
      const id = s(g.id, 64);
      // A comunidade em si não é conversa; os grupos dela chegam cada um no seu evento.
      if (!id || !JID_GRUPO.test(id) || g.isCommunity === true) return [];
      // O WhatsApp pode mandar só o @lid: o número vem da lista de participantes.
      const pessoa = (...candidatos: unknown[]) => {
        const r = jidsDaPessoa(...candidatos.map((c) => s(c, 64)));
        const lid = r.lid ?? (r.jid?.endsWith("@lid") ? r.jid : null);
        if (r.jid && r.jid !== lid) return { numero: r.jid, lid };
        const p = lid && Array.isArray(g.participants) ? g.participants.map(o).find((x) => x.id === lid) : undefined;
        return { numero: pessoaValida(s(p?.phoneNumber, 64)), lid };
      };
      const autor = pessoa(g.authorPn, g.author);
      return [{ tipo: "entrada-no-grupo" as const, instancia, chatJid: id, nome: s(g.subject, 120)?.trim() || null, autor: autor.numero, autorLid: autor.lid, criador: pessoa(g.ownerPn, g.owner).numero }];
    });
  }
  if (evento === "presence.update") {
    // { id: conversa, presences: { [quem]: { lastKnownPresence, lastSeen? } } }
    const p = z.object({ id: z.string(), presences: z.record(z.string(), z.object({ lastKnownPresence: z.string(), lastSeen: z.number().nullish() }).loose()) }).loose().safeParse(lista[0]);
    if (!p.success) return [];
    const conversa = p.data.id.replace(/:\d+@/, "@");
    if (!JID_GRUPO.test(conversa) && !JID_PESSOA.test(conversa)) return [];
    return Object.entries(p.data.presences)
      .slice(0, 50)
      .flatMap(([quem, v]) => {
        const jid = quem.replace(/:\d+@/, "@");
        const estado = PRESENCA[v.lastKnownPresence];
        if (!estado || !JID_PESSOA.test(jid)) return [];
        const visto = v.lastSeen && v.lastSeen > 1e9 && v.lastSeen < 1e10 ? new Date(v.lastSeen * 1000) : null;
        return [{ tipo: "presenca" as const, instancia, chatJid: conversa, lid: null, quem: jid, estado, visto }];
      });
  }
  if (evento === "connection.update") {
    const c = z.object({ state: z.string(), wuid: z.string().nullable().optional(), profileName: z.string().nullable().optional(), statusReason: z.unknown().optional() }).loose().safeParse(lista[0]);
    const estados: Record<string, "conectado" | "conectando" | "desconectado"> = { open: "conectado", connecting: "conectando", close: "desconectado" };
    const estado = c.success ? estados[c.data.state] : undefined;
    const codigo = Number(c.data?.statusReason);
    const motivo = estado === "desconectado" && Number.isInteger(codigo) && codigo >= 100 && codigo < 1000 ? codigo : null;
    return c.success && estado ? [{ tipo: "conexao", instancia, estado, telefone: telefoneDoJid(c.data.wuid), nomePerfil: s(c.data.profileName, 120), motivo }] : [];
  }
  return [];
}
