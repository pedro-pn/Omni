// Ponte de ações do Omni dentro da Evolution (Baileys): o que o WhatsApp faz e a Evolution
// 2.3.7 não expõe em rota — a agenda do celular (nome salvo separado do nome de perfil),
// adicionar/editar contato (salva no celular, vale em todos os aparelhos), fixar conversa,
// favoritar e fixar mensagem. Só na rede interna do compose, com token; desligada sem
// OMNI_ACOES_TOKEN. Cada linha é achada pelo número da sessão (creds.me).
import { createServer } from 'node:http';
import { createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const PESSOA = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;
const GRUPO = /^[\d-]{6,40}@g\.us$/;
const ID = /^[A-Za-z0-9_-]{4,128}$/;
// Pedidos pequenos; o envio numa conversa temporária leva o arquivo (até 16 MB em base64).
const MAX_CORPO = 23 * 1024 * 1024;
// Arquivo grande (02/12/2026): em fluxo em POST /v1/arquivo (sem base64 nem JSON), mandado como
// documento. Até 2 GB, o limite do WhatsApp (16/12/2026; antes 500 MB — precisa do
// patch-midia-em-fluxo: sem ele, o Baileys põe o arquivo na memória e derruba a Evolution).
export const MAX_ARQUIVO = 2 * 1024 * 1024 * 1024;
// O pedido só termina quando a cifragem leu o arquivo inteiro, no ritmo do disco (o Node corta em 5 min).
const RECEBER_MS = 60 * 60_000;
const MIME = /^[\w.+-]+\/[\w.+-]+$/;
// Mensagens temporárias: as durações que o WhatsApp oferece (24 h, 7 e 90 dias).
const DURACOES = new Set([86400, 604800, 7776000]);
const SEMPRE = -1;
// Privacidade: os campos e os valores que o WhatsApp aceita (um por vez, sem reiniciar a conexão).
const PRIVACIDADE = {
  last: ['all', 'contacts', 'contact_blacklist', 'none'],
  online: ['all', 'match_last_seen'],
  profile: ['all', 'contacts', 'contact_blacklist', 'none'],
  status: ['all', 'contacts', 'contact_blacklist', 'none'],
  readreceipts: ['all', 'none'],
  groupadd: ['all', 'contacts', 'contact_blacklist'],
};
const MUDAR_PRIVACIDADE = {
  last: 'updateLastSeenPrivacy', online: 'updateOnlinePrivacy', profile: 'updateProfilePicturePrivacy',
  status: 'updateStatusPrivacy', readreceipts: 'updateReadReceiptsPrivacy', groupadd: 'updateGroupsAddPrivacy',
};
const digitos = (s) => String(s ?? '').replace(/\D/g, '');
const SETE_DIAS = 7 * 24 * 3600;
// Presença: "online" vale 45 s depois da última renovação (a tela renova a cada 20 s enquanto a
// pessoa usa o Omni); "ausente" encurta para 3 s (outra aba ainda pode renovar).
const ONLINE_MS = 45_000;
const AUSENTE_MS = 3_000;
const ESTADO_NA_CONVERSA = { digitando: 'composing', gravando: 'recording', pausado: 'paused' };
// Recibos de leitura das minhas mensagens nos grupos (o Baileys emite; a Evolution não repassa):
// guardados na memória, por número, até este tanto de mensagens (as mais antigas saem).
const MAX_RECIBOS = 20_000;
const semAparelho = (j) => String(j ?? '').replace(/:\d+@/, '@');

// O que a ponte manda numa conversa entra na conversa de quem mandou (09/12/2026). O Baileys da
// Evolution roda com emitOwnEvents desligado (a Evolution guarda o que ela mesma manda): o que sai
// pelo socket da ponte não voltava como messages.upsert, a Evolution não guardava nem avisava o
// Omni, e o GIF (e a mensagem na conversa temporária, o arquivo grande) saía para o contato mas
// não aparecia no chat de quem mandou — nem abria a mídia, que o Omni lê da Evolution. Emite o
// que o Baileys emitiria com emitOwnEvents ('append'), como a Evolution faz com a resposta
// automática das chamadas; ela guarda, manda ao webhook e acompanha os recibos.
export function avisarQueSaiu(sock, msg) {
  if (!msg?.key?.id || !msg.message) return;
  try {
    sock.ev?.emit?.('messages.upsert', { messages: [msg], type: 'append' });
  } catch {
    // Só o registro no Omni depende disto: a mensagem já saiu.
  }
}

// Os destinatários de um status (o meu e a revogação dele): os contatos da lista, de 250 em 250, e o
// meu número no primeiro lote, como faz o celular — o Baileys manda a chave do status aos aparelhos de
// quem está na lista (menos este); sem o meu número, o celular e o WhatsApp Web do dono recebiam o
// status sem a chave, pediam reenvio e não o mostravam (07/12/2026).
//
// Lotes de 250 (09/12/2026; antes de 10, como a Evolution): cada lote é um envio à parte, e o Baileys
// cifra o status de novo em cada envio, avançando um passo da chave do status. Com uma agenda de 3 mil
// contatos eram 317 passos por status: o Baileys de quem recebe (o Omni dos colegas) decifra com o
// estado mais antigo que guardou e, passados 2000 passos, recusava ("Over 2000 messages into the
// future"); e o envio inteiro levava mais que os 180 s que o Omni espera. 250 é o porte de um grupo
// grande (o primeiro envio a um grupo de 1024 já leva a chave a todos os aparelhos num envio só).
export const POR_LOTE_STATUS = 250;
// Os lotes depois do primeiro saem em segundo plano, um por vez (23/12/2026; antes, dois): cada lote abre
// na memória a sessão de ~650 aparelhos, e o Baileys já os põe em fila — dois juntos só gastavam mais.
const LOTES_SIMULTANEOS = 1;
function lotesDoStatus(lista, euComAparelho) {
  const eu = semAparelho(euComAparelho);
  const contatos = Array.isArray(lista) ? [...new Set(lista.filter((j) => typeof j === 'string' && PESSOA.test(j) && j !== eu))].slice(0, 5000) : [];
  const lotes = [];
  for (let i = 0; i < contatos.length; i += POR_LOTE_STATUS) lotes.push(contatos.slice(i, i + POR_LOTE_STATUS));
  if (PESSOA.test(eu)) {
    if (lotes.length) lotes[0] = [eu, ...lotes[0]];
    else lotes.push([eu]);
  }
  return { contatos, lotes };
}

/**
 * Voto cifrado de enquete, o mesmo caminho do decryptPollVote do Baileys ao contrário: a chave sai
 * do segredo da enquete e de quem criou/vota; as opções vão como SHA-256 do nome.
 */
export function cifrarVoto({ enqueteId, criador, votante, segredo, opcoes, encode }) {
  const sign = Buffer.concat([Buffer.from(enqueteId), Buffer.from(criador), Buffer.from(votante), Buffer.from('Poll Vote'), Buffer.from([1])]);
  const key0 = createHmac('sha256', Buffer.alloc(32)).update(segredo).digest();
  const chave = createHmac('sha256', key0).update(sign).digest();
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chave, iv);
  cifra.setAAD(Buffer.from(`${enqueteId}\u0000${votante}`));
  const claro = encode({ selectedOptions: opcoes.map((o) => createHash('sha256').update(o).digest()) });
  return { encPayload: Buffer.concat([cifra.update(claro), cifra.final(), cifra.getAuthTag()]), encIv: iv };
}

/**
 * Resposta a uma mensagem de empresa (robô de atendimento), no formato que o WhatsApp manda quando
 * alguém toca na opção (14/12/2026): lista → listResponseMessage (o id da linha), botões →
 * buttonsResponseMessage, modelo → templateButtonReplyMessage (com a posição do botão) e fluxo nativo
 * → interactiveResponseMessage. O robô lê o id; escrever o texto da opção não vale (ele não entende).
 * null para o que não se responde assim.
 */
export function respostaDeOpcao({ formato, opcaoId, texto, descricao, indice, lista } = {}) {
  const t = typeof texto === 'string' ? texto.trim().slice(0, 256) : '';
  const id = typeof opcaoId === 'string' ? opcaoId.slice(0, 256) : '';
  if (!t) return null;
  switch (formato) {
    case 'lista': {
      const d = typeof descricao === 'string' && descricao.trim() ? descricao.trim().slice(0, 300) : null;
      return { listResponseMessage: { title: t, listType: 1, singleSelectReply: { selectedRowId: id }, ...(d ? { description: d } : {}) } };
    }
    case 'botoes':
      return { buttonsResponseMessage: { selectedButtonId: id, selectedDisplayText: t, type: 1 } };
    case 'modelo': {
      const i = Number(indice);
      return { templateButtonReplyMessage: { selectedId: id, selectedDisplayText: t, selectedIndex: Number.isInteger(i) && i >= 0 && i < 100 ? i : 0 } };
    }
    case 'fluxo':
      // A lista do fluxo (single_select) e o botão de resposta rápida (quick_reply).
      return { interactiveResponseMessage: { body: { text: t, format: 0 }, nativeFlowResponseMessage: { name: lista === true ? 'single_select' : 'quick_reply', paramsJson: JSON.stringify({ id }), version: 3 } } };
    default:
      return null;
  }
}
// Id da mensagem citada na resposta: o das mensagens de empresa pode trazer ponto e base64.
const ID_CITADA = /^[\w.:=+/-]{4,200}$/;

// Coleção do app state com os contatos salvos (contactAction), e as das ações que a ponte altera.
const COLECAO_CONTATOS = 'critical_unblock_low';
const OP_REMOVE = 1;
const versaoNum = (v) => Number(v?.toString?.() ?? v ?? 0) || 0;

/** Peças do Baileys da imagem (lib/omni-chamada/acoes.mjs → lib/Utils, WAProto). Nos testes, injetadas. */
async function baileysDaImagem() {
  const [u, w] = await Promise.all([import('../Utils/index.js'), import('../../WAProto/index.js')]);
  return { extractSyncdPatches: u.extractSyncdPatches, downloadExternalPatch: u.downloadExternalPatch, aesDecrypt: u.aesDecrypt, hkdf: u.hkdf, downloadContentFromMessage: u.downloadContentFromMessage, generateWAMessageFromContent: u.generateWAMessageFromContent, prepareWAMessageMedia: u.prepareWAMessageMedia, proto: w.proto };
}

// ——— Figurinhas com som (18/12/2026) ———
// O WhatsApp manda a figurinha com som em Message.audioStickerMessage (campo 134) → stickerMessage, com o
// som em StickerMessage.audioMessage (campo 26); o Baileys da imagem só conhece os campos com o
// patch-figurinha-com-som (deploy/evolution). Os limites são os do WhatsApp Web (WAWebSoundStickerUtils).
export const MAX_SOM_DA_FIGURINHA = 1_000_000;
export const MAX_SEGUNDOS_DO_SOM = 30;
// O que a ponte converte com o ffmpeg da imagem: até 16 MB de origem; do vídeo, até 8 s de animação.
export const MAX_ORIGEM_DA_FIGURINHA = 16 * 1024 * 1024;
const SEGUNDOS_DO_VIDEO = 8;
const MAX_FIGURINHA_ANIMADA = 1024 * 1024;
const CONVERSOES_SIMULTANEAS = 2;
const FFMPEG_MS = 60_000;

/** O tipo do som que o WhatsApp toca na figurinha: Ogg Opus ou MP4/M4A (o resto o WhatsApp Web descarta). */
export function tipoDoSom(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (b.toString('latin1', 0, 4) === 'OggS' && b.subarray(0, 512).includes('OpusHead')) return 'audio/ogg; codecs=opus';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  return null;
}

/** Duração de um Ogg Opus em segundos (posição da última página menos o pre-skip, a 48 kHz); null se não lê. */
export function segundosDoOgg(b) {
  if (!Buffer.isBuffer(b)) return null;
  const cabeca = b.indexOf('OpusHead');
  const ultima = b.lastIndexOf('OggS');
  if (cabeca < 0 || ultima < 0 || ultima + 14 > b.length) return null;
  const preSkip = b.readUInt16LE(cabeca + 10);
  const posicao = Number(b.readBigUInt64LE(ultima + 6));
  const s = (posicao - preSkip) / 48_000;
  return Number.isFinite(s) && s > 0 ? s : null;
}

/** WebP com animação (VP8X com a marca de animação). */
export function webpAnimada(b) {
  return Buffer.isBuffer(b) && b.length > 21 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.toString('latin1', 12, 16) === 'VP8X' && (b[20] & 0x02) !== 0;
}

/** Os campos de uma mensagem protobuf (sem o esquema): número, tipo e o valor (bytes ou número). */
function camposProto(b) {
  const campos = [];
  let i = 0;
  const varint = () => {
    let v = 0n;
    for (let d = 0n; d < 70n; d += 7n) {
      if (i >= b.length) throw new Error('fim');
      const x = b[i++];
      v |= BigInt(x & 0x7f) << d;
      if (!(x & 0x80)) return v;
    }
    throw new Error('varint');
  };
  while (i < b.length) {
    const chave = varint();
    const numero = Number(chave >> 3n);
    const tipo = Number(chave & 7n);
    if (tipo === 0) campos.push({ numero, valor: varint() });
    else if (tipo === 2) {
      const n = Number(varint());
      if (i + n > b.length) throw new Error('fim');
      campos.push({ numero, valor: b.subarray(i, i + n) });
      i += n;
    } else if (tipo === 1) i += 8;
    else if (tipo === 5) i += 4;
    else throw new Error('tipo');
  }
  return campos;
}

/**
 * O som de uma figurinha favorita do celular: SyncActionData.value (2) → stickerAction (33) → audio (14,
 * StickerAudio: url 1, mimetype 2, seconds 5, mediaKey 7, directPath 9). O Baileys da imagem não conhece o
 * campo; lido dos bytes já decifrados. null quando não há som (ou não se lê).
 */
export function somDaFavorita(claro) {
  try {
    const um = (campos, n) => campos.find((c) => c.numero === n)?.valor;
    const valor = um(camposProto(Buffer.from(claro)), 2);
    const acao = Buffer.isBuffer(valor) ? um(camposProto(valor), 33) : null;
    const audio = Buffer.isBuffer(acao) ? um(camposProto(acao), 14) : null;
    if (!Buffer.isBuffer(audio)) return null;
    const c = camposProto(audio);
    const texto = (n) => (Buffer.isBuffer(um(c, n)) ? um(c, n).toString('utf8') : null);
    const mediaKey = um(c, 7);
    const directPath = texto(9);
    if (!Buffer.isBuffer(mediaKey) || mediaKey.length !== 32 || !directPath) return null;
    const segundos = typeof um(c, 5) === 'bigint' ? Number(um(c, 5)) : null;
    return { url: texto(1), directPath, mediaKey: Buffer.from(mediaKey), mimetype: (texto(2) ?? 'audio/ogg; codecs=opus').slice(0, 60), segundos };
  } catch {
    return null;
  }
}

/** O ffmpeg da imagem da Evolution (@ffmpeg-installer, o mesmo que ela usa nos áudios). */
function ffmpegDaImagem() {
  try {
    return createRequire(import.meta.url)('@ffmpeg-installer/ffmpeg').path;
  } catch {
    return null;
  }
}

function rodarFfmpeg(ffmpeg, args) {
  return new Promise((ok, falhou) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let erro = '';
    const relogio = setTimeout(() => p.kill('SIGKILL'), FFMPEG_MS);
    p.stderr.on('data', (d) => (erro = (erro + d).slice(-2000)));
    p.on('error', (e) => (clearTimeout(relogio), falhou(e)));
    p.on('close', (codigo) => (clearTimeout(relogio), codigo === 0 ? ok() : falhou(Object.assign(new Error('conversao_falhou'), { status: 422, detalhe: erro }))));
  });
}

/**
 * Prepara a figurinha com som a partir do que a pessoa escolheu: de um vídeo, a animação (WebP animado,
 * 512×512 com fundo transparente, até 8 s) e o som dele; de um áudio (arquivo ou gravação do navegador),
 * só o som. O som sai em Ogg Opus mono (o que o WhatsApp grava), até 30 s e 1 MB.
 */
export async function prepararFigurinha({ ffmpeg, origem, video, inicio = 0 }) {
  if (!ffmpeg) throw Object.assign(new Error('indisponivel'), { status: 501 });
  const pasta = await mkdtemp(join(tmpdir(), 'omni-figurinha-'));
  try {
    const entrada = join(pasta, 'origem');
    await writeFile(entrada, origem);
    const corte = ['-ss', String(Math.max(0, Math.min(3600, Number(inicio) || 0)))];
    const duracao = video ? SEGUNDOS_DO_VIDEO : MAX_SEGUNDOS_DO_SOM;
    const somArq = join(pasta, 'som.ogg');
    let som = null;
    try {
      await rodarFfmpeg(ffmpeg, [...corte, '-i', entrada, '-t', String(duracao), '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', somArq]);
      som = await readFile(somArq);
    } catch (e) {
      if (!video) throw Object.assign(new Error('sem_som'), { status: 422 });
      void e; // vídeo sem som: a pessoa escolhe outro som
    }
    if (som && (som.length > MAX_SOM_DA_FIGURINHA || !tipoDoSom(som))) throw Object.assign(new Error('som_invalido'), { status: 422 });
    const segundos = som ? segundosDoOgg(som) : null;
    if (som && !segundos) throw Object.assign(new Error('sem_som'), { status: 422 });
    let imagem = null;
    if (video) {
      // Menos quadros e qualidade até caber (o WhatsApp recusa figurinha animada grande).
      for (const [fps, q, s] of [[12, 50, SEGUNDOS_DO_VIDEO], [10, 35, SEGUNDOS_DO_VIDEO], [8, 25, 6], [6, 20, 4]]) {
        const saida = join(pasta, `figurinha-${fps}.webp`);
        await rodarFfmpeg(ffmpeg, [
          ...corte, '-i', entrada, '-t', String(s), '-an',
          '-vf', `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
          '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', String(q), '-loop', '0', '-f', 'webp', saida,
        ]).catch(() => {
          throw Object.assign(new Error('video_invalido'), { status: 422 });
        });
        const b = await readFile(saida);
        if (b.length <= MAX_FIGURINHA_ANIMADA / 2 || (q === 20 && b.length <= MAX_FIGURINHA_ANIMADA)) {
          imagem = b;
          break;
        }
      }
      if (!imagem) throw Object.assign(new Error('grande_demais'), { status: 413 });
    }
    return { imagem, som, segundos: segundos ? Math.min(MAX_SEGUNDOS_DO_SOM, Math.max(1, Math.ceil(segundos))) : null };
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

// Ligações do celular (02/12/2026): resultado do CallLogRecord do WhatsApp → o do Omni.
const CHAMADA = { CONECTADA: 0, RECUSADA: 1, CANCELADA: 2, ATENDIDA_EM_OUTRO: 3, PERDIDA: 4, AGENDADA: 7, EM_ANDAMENTO: 10 };
const MAX_LIGACOES = 10_000;
const ID_LIGACAO = /^[A-Za-z0-9_.:-]{4,128}$/;
const numero = (v) => Number(v?.toString?.() ?? v ?? 0) || 0;

/**
 * Uma ligação do histórico (HistorySync.callLogRecords) ou do app state (call_log) no formato do
 * Omni; null para ligação de grupo, por link, agendada, em andamento ou sem dados que se confiram.
 * `eu`: os meus JIDs (telefone e @lid) — o outro é quem ligou (recebida) ou o participante que
 * não sou eu (feita). `inicio` em segundos (aceita milissegundos); `duracao` em segundos.
 */
export function ligacaoDoRegistro(r, eu) {
  if (!r || r.groupJid || r.isCallLink) return null;
  const callId = String(r.callId ?? '');
  if (!ID_LIGACAO.test(callId)) return null;
  const resultado = numero(r.callResult);
  if (resultado === CHAMADA.AGENDADA || resultado === CHAMADA.EM_ANDAMENTO) return null;
  const recebida = Boolean(r.isIncoming);
  const meus = new Set(eu.filter(Boolean));
  const participantes = (r.participants ?? []).map((p) => semAparelho(p?.userJid));
  const candidatos = recebida ? [semAparelho(r.callCreatorJid), ...participantes] : [...participantes, semAparelho(r.callCreatorJid)];
  const jid = candidatos.find((j) => PESSOA.test(j) && !meus.has(j));
  if (!jid) return null;
  let inicio = numero(r.startTime);
  if (inicio > 1e12) inicio = Math.floor(inicio / 1000);
  if (inicio < 1e9 || inicio > Date.now() / 1000 + 86_400) return null;
  const naoAtendida = resultado === CHAMADA.PERDIDA || resultado === CHAMADA.CANCELADA;
  return {
    callId,
    jid,
    recebida,
    video: Boolean(r.isVideo),
    resultado:
      resultado === CHAMADA.CONECTADA ? 'atendida'
      : resultado === CHAMADA.ATENDIDA_EM_OUTRO ? 'atendida_em_outro'
      : resultado === CHAMADA.RECUSADA ? 'recusada'
      : naoAtendida ? (recebida ? 'perdida' : 'nao_atendida')
      : 'falhou',
    inicio,
    duracao: Math.min(172_800, Math.max(0, Math.round(numero(r.duration)))),
  };
}

/** Os meus JIDs na sessão: o do telefone e o @lid. */
function meusJids(sock) {
  const me = sock.authState?.creds?.me;
  const tel = digitos(String(me?.id ?? '').split(':')[0].split('@')[0]);
  const lid = digitos(String(me?.lid ?? '').split(':')[0].split('@')[0]);
  return [tel ? `${tel}@s.whatsapp.net` : null, lid ? `${lid}@lid` : null];
}

// Tiques das minhas mensagens (02/12/2026). Status do Baileys: 3 entregue, 4 lida, 5 ouvida.
const ENTREGUE = 3;
const LIDA = 4;
const OUVIDA = 5;
// A Evolution só repassa o status de uma mensagem que já está no banco dela (senão, "Original message
// not found for update. Skipping."); o mesmo vale para o Omni. O status que chega antes (o celular de
// quem recebe responde em milissegundos) se perdia: a ponte emite de novo depois de um tempo (a
// Evolution só descarta repetição no mesmo segundo).
const REEMITIR_MS = [5000, 30_000];
const MAX_TIQUES = 20_000;
const PARTICIPANTES_MS = 10 * 60_000;

/** Tique do grupo como no WhatsApp: lida quando todos leram, entregue quando todos receberam (sem contar eu). */
export function tiqueDoGrupo(recibos, participantes, eu = new Set()) {
  if (!Number.isInteger(participantes) || participantes < 1) return 0;
  const lista = [...recibos].filter(([quem]) => !eu.has(quem)).map(([, r]) => r);
  if (lista.filter((r) => r.lida).length >= participantes) return LIDA;
  if (lista.filter((r) => r.entregue || r.lida).length >= participantes) return ENTREGUE;
  return 0;
}

export class PonteDeAcoes {
  constructor({ token, port = 8099, host = '127.0.0.1', hostname = '127.0.0.1', escutar = true, baileys = null, ffmpeg = undefined, sharp = undefined }) {
    if (typeof token !== 'string' || token.length < 32 || !Number.isInteger(port) || port < 1024 || port > 65535 ||
        !['127.0.0.1', '0.0.0.0'].includes(host) || !/^[a-z0-9][a-z0-9.-]{0,62}$/.test(hostname)) throw new Error('invalid_acoes_config');
    this.token = token;
    this.esperado = `${hostname}:${port}`;
    this.linhas = new Map(); // ws -> { sock, contatos (do histórico): Map<jid, contato> }
    this.recibos = new Map(); // telefone -> Map<id da mensagem, Map<quem, { entregue, lida }>>
    this.tiquesEmitidos = new Map(); // "<id>:<status>" -> true (os que a ponte emitiu; o ouvinte não repete)
    this.tiqueDoGrupoEmitido = new Map(); // id -> maior status já emitido pelo total do grupo
    this.participantes = new Map(); // jid do grupo -> { n (sem eu), em }
    this.statusSaindo = new Map(); // "<telefone>:<id>" -> { parar, fim } (lotes de um status ou revogação em segundo plano)
    // Ligações do histórico do pareamento, por telefone (sobrevivem a uma reconexão até o worker ler).
    this.ligacoesDoHistorico = new Map(); // telefone -> Map<callId, ligação>
    this.baileys = baileys ? async () => baileys : baileysDaImagem;
    // Figurinhas com som: o ffmpeg e o sharp da imagem (nos testes, injetados).
    this.ffmpeg = ffmpeg === undefined ? ffmpegDaImagem() : ffmpeg;
    this.sharp = sharp;
    this.convertendo = 0;
    if (escutar) {
      this.http = createServer({ requestTimeout: RECEBER_MS }, (req, res) => void this.atender(req, res));
      this.http.listen(port, host);
    }
  }

  attach(sock) {
    const linha = { sock, contatos: new Map(), eventos: 0, comNome: 0, historico: false };
    this.linhas.set(sock.ws, linha);
    // Só o que vem da agenda (contactAction e o histórico) traz `name`; o nome de perfil vem em `notify`.
    // Apagar só pela agenda (contacts.upsert vem do contactAction da coleção dos contatos): o
    // histórico das conversas traz um "contato" por conversa com `name` vazio quando a conversa não
    // tem o nome — tratado como apagado, tirava da lista quem a agenda tinha acabado de trazer.
    const guardar = (lista, podeApagar) => {
      for (const c of lista ?? []) {
        linha.eventos += 1;
        if (!c?.id || !PESSOA.test(String(c.id)) || !Object.prototype.hasOwnProperty.call(c, 'name')) continue;
        if (c.name) linha.comNome += 1;
        const nome = typeof c.name === 'string' ? c.name.trim().slice(0, 120) : '';
        if (nome && digitos(nome) !== digitos(String(c.id).split('@')[0])) {
          const antes = linha.contatos.get(c.id);
          linha.contatos.set(c.id, { jid: c.id, lid: c.lid ?? antes?.lid ?? null, telefone: c.phoneNumber ?? antes?.telefone ?? null, nome });
        } else if (podeApagar) linha.contatos.delete(c.id);
      }
    };
    // Quem recebeu e quem leu as minhas mensagens nos grupos ("Dados da mensagem").
    sock.ev.on('message-receipt.update', (lista) => {
      const tel = digitos(sock.authState?.creds?.me?.id?.split(':')[0]?.split('@')[0]);
      if (!tel || !Array.isArray(lista)) return;
      let porMensagem = this.recibos.get(tel);
      if (!porMensagem) this.recibos.set(tel, (porMensagem = new Map()));
      for (const u of lista) {
        const id = u?.key?.id;
        const quem = semAparelho(u?.receipt?.userJid);
        if (!ID.test(String(id ?? '')) || !PESSOA.test(quem)) continue;
        let r = porMensagem.get(id);
        if (!r) {
          if (porMensagem.size >= MAX_RECIBOS) porMensagem.delete(porMensagem.keys().next().value);
          porMensagem.set(id, (r = new Map()));
        }
        const antes = r.get(quem) ?? { entregue: null, lida: null };
        r.set(quem, { entregue: u.receipt.receiptTimestamp ?? antes.entregue ?? u.receipt.readTimestamp ?? null, lida: u.receipt.readTimestamp ?? antes.lida });
        // Grupo: o Baileys só manda o recibo de cada um; o tique da mensagem sai do total.
        if (u.key?.fromMe && GRUPO.test(String(u.key.remoteJid ?? ''))) void this.conferirTiqueDoGrupo(sock, u.key, r).catch(() => {});
      }
    });
    // Conversa com pessoa: o status da minha mensagem vai de novo daqui a pouco (ver REEMITIR_MS).
    sock.ev.on('messages.update', (lista) => {
      if (!Array.isArray(lista)) return;
      for (const u of lista) {
        const status = u?.update?.status;
        const id = String(u?.key?.id ?? '');
        if (!u?.key?.fromMe || !PESSOA.test(String(u.key.remoteJid ?? '')) || ![ENTREGUE, LIDA, OUVIDA].includes(status) || !ID.test(id)) continue;
        if (this.tiquesEmitidos.has(`${id}:${status}`)) continue; // é o que a própria ponte emitiu
        this.marcarTique(`${id}:${status}`);
        this.reemitir(sock, u.key, status);
      }
    });
    sock.ev.on('contacts.upsert', (l) => guardar(l, true));
    sock.ev.on('contacts.update', (l) => guardar(l, false));
    // Histórico do pareamento: traz os contatos com o nome da agenda (só acrescenta).
    sock.ev.on('messaging-history.set', (h) => {
      if (Array.isArray(h?.contacts) && h.contacts.length) linha.historico = true;
      guardar(h?.contacts, false);
      // Ligações de antes do Omni (só com o patch-historico-ligacoes da imagem).
      if (Array.isArray(h?.callLogRecords) && h.callLogRecords.length) {
        const tel = digitos(sock.authState?.creds?.me?.id?.split(':')[0]?.split('@')[0]);
        if (!tel) return;
        let guardadas = this.ligacoesDoHistorico.get(tel);
        if (!guardadas) this.ligacoesDoHistorico.set(tel, (guardadas = new Map()));
        const eu = meusJids(sock);
        for (const r of h.callLogRecords) {
          const lig = ligacaoDoRegistro(r, eu);
          if (!lig || (guardadas.size >= MAX_LIGACOES && !guardadas.has(lig.callId))) continue;
          guardadas.set(lig.callId, lig);
        }
      }
    });
    sock.ev.on('connection.update', (u) => {
      if (u.connection === 'close') {
        if (linha.relogio) clearInterval(linha.relogio);
        this.linhas.delete(sock.ws);
      }
    });
    return sock;
  }

  linha(telefone) {
    const n = digitos(telefone);
    const abertas = [...this.linhas.values()].filter((l) => l.sock.ws?.isOpen && digitos(l.sock.authState?.creds?.me?.id?.split(':')[0]?.split('@')[0]) === n);
    if (!n || abertas.length !== 1) throw Object.assign(new Error('linha_indisponivel'), { status: 409 });
    return abertas[0];
  }

  /**
   * A agenda inteira, lida do servidor do WhatsApp SEM mexer no estado de sincronização do Baileys:
   * baixa a coleção dos contatos (snapshot e as alterações depois dele) e abre registro por
   * registro, pulando o que não abre. O resync do Baileys aborta a coleção inteira por um único
   * registro que não decifra ("bad decrypt" — registros estragados ficam no servidor e voltam a
   * cada pareamento; corrigido só no Baileys rc10, #2456) e, ao falhar, zera o estado local.
   */
  /**
   * Uma coleção do app state, lida do servidor SEM mexer no estado do Baileys (snapshot e as
   * alterações depois dele), registro por registro, pulando o que não abre. `aoRegistro` recebe a
   * operação (SET/REMOVE), o índice e o valor da ação de cada registro.
   */
  async lerColecao(linha, colecao, aoRegistro) {
    const B = await this.baileys();
    const chaves = new Map();
    const chaveDe = async (idBytes) => {
      const id = Buffer.from(idBytes).toString('base64');
      if (!chaves.has(id)) {
        const k = (await linha.sock.authState.keys.get('app-state-sync-key', [id]))?.[id];
        // As chaves da mutação (mesma derivação do Baileys: HKDF de 160 bytes).
        // A Evolution 2.3.7 grava keyData como texto base64 (toJSON do protobuf); com o patch da imagem
        // volta como bytes. Aceita os dois.
        const bytes = typeof k?.keyData === 'string' ? Buffer.from(k.keyData, 'base64') : k?.keyData ? Buffer.from(k.keyData) : null;
        const e = bytes?.length ? Buffer.from(await B.hkdf(bytes, 160, { info: 'WhatsApp Mutation Keys' })) : null;
        chaves.set(id, e ? { valueEncryptionKey: e.subarray(32, 64) } : null);
      }
      return chaves.get(id);
    };
    const d = { registros: 0, ignorados: 0, semChave: 0 };
    const aplicar = async (operacao, record) => {
      d.registros += 1;
      try {
        const k = await chaveDe(record.keyId.id);
        if (!k) {
          d.semChave += 1;
          return;
        }
        const blob = Buffer.from(record.value.blob);
        const claro = B.aesDecrypt(blob.subarray(0, -32), k.valueEncryptionKey);
        const acao = B.proto.SyncActionData.decode(claro);
        aoRegistro(operacao, JSON.parse(Buffer.from(acao.index).toString()), acao.value ?? {}, claro);
      } catch {
        d.ignorados += 1; // registro que não abre: pula, os outros valem
      }
    };
    let versao = 0;
    for (let volta = 0; volta < 30; volta += 1) {
      const resposta = await linha.sock.query({
        tag: 'iq',
        attrs: { to: 's.whatsapp.net', xmlns: 'w:sync:app:state', type: 'set' },
        content: [{ tag: 'sync', attrs: {}, content: [{ tag: 'collection', attrs: { name: colecao, version: String(versao), return_snapshot: String(versao === 0) } }] }],
      });
      const col = (await B.extractSyncdPatches(resposta, {}))[colecao];
      if (!col) break;
      if (col.snapshot) {
        for (const rec of col.snapshot.records ?? []) await aplicar(0, rec);
        versao = versaoNum(col.snapshot.version?.version) || versao;
      }
      for (const p of col.patches ?? []) {
        const mutacoes = [...(p.mutations ?? [])];
        if (p.externalMutations) mutacoes.push(...((await B.downloadExternalPatch(p.externalMutations, {})).mutations ?? []));
        for (const m of mutacoes) await aplicar(m.operation ?? 0, m.record);
        versao = versaoNum(p.version?.version) || versao;
      }
      if (!col.hasMorePatches) break;
    }
    return { ...d, versao };
  }

  /** A agenda do servidor (coleção dos contatos). */
  async lerAgendaDoServidor(linha) {
    const contatos = new Map();
    const diagnostico = await this.lerColecao(linha, COLECAO_CONTATOS, (operacao, indice, valor) => {
      if (indice[0] !== 'contact' || typeof indice[1] !== 'string') return;
      const jid = indice[1];
      const c = valor.contactAction;
      const nome = String(c?.fullName || c?.firstName || '').trim().slice(0, 120);
      if (operacao !== OP_REMOVE && nome && PESSOA.test(jid) && digitos(nome) !== digitos(jid.split('@')[0])) {
        contatos.set(jid, { jid, lid: c.lidJid || (jid.endsWith('@lid') ? jid : null), telefone: c.pnJid || (jid.endsWith('@s.whatsapp.net') ? jid : null), nome });
      } else contatos.delete(jid);
    });
    return { contatos, diagnostico };
  }

  /**
   * Figurinhas favoritas do celular (stickerAction com isFavorite). Não se sabe em qual coleção o
   * WhatsApp guarda: lê as cinco, só de leitura, e guarda por 10 min (com o necessário para baixar).
   */
  async favoritas(linha, recarregar = false) {
    if (!recarregar && linha.figurinhas && Date.now() - linha.figurinhas.em < 10 * 60_000) return linha.figurinhas.mapa;
    // Uma leitura por vez: o painel pede todas as figurinhas juntas e cada uma lia as cinco
    // coleções de novo (03/12/2026).
    linha.lendoFigurinhas ??= this.lerFavoritas(linha).finally(() => {
      linha.lendoFigurinhas = null;
    });
    return linha.lendoFigurinhas;
  }

  async lerFavoritas(linha) {
    const mapa = new Map();
    for (const colecao of ['regular_high', 'regular_low', 'regular', 'critical_block', 'critical_unblock_low']) {
      try {
        await this.lerColecao(linha, colecao, (operacao, indice, valor, claro) => {
          const f = valor.stickerAction;
          const chave = indice[0] === 'favoriteSticker' || indice[0] === 'sticker' || f ? String(indice[1] ?? '') : '';
          if (!f && !chave) return;
          const id = (f?.imageHash || chave || (f?.fileEncSha256 ? Buffer.from(f.fileEncSha256).toString('base64') : '')).replace(/[^A-Za-z0-9+/=_-]/g, '').slice(0, 120);
          if (!id) return;
          if (operacao === OP_REMOVE || !f || f.isFavorite === false || !f.directPath || !f.mediaKey) mapa.delete(id);
          else {
            // Favorita com som (StickerAction.audio, campo 14): o Baileys da imagem não decodifica, lido dos bytes.
            const som = f.audio?.directPath && f.audio?.mediaKey ? { url: f.audio.url, directPath: f.audio.directPath, mediaKey: f.audio.mediaKey, mimetype: f.audio.mimetype || 'audio/ogg; codecs=opus', segundos: Number(f.audio.seconds) || null } : claro ? somDaFavorita(claro) : null;
            mapa.set(id, { id, url: f.url, directPath: f.directPath, mediaKey: f.mediaKey, mimetype: f.mimetype || 'image/webp', largura: f.width ?? null, altura: f.height ?? null, animada: Boolean(f.isLottie), som });
          }
        });
      } catch {
        // coleção que o servidor não devolveu: segue com as outras
      }
    }
    linha.figurinhas = { em: Date.now(), mapa };
    return mapa;
  }

  /** A agenda: a do servidor e, por cima do que ela não tem, o que o histórico do pareamento trouxe. */
  async contatos(linha) {
    const eventosAntes = linha.eventos;
    const mensagens = [];
    let lida = null;
    try {
      lida = await this.lerAgendaDoServidor(linha);
    } catch (e) {
      mensagens.push(`leitura: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`);
    }
    const todos = new Map(linha.contatos);
    if (lida) for (const [jid, c] of lida.contatos) todos.set(jid, c);
    return {
      contatos: [...todos.values()],
      completa: Boolean(lida) || linha.historico,
      diagnostico: {
        versaoDaColecao: lida?.diagnostico.versao ?? null,
        registros: lida?.diagnostico.registros ?? null,
        ignorados: lida?.diagnostico.ignorados ?? null,
        semChave: lida?.diagnostico.semChave ?? null,
        doServidor: lida?.contatos.size ?? null,
        doHistorico: linha.contatos.size,
        eventosNaLeitura: linha.eventos - eventosAntes,
      },
      mensagens,
    };
  }

  /**
   * Antes de alterar o app state (contato, fixar, favoritar): a coleção precisa estar sincronizada.
   * Com o estado zerado (sincronização falhou), o Baileys manda a alteração na versão 0 — o que
   * pode corromper os dados no servidor do WhatsApp (Baileys #2456). Recusa em vez de arriscar.
   */
  async exigirSincronizada(linha, colecao) {
    try {
      await linha.sock.resyncAppState([colecao], false);
    } catch {}
    const v = (await linha.sock.authState.keys.get('app-state-sync-version', [colecao]))?.[colecao];
    if (!(versaoNum(v?.version) > 0)) throw Object.assign(new Error('colecao_fora_de_sincronia'), { status: 409 });
  }

  /**
   * Bloquear ou desbloquear. O WhatsApp só aceita o @lid da pessoa em `jid` e, ao bloquear, o número em
   * `pn_jid`; o updateBlockStatus do Baileys rc.9 manda só o número, e a resposta era sempre erro
   * (corrigido depois no Baileys #2265 e no whatsmeow, que mandam assim).
   */
  async bloquear(l, jid, bloquear) {
    const mapa = l.sock.signalRepository?.lidMapping;
    const lid = semAparelho(jid.endsWith('@lid') ? jid : await mapa?.getLIDForPN(jid));
    if (!/^\d{5,20}@lid$/.test(lid)) throw Object.assign(new Error('sem_lid'), { status: 409 });
    const numero = bloquear ? semAparelho(jid.endsWith('@lid') ? await mapa?.getPNForLID(jid) : jid) : '';
    await l.sock.query({
      tag: 'iq',
      attrs: { xmlns: 'blocklist', to: 's.whatsapp.net', type: 'set' },
      content: [{ tag: 'item', attrs: { action: bloquear ? 'block' : 'unblock', jid: lid, ...(numero.endsWith('@s.whatsapp.net') ? { pn_jid: numero } : {}) } }],
    });
  }

  /** "online" (como o WhatsApp Web em foco) até `ate`; um relógio volta a "offline" quando vence. */
  async ficarOnline(l, ms) {
    l.onlineAte = Date.now() + ms;
    if (!l.online) {
      await l.sock.sendPresenceUpdate('available');
      l.online = true;
    }
    if (!l.relogio) {
      l.relogio = setInterval(() => void this.conferirPresenca(l), 1_000);
      l.relogio.unref?.();
    }
  }

  async conferirPresenca(l) {
    if (!l.online || Date.now() < (l.onlineAte ?? 0)) return;
    l.online = false;
    clearInterval(l.relogio);
    l.relogio = null;
    try {
      await l.sock.sendPresenceUpdate('unavailable');
    } catch {}
  }

  /**
   * Ferramentas da conta comercial (coleção "regular" do app state, só leitura): as etiquetas, as
   * conversas de cada uma e as respostas rápidas. Guardadas 5 min; o que o Omni muda limpa a guarda.
   */
  async comercial(l, recarregar) {
    if (!recarregar && l.comercial && Date.now() - l.comercial.em < 5 * 60_000) return l.comercial.dados;
    const etiquetas = new Map();
    const marcadas = new Map(); // "etiqueta|jid" -> true/false
    const respostas = new Map();
    const r = await this.lerColecao(l, 'regular', (op, indice, valor) => {
      const tipo = indice?.[0];
      if (tipo === 'label_edit' && typeof indice[1] === 'string') {
        const e = valor?.labelEditAction;
        if (op === OP_REMOVE || !e || e.deleted) etiquetas.delete(indice[1]);
        else etiquetas.set(indice[1], { id: indice[1], nome: String(e.name ?? '').slice(0, 60), cor: Number(e.color ?? 0) || 0, predefinida: e.predefinedId != null });
      } else if (tipo === 'label_jid' && typeof indice[1] === 'string' && typeof indice[2] === 'string') {
        const alvo = indice[2].replace(/:\d+@/, '@');
        if (!PESSOA.test(alvo) && !GRUPO.test(alvo)) return;
        marcadas.set(`${indice[1]}|${alvo}`, op !== OP_REMOVE && valor?.labelAssociationAction?.labeled !== false);
      } else if (tipo === 'quick_reply' && typeof indice[1] === 'string') {
        const q = valor?.quickReplyAction;
        if (op === OP_REMOVE || !q || q.deleted) respostas.delete(indice[1]);
        else respostas.set(indice[1], { id: indice[1], atalho: String(q.shortcut ?? '').slice(0, 25), mensagem: String(q.message ?? '').slice(0, 4096) });
      }
    });
    const porConversa = {};
    for (const [k, sim] of marcadas) {
      if (!sim) continue;
      const [etiqueta, jid] = k.split('|');
      if (!etiquetas.has(etiqueta)) continue;
      (porConversa[jid] ??= []).push(etiqueta);
    }
    const dados = {
      etiquetas: [...etiquetas.values()].filter((e) => e.nome),
      porConversa,
      respostas: [...respostas.values()].filter((q) => q.atalho && q.mensagem),
      versao: r.versao,
    };
    l.comercial = { em: Date.now(), dados };
    return dados;
  }

  /**
   * Os outros lotes de um status (ou da revogação dele) em segundo plano, um por vez: a resposta sai
   * depois do primeiro lote (o meu número e os primeiros contatos), e o Omni registra o status na hora.
   * Um lote que falha não para os outros. `parar` (apagar um status que ainda está saindo) deixa de
   * mandar os lotes que faltam. Só a contagem vai para o log, nunca os números.
   */
  emSegundoPlano(chave, rotulo, lotes, enviar) {
    const estado = { parar: false, fim: null };
    estado.fim = (async () => {
      const inicio = Date.now();
      let proximo = 0;
      let falhas = 0;
      const trabalhar = async () => {
        while (!estado.parar && proximo < lotes.length) {
          const lote = lotes[proximo++];
          try {
            await enviar(lote);
          } catch {
            falhas += 1;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(LOTES_SIMULTANEOS, lotes.length) }, trabalhar));
      if (lotes.length) {
        console.log(`[omni-acoes] ${rotulo}: ${proximo + 1}/${lotes.length + 1} lotes, ${falhas} com falha, ${Math.round((Date.now() - inicio) / 1000)} s${estado.parar ? ', interrompido' : ''}`);
      }
    })();
    this.statusSaindo.set(chave, estado);
    void estado.fim.finally(() => {
      if (this.statusSaindo.get(chave) === estado) this.statusSaindo.delete(chave);
    });
    return estado.fim;
  }

  /** Imagem → WebP 512×512 com fundo transparente, pelo sharp da imagem da Evolution (o mesmo das figurinhas dela). */
  async paraWebp(imagem) {
    let sharp;
    try {
      sharp = this.sharp ?? createRequire(import.meta.url)('sharp');
    } catch {
      throw Object.assign(new Error('indisponivel'), { status: 501 });
    }
    try {
      return await sharp(imagem).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 85 }).toBuffer();
    } catch {
      throw Object.assign(new Error('dados_invalidos'), { status: 400 });
    }
  }

  /** Vídeo → figurinha animada e o som dele; áudio → o som (prepararFigurinha). Duas conversões por vez. */
  async prepararFigurinha(corpo) {
    const origem = Buffer.from(String(corpo.base64 ?? ''), 'base64');
    if (!origem.length || origem.length > MAX_ORIGEM_DA_FIGURINHA) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
    if (this.convertendo >= CONVERSOES_SIMULTANEAS) throw Object.assign(new Error('ocupado'), { status: 429 });
    this.convertendo += 1;
    try {
      const r = await prepararFigurinha({ ffmpeg: this.ffmpeg, origem, video: corpo.video === true, inicio: corpo.inicio });
      return { imagem: r.imagem?.toString('base64') ?? null, som: r.som?.toString('base64') ?? null, segundos: r.segundos };
    } finally {
      this.convertendo -= 1;
    }
  }

  /** Espera os lotes em segundo plano (testes). */
  async aguardarSegundoPlano() {
    await Promise.all([...this.statusSaindo.values()].map((e) => e.fim));
  }

  async executar(corpo) {
    // Converter não precisa da linha do WhatsApp (só o ffmpeg da imagem).
    if (corpo?.acao === 'preparar-figurinha') return await this.prepararFigurinha(corpo);
    const l = this.linha(corpo?.telefone);
    const jid = String(corpo?.jid ?? '');
    switch (corpo?.acao) {
      case 'contatos':
        return await this.contatos(l);
      case 'contato': {
        const nome = String(corpo.nome ?? '').trim().slice(0, 120);
        if (!PESSOA.test(jid) || !nome) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const primeiro = String(corpo.primeiroNome ?? nome.split(/\s+/)[0]).trim().slice(0, 60);
        await this.exigirSincronizada(l, COLECAO_CONTATOS);
        await l.sock.addOrEditContact(jid, { fullName: nome, firstName: primeiro, saveOnPrimaryAddressbook: true, ...(jid.endsWith('@s.whatsapp.net') ? { pnJid: jid } : { lidJid: jid }) });
        l.contatos.set(jid, { jid, lid: jid.endsWith('@lid') ? jid : null, telefone: jid.endsWith('@s.whatsapp.net') ? jid : null, nome });
        return { ok: true };
      }
      case 'fixar-conversa':
        if (!PESSOA.test(jid) && !GRUPO.test(jid)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.exigirSincronizada(l, 'regular_low');
        await l.sock.chatModify({ pin: corpo.fixar === true }, jid);
        return { ok: true };
      case 'favoritar':
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !ID.test(String(corpo.id ?? ''))) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.exigirSincronizada(l, 'regular_low');
        await l.sock.chatModify({ star: { messages: [{ id: corpo.id, fromMe: corpo.fromMe === true }], star: corpo.favorita === true } }, jid);
        return { ok: true };
      case 'perfil-comercial': {
        // Conta comercial do WhatsApp: descrição, endereço, e-mail e até 2 sites. O WhatsApp só
        // grava os campos preenchidos (mudança "delta"): apagar um campo, só pelo celular.
        const texto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
        const sites = Array.isArray(corpo.sites)
          ? corpo.sites.map((x) => texto(x, 256)).filter((x) => x && /^https?:\/\/[^\s]+$/i.test(x)).slice(0, 2)
          : [];
        const email = texto(corpo.email, 128);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const dados = { description: texto(corpo.descricao, 512), address: texto(corpo.endereco, 256), email, websites: sites.length ? sites : undefined };
        if (!Object.values(dados).some(Boolean)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        if (typeof l.sock.updateBussinesProfile !== 'function') throw Object.assign(new Error('indisponivel'), { status: 501 });
        await l.sock.updateBussinesProfile(dados);
        return { ok: true };
      }
      case 'figurinhas': {
        const mapa = await this.favoritas(l, corpo.recarregar === true);
        // As que o WhatsApp já não entrega (arquivo vencido) saem da lista.
        const semArquivo = l.figurinhasSemArquivo ?? new Set();
        return { figurinhas: [...mapa.values()].filter((f) => !semArquivo.has(f.directPath)).map(({ id, mimetype, largura, altura, animada, som }) => ({ id, mimetype, largura, altura, animada, som: Boolean(som) })) };
      }
      case 'figurinha': {
        const id = String(corpo.id ?? '');
        if (!/^[A-Za-z0-9+/=_-]{4,120}$/.test(id)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        let f = (await this.favoritas(l)).get(id);
        // Não achou: relê, mas não a cada pedido (o painel pede várias de uma vez).
        if (!f && Date.now() - (l.figurinhas?.em ?? 0) > 30_000) f = (await this.favoritas(l, true)).get(id);
        if (!f) throw Object.assign(new Error('inexistente'), { status: 404 });
        const B = await this.baileys();
        const partes = [];
        let total = 0;
        try {
          for await (const parte of await B.downloadContentFromMessage({ url: f.url, directPath: f.directPath, mediaKey: f.mediaKey }, 'sticker')) {
            total += parte.length;
            if (total > 1024 * 1024) throw Object.assign(new Error('grande_demais'), { status: 413 });
            partes.push(parte);
          }
        } catch (e) {
          // Favorita antiga cujo arquivo o servidor do WhatsApp já apagou ou não assina mais
          // (403/404/410): não é falha da ponte. Responde 404 e tira da lista (03/12/2026).
          if (!e?.status && [403, 404, 410].includes(e?.output?.statusCode)) {
            (l.figurinhasSemArquivo ??= new Set()).add(f.directPath);
            throw Object.assign(new Error('sem_arquivo'), { status: 404 });
          }
          throw e;
        }
        // Favorita com som: o som vem junto. Som vencido no WhatsApp não segura a figurinha (vem sem som).
        let som = null;
        if (f.som) {
          const pedacos = [];
          let n = 0;
          try {
            for await (const parte of await B.downloadContentFromMessage({ url: f.som.url, directPath: f.som.directPath, mediaKey: f.som.mediaKey }, 'audio')) {
              n += parte.length;
              if (n > MAX_SOM_DA_FIGURINHA) throw Object.assign(new Error('grande_demais'), { status: 413 });
              pedacos.push(parte);
            }
            const b = Buffer.concat(pedacos);
            const tipo = tipoDoSom(b);
            if (tipo) som = { mimetype: tipo, base64: b.toString('base64'), segundos: f.som.segundos ?? (tipo.startsWith('audio/ogg') ? Math.ceil(segundosDoOgg(b) ?? 0) || null : null) };
          } catch (e) {
            if (e?.status || ![403, 404, 410].includes(e?.output?.statusCode)) throw e;
          }
        }
        return { mimetype: f.animada ? 'application/x-lottie' : f.mimetype, base64: Buffer.concat(partes).toString('base64'), ...(som ? { som } : {}) };
      }
      case 'lids': {
        // Marcações nos grupos: o telefone por trás de cada @lid, pelo mapeamento que o Baileys
        // já guardou na sessão (nada é perguntado ao WhatsApp), e o meu @lid.
        const lids = Array.isArray(corpo.lids) ? corpo.lids.filter((x) => typeof x === 'string' && /^\d{5,20}@lid$/.test(x)).slice(0, 100) : null;
        if (!lids) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const mapa = {};
        for (const lid of lids) {
          let pn = null;
          try {
            pn = await l.sock.signalRepository?.lidMapping?.getPNForLID(lid);
          } catch {}
          const d = digitos(String(pn ?? '').split(':')[0].split('@')[0]);
          mapa[lid] = String(pn ?? '').endsWith('@s.whatsapp.net') && d.length >= 8 && d.length <= 15 ? d : null;
        }
        const eu = digitos(String(l.sock.authState?.creds?.me?.lid ?? '').split(':')[0].split('@')[0]);
        return { mapa, eu: eu ? `${eu}@lid` : null };
      }
      case 'presenca': {
        const estado = String(corpo.estado ?? '');
        if (!['online', 'ausente', ...Object.keys(ESTADO_NA_CONVERSA)].includes(estado) || (jid && !PESSOA.test(jid) && !GRUPO.test(jid)) ||
            (ESTADO_NA_CONVERSA[estado] && !jid)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        if (estado === 'ausente') {
          if (l.online) l.onlineAte = Math.min(l.onlineAte ?? 0, Date.now() + AUSENTE_MS);
          return { ok: true };
        }
        await this.ficarOnline(l, ONLINE_MS);
        // Acompanhar quem está na conversa aberta (a resposta vem pelo webhook, presence.update).
        if (estado === 'online' && jid) await l.sock.presenceSubscribe(jid);
        else if (jid) await l.sock.sendPresenceUpdate(ESTADO_NA_CONVERSA[estado], jid);
        return { ok: true };
      }
      case 'ler': {
        // Confirmação de leitura (✓✓ azul), como o WhatsApp Web ao abrir a conversa (e "visto" no
        // status de um contato). O Baileys lê a privacidade da conta: sem confirmação de leitura,
        // só os meus aparelhos ficam sabendo.
        const status = jid === 'status@broadcast';
        if (!PESSOA.test(jid) && !GRUPO.test(jid) && !status) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const lista = Array.isArray(corpo.mensagens) ? corpo.mensagens.slice(0, 100) : [];
        const chaves = lista
          .filter((m) => ID.test(String(m?.id ?? '')) && (!status || PESSOA.test(String(m.participante ?? ''))))
          .map((m) => ({ remoteJid: jid, id: m.id, fromMe: false, ...((GRUPO.test(jid) || status) && PESSOA.test(String(m.participante ?? '')) ? { participant: m.participante } : {}) }));
        if (!chaves.length) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await l.sock.readMessages(chaves);
        return { ok: true, lidas: chaves.length };
      }
      case 'bloqueados': {
        // A lista de bloqueados da conta (vale em todos os aparelhos).
        // O WhatsApp responde pelo @lid, com o número ao lado (pn_jid), que o fetchBlocklist do rc.9
        // descarta: sem ele, a conversa conhecida só pelo número parecia desbloqueada. Vão os dois.
        const r = await l.sock.query({ tag: 'iq', attrs: { xmlns: 'blocklist', to: 's.whatsapp.net', type: 'get' } });
        const filhos = (no, tag) => (Array.isArray(no?.content) ? no.content.filter((x) => x?.tag === tag) : []);
        const jids = filhos(filhos(r, 'list')[0], 'item')
          .flatMap((i) => [i.attrs?.jid, i.attrs?.pn_jid])
          .map(semAparelho)
          .filter((j) => PESSOA.test(j));
        return { bloqueados: [...new Set(jids)].slice(0, 5000) };
      }
      case 'bloquear':
        if (!PESSOA.test(jid)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.bloquear(l, jid, corpo.bloquear === true);
        return { ok: true };
      case 'apagar-conversa': {
        // Apagar a conversa em todos os aparelhos, como o WhatsApp Web (deleteChat, pela última mensagem).
        // Só com pessoa: do grupo, primeiro se sai.
        const u = corpo.ultima;
        if (!PESSOA.test(jid) || !ID.test(String(u?.id ?? '')) || !(Number(u?.em) > 0)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.exigirSincronizada(l, 'regular_high');
        const lastMessages = [{ key: { remoteJid: jid, id: u.id, fromMe: u.fromMe === true }, messageTimestamp: Math.floor(Number(u.em) / 1000) }];
        await l.sock.chatModify({ delete: true, lastMessages }, jid);
        return { ok: true };
      }
      case 'silenciar': {
        // Até quando (ms desde 1970), -1 = sempre, null = deixar de silenciar. Vale no celular também.
        const ate = corpo.ate === null ? null : Number(corpo.ate);
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || (ate !== null && ate !== SEMPRE && !(ate > Date.now() && ate < Date.now() + 400 * 86400_000))) {
          throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        }
        await this.exigirSincronizada(l, 'regular_high');
        await l.sock.chatModify({ mute: ate }, jid);
        return { ok: true };
      }
      case 'ligacoes': {
        // As ligações do celular: as do histórico do pareamento (memória) e as do app state
        // (coleção "regular", mutações call_log: as que terminaram depois da conexão). Só leitura.
        const tel = digitos(l.sock.authState?.creds?.me?.id?.split(':')[0]?.split('@')[0]);
        const eu = meusJids(l.sock);
        const doHistorico = this.ligacoesDoHistorico.get(tel) ?? new Map();
        const porId = new Map(doHistorico);
        const r = await this.lerColecao(l, 'regular', (op, indice, valor) => {
          if (indice?.[0] !== 'call_log' || op === OP_REMOVE) return;
          const lig = ligacaoDoRegistro(valor?.callLogAction?.callLogRecord, eu);
          if (lig) porId.set(lig.callId, lig);
        });
        const ligacoes = [...porId.values()].sort((a, b) => b.inicio - a.inicio).slice(0, MAX_LIGACOES);
        return { ligacoes, doHistorico: doHistorico.size, versao: r.versao };
      }
      case 'silenciadas': {
        // As conversas silenciadas no celular (coleção regular_high, só leitura).
        const mapa = new Map();
        const r = await this.lerColecao(l, 'regular_high', (op, indice, valor) => {
          if (indice?.[0] !== 'mute' || typeof indice[1] !== 'string') return;
          const alvo = indice[1].replace(/:\d+@/, '@');
          if (!PESSOA.test(alvo) && !GRUPO.test(alvo)) return;
          const m = valor?.muteAction;
          const fim = Number(m?.muteEndTimestamp?.toString?.() ?? m?.muteEndTimestamp ?? 0);
          if (op === OP_REMOVE || !m?.muted || (fim !== SEMPRE && fim > 0 && fim < Date.now())) mapa.delete(alvo);
          else mapa.set(alvo, fim === SEMPRE || !fim ? SEMPRE : fim);
        });
        return { silenciadas: [...mapa].map(([j, ate]) => ({ jid: j, ate })), versao: r.versao };
      }
      case 'arquivar':
      case 'marcar-lida': {
        // Arquivar/desarquivar e lida/não lida também no celular (precisam da última mensagem).
        const u = corpo.ultima;
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !ID.test(String(u?.id ?? '')) || !Number.isFinite(Number(u?.em))) {
          throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        }
        const lastMessages = [{ key: { remoteJid: jid, id: u.id, fromMe: u.fromMe === true }, messageTimestamp: Math.floor(Number(u.em) / 1000) }];
        await this.exigirSincronizada(l, 'regular_low');
        await l.sock.chatModify(corpo.acao === 'arquivar' ? { archive: corpo.arquivar === true, lastMessages } : { markRead: corpo.lida === true, lastMessages }, jid);
        return { ok: true };
      }
      case 'temporarias': {
        // Mensagens temporárias: 24 h, 7 ou 90 dias (0 desliga). Grupo: só quem pode mudar os dados.
        const s = Number(corpo.segundos);
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || (s !== 0 && !DURACOES.has(s))) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        if (GRUPO.test(jid)) await l.sock.groupToggleEphemeral(jid, s);
        else await l.sock.sendMessage(jid, { disappearingMessagesInChat: s || false });
        return { ok: true };
      }
      case 'enviar': {
        // Conversa com pessoa com mensagens temporárias: a Evolution não põe a expiração na mensagem
        // (e ela não sumiria do outro lado); a ponte manda com ela. Texto, foto, vídeo ou documento.
        const exp = Number(corpo.expiracao);
        if (!PESSOA.test(jid) || !DURACOES.has(exp)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const texto = typeof corpo.texto === 'string' ? corpo.texto.slice(0, 4096) : '';
        const a = corpo.arquivo;
        let conteudo;
        if (a) {
          const tipo = String(a.tipo ?? '');
          const mimetype = String(a.mimetype ?? '').slice(0, 100);
          const dados = Buffer.from(String(a.base64 ?? ''), 'base64');
          if (!dados.length || dados.length > 16 * 1024 * 1024 || !/^[\w.+-]+\/[\w.+-]+$/.test(mimetype)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
          const legenda = texto || undefined;
          if (tipo === 'imagem') conteudo = { image: dados, mimetype, caption: legenda };
          else if (tipo === 'video') conteudo = { video: dados, mimetype, caption: legenda };
          else if (tipo === 'documento') conteudo = { document: dados, mimetype, fileName: String(a.nome ?? 'arquivo').slice(0, 255), caption: legenda };
          else throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        } else if (texto.trim()) conteudo = { text: texto };
        else throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const c = corpo.citada;
        const quoted = c && ID.test(String(c.id ?? ''))
          ? { key: { remoteJid: typeof c.jid === 'string' && GRUPO.test(c.jid) ? c.jid : jid, fromMe: c.fromMe === true, id: c.id, ...(PESSOA.test(String(c.participante ?? '')) ? { participant: c.participante } : {}) }, message: { conversation: String(c.texto ?? '').slice(0, 300) } }
          : undefined;
        const r = await l.sock.sendMessage(jid, conteudo, { ephemeralExpiration: exp, ...(quoted ? { quoted } : {}) });
        if (!r?.key?.id) throw Object.assign(new Error('falhou'), { status: 502 });
        avisarQueSaiu(l.sock, r);
        return { id: r.key.id, jid: r.key.remoteJid };
      }
      case 'figurinha-com-som': {
        // Figurinha com som (18/12/2026), como o WhatsApp manda: a figurinha com o som dentro
        // (StickerMessage.audioMessage), no invólucro audioStickerMessage. Sobe as duas mídias, manda
        // pelo socket e volta à Evolution (avisarQueSaiu) — que guarda como stickerMessage com o som.
        const B = await this.baileys();
        let imagem = Buffer.from(String(corpo.base64 ?? ''), 'base64');
        const som = Buffer.from(String(corpo.som?.base64 ?? ''), 'base64');
        const tipo = tipoDoSom(som);
        const segundos = Math.ceil(Number(corpo.som?.segundos));
        const exp = Number(corpo.expiracao ?? 0);
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !imagem.length || imagem.length > 1024 * 1024 || !tipo || som.length > MAX_SOM_DA_FIGURINHA ||
            !Number.isInteger(segundos) || segundos < 1 || segundos > MAX_SEGUNDOS_DO_SOM || (exp && !DURACOES.has(exp))) {
          throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        }
        // O Ogg diz a própria duração: som acima de 30 s o WhatsApp descarta.
        const real = tipo.startsWith('audio/ogg') ? segundosDoOgg(som) : null;
        if (real && real > MAX_SEGUNDOS_DO_SOM + 0.5) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        // PNG/JPEG (criada no Safari, que não gera WebP): a figurinha do WhatsApp é WebP 512×512.
        if (imagem.toString('latin1', 8, 12) !== 'WEBP') imagem = await this.paraWebp(imagem);
        const opcoes = { upload: l.sock.waUploadToServer, jid };
        const [fig, audio] = await Promise.all([
          B.prepareWAMessageMedia({ sticker: imagem, mimetype: 'image/webp', isAnimated: webpAnimada(imagem) }, opcoes),
          B.prepareWAMessageMedia({ audio: som, mimetype: tipo, seconds: segundos }, opcoes),
        ]);
        fig.stickerMessage.audioMessage = audio.audioMessage;
        const me = l.sock.authState?.creds?.me ?? {};
        const msg = B.generateWAMessageFromContent(jid, { audioStickerMessage: { message: { stickerMessage: fig.stickerMessage } } }, { userJid: l.sock.user?.id ?? me.id, ...(exp ? { ephemeralExpiration: exp } : {}) });
        await l.sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
        avisarQueSaiu(l.sock, msg);
        return { id: msg.key.id, jid: msg.key.remoteJid };
      }
      case 'gif': {
        // GIF (vídeo MP4 que toca sozinho, sem som): a Evolution sempre manda o vídeo sem o
        // gifPlayback. Na conversa temporária, com a expiração.
        const dados = Buffer.from(String(corpo.base64 ?? ''), 'base64');
        const exp = Number(corpo.expiracao ?? 0);
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !dados.length || dados.length > 16 * 1024 * 1024 || (exp && !DURACOES.has(exp))) {
          throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        }
        const legenda = typeof corpo.legenda === 'string' && corpo.legenda.trim() ? corpo.legenda.trim().slice(0, 1024) : undefined;
        const r = await l.sock.sendMessage(jid, { video: dados, gifPlayback: true, mimetype: 'video/mp4', caption: legenda }, exp ? { ephemeralExpiration: exp } : {});
        if (!r?.key?.id) throw Object.assign(new Error('falhou'), { status: 502 });
        avisarQueSaiu(l.sock, r);
        return { id: r.key.id, jid: r.key.remoteJid };
      }
      case 'status': {
        // Postar no meu status, só para os contatos da lista (a agenda: "Meus contatos"), em lotes
        // de 250 com o mesmo id; a mídia sobe uma vez (os outros lotes reusam). Responde depois do
        // primeiro lote; os outros saem em segundo plano (emSegundoPlano).
        const { contatos, lotes } = lotesDoStatus(corpo.contatos, l.sock.authState?.creds?.me?.id ?? '');
        if (!contatos.length) throw Object.assign(new Error('sem_contatos'), { status: 400 });
        const texto = typeof corpo.texto === 'string' ? corpo.texto.trim().slice(0, 700) : '';
        const a = corpo.arquivo;
        let conteudo;
        const opcoes = {};
        if (a) {
          const dados = Buffer.from(String(a.base64 ?? ''), 'base64');
          const mimetype = String(a.mimetype ?? '').slice(0, 100);
          if (!dados.length || dados.length > 16 * 1024 * 1024 || !['imagem', 'video'].includes(a.tipo)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
          conteudo = a.tipo === 'imagem' ? { image: dados, mimetype, caption: texto || undefined } : { video: dados, mimetype, caption: texto || undefined };
        } else if (texto) {
          conteudo = { text: texto };
          if (/^#[0-9a-f]{6}$/i.test(String(corpo.fundo ?? ''))) opcoes.backgroundColor = corpo.fundo;
          if (Number.isInteger(corpo.fonte) && corpo.fonte >= 0 && corpo.fonte <= 9) opcoes.font = corpo.fonte;
        } else throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const primeira = await l.sock.sendMessage('status@broadcast', conteudo, { ...opcoes, statusJidList: lotes[0] });
        const id = primeira?.key?.id;
        if (!id) throw Object.assign(new Error('falhou'), { status: 502 });
        // A foto/vídeo do meu status abre no Omni (09/12/2026): o Omni lê a mídia da Evolution, que não
        // guardava o que a ponte posta ("Este status abre só no celular"). Só o de mídia: o de texto a
        // rota do Omni registra com a cor, e a Evolution troca o extendedTextMessage por conversation e
        // perde a cor — o primeiro registro que chega fica (o webhook pode chegar antes da rota).
        if (a) avisarQueSaiu(l.sock, primeira);
        const tel = digitos(String(l.sock.authState?.creds?.me?.id ?? '').split(':')[0].split('@')[0]);
        this.emSegundoPlano(`${tel}:${id}`, `status ${id.slice(0, 6)}`, lotes.slice(1), (lote) =>
          l.sock.relayMessage('status@broadcast', primeira.message, { messageId: id, statusJidList: lote }),
        );
        return { id, contatos: contatos.length };
      }
      case 'apagar-status': {
        // Apagar o meu status (07/12/2026), como no celular: a revogação vai aos mesmos destinatários do
        // status (a agenda e os meus outros aparelhos), nos mesmos lotes; os outros lotes reusam a
        // revogação do primeiro, com o edit="7" que o Baileys põe no sendMessage, em segundo plano.
        const id = String(corpo.id ?? '');
        if (!ID.test(id)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const { lotes } = lotesDoStatus(corpo.contatos, l.sock.authState?.creds?.me?.id ?? '');
        if (!lotes.length) throw Object.assign(new Error('sem_contatos'), { status: 400 });
        // O status ainda saindo: os lotes que faltam não saem mais (o que está no meio termina antes).
        const tel = digitos(String(l.sock.authState?.creds?.me?.id ?? '').split(':')[0].split('@')[0]);
        const saindo = this.statusSaindo.get(`${tel}:${id}`);
        if (saindo) {
          saindo.parar = true;
          await saindo.fim;
        }
        const revogacao = await l.sock.sendMessage('status@broadcast', { delete: { remoteJid: 'status@broadcast', fromMe: true, id } }, { statusJidList: lotes[0] });
        const rid = revogacao?.key?.id;
        if (!rid) throw Object.assign(new Error('falhou'), { status: 502 });
        this.emSegundoPlano(`${tel}:${rid}`, `revogação ${id.slice(0, 6)}`, lotes.slice(1), (lote) =>
          l.sock.relayMessage('status@broadcast', revogacao.message, { messageId: rid, statusJidList: lote, additionalAttributes: { edit: '7' } }),
        );
        return { ok: true };
      }
      case 'recibos': {
        // Quem recebeu e quem leu (segundos desde 1970) cada uma das minhas mensagens pedidas.
        const ids = Array.isArray(corpo.ids) ? corpo.ids.filter((x) => ID.test(String(x))).slice(0, 50) : [];
        const tel = digitos(l.sock.authState?.creds?.me?.id?.split(':')[0]?.split('@')[0]);
        const porMensagem = this.recibos.get(tel);
        return {
          recibos: Object.fromEntries(ids.map((id) => [id, porMensagem?.has(id) ? [...porMensagem.get(id)].map(([quem, r]) => ({ quem, ...r })) : null])),
        };
      }
      case 'votar': {
        // Voto numa enquete (a escolha inteira; vazia tira o voto). Na conversa endereçada por @lid
        // (grupo com addressingMode "lid" ou conversa @lid), quem cria e quem vota vão pelo @lid.
        const B = await this.baileys();
        const id = String(corpo.enqueteId ?? '');
        const segredo = Buffer.from(String(corpo.segredo ?? ''), 'base64');
        const opcoes = Array.isArray(corpo.opcoes) ? corpo.opcoes.filter((o) => typeof o === 'string' && o.length <= 100).slice(0, 12) : null;
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !ID.test(id) || segredo.length !== 32 || !opcoes) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const me = l.sock.authState?.creds?.me ?? {};
        const meuPn = `${digitos(String(me.id ?? '').split(':')[0].split('@')[0])}@s.whatsapp.net`;
        const meuLid = me.lid ? semAparelho(me.lid) : null;
        let porLid = jid.endsWith('@lid');
        if (GRUPO.test(jid)) {
          try {
            porLid = (await l.sock.groupMetadata(jid))?.addressingMode === 'lid';
          } catch {}
        }
        const mapa = l.sock.signalRepository?.lidMapping;
        const comoConversa = async (j) => {
          const x = semAparelho(j);
          try {
            if (porLid && x.endsWith('@s.whatsapp.net')) return semAparelho((await mapa?.getLIDForPN(x)) ?? x);
            if (!porLid && x.endsWith('@lid')) return semAparelho((await mapa?.getPNForLID(x)) ?? x);
          } catch {}
          return x;
        };
        const votante = porLid && meuLid ? meuLid : meuPn;
        const autor = corpo.deMim === true ? null : String(corpo.autor ?? (GRUPO.test(jid) ? '' : jid));
        if (autor !== null && !PESSOA.test(semAparelho(autor))) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const criador = autor === null ? votante : await comoConversa(autor);
        const vote = cifrarVoto({ enqueteId: id, criador, votante, segredo, opcoes, encode: (m) => B.proto.Message.PollVoteMessage.encode(m).finish() });
        const conteudo = {
          pollUpdateMessage: {
            pollCreationMessageKey: { remoteJid: jid, fromMe: autor === null, id, ...(GRUPO.test(jid) && autor !== null ? { participant: criador } : {}) },
            vote,
            senderTimestampMs: Date.now(),
          },
        };
        const msg = B.generateWAMessageFromContent(jid, conteudo, { userJid: l.sock.user?.id ?? me.id });
        await l.sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
        return { ok: true, votante, criador };
      }
      case 'responder-opcao': {
        // Tocar numa opção de uma mensagem de empresa (respostaDeOpcao), citando a mensagem, como o
        // WhatsApp faz. Na conversa temporária, com a expiração. Volta ao Omni por avisarQueSaiu.
        const B = await this.baileys();
        const conteudo = respostaDeOpcao(corpo);
        const citada = String(corpo.mensagemId ?? '');
        const exp = Number(corpo.expiracao ?? 0);
        const autor = GRUPO.test(jid) ? semAparelho(corpo.autor) : null;
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !conteudo || !ID_CITADA.test(citada) || (exp && !DURACOES.has(exp)) || (autor !== null && !PESSOA.test(autor))) {
          throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        }
        const quoted = {
          key: { remoteJid: jid, fromMe: false, id: citada, ...(autor ? { participant: autor } : {}) },
          message: { conversation: typeof corpo.citadaTexto === 'string' ? corpo.citadaTexto.slice(0, 300) : '' },
        };
        const me = l.sock.authState?.creds?.me ?? {};
        const msg = B.generateWAMessageFromContent(jid, conteudo, { userJid: l.sock.user?.id ?? me.id, quoted, ...(exp ? { ephemeralExpiration: exp } : {}) });
        await l.sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
        avisarQueSaiu(l.sock, msg);
        return { id: msg.key.id, jid: msg.key.remoteJid };
      }
      case 'comercial':
        return await this.comercial(l, corpo.recarregar === true);
      case 'etiquetar': {
        const etiqueta = String(corpo.etiqueta ?? '');
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !/^\d{1,10}$/.test(etiqueta)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.exigirSincronizada(l, 'regular');
        await l.sock.chatModify(corpo.marcar === true ? { addChatLabel: { labelId: etiqueta } } : { removeChatLabel: { labelId: etiqueta } }, jid);
        l.comercial = null;
        return { ok: true };
      }
      case 'criar-etiqueta': {
        // Etiqueta nova (nome e uma das 20 cores do WhatsApp): o id é o próximo número livre.
        const nome = String(corpo.nome ?? '').trim().slice(0, 60);
        const cor = Number(corpo.cor);
        if (!nome || !Number.isInteger(cor) || cor < 0 || cor > 19) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const atual = await this.comercial(l, true);
        const id = String(Math.max(0, ...atual.etiquetas.map((e) => Number(e.id) || 0)) + 1);
        await this.exigirSincronizada(l, 'regular');
        await l.sock.chatModify({ addLabel: { id, name: nome, color: cor, deleted: false } }, '');
        l.comercial = null;
        return { id };
      }
      case 'resposta-rapida': {
        // Criar/editar (atalho sem "/", até 25; mensagem até 4096) ou apagar uma resposta rápida.
        const id = corpo.id == null ? null : String(corpo.id);
        if (id !== null && !/^\d{1,13}$/.test(id)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await this.exigirSincronizada(l, 'regular');
        if (corpo.apagar === true) {
          if (!id) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
          await l.sock.chatModify({ quickReply: { timestamp: id, deleted: true } }, '');
        } else {
          const atalho = String(corpo.atalho ?? '').trim().replace(/^\//, '').slice(0, 25);
          const mensagem = String(corpo.mensagem ?? '').trim().slice(0, 4096);
          if (!/^[\p{L}\p{N}_-]+$/u.test(atalho) || !mensagem) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
          await l.sock.chatModify({ quickReply: { ...(id ? { timestamp: id } : {}), shortcut: atalho, message: mensagem } }, '');
        }
        l.comercial = null;
        return { ok: true };
      }
      case 'privacidade': {
        const p = await l.sock.fetchPrivacySettings(true);
        return { privacidade: Object.fromEntries(Object.keys(PRIVACIDADE).map((k) => [k, PRIVACIDADE[k].includes(p?.[k]) ? p[k] : null])) };
      }
      case 'mudar-privacidade': {
        const campo = String(corpo.campo ?? '');
        if (campo === 'temporarias') {
          // Duração padrão das mensagens temporárias nas conversas novas (0 desliga).
          const s = Number(corpo.valor);
          if (s !== 0 && !DURACOES.has(s)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
          await l.sock.updateDefaultDisappearingMode(s);
          return { ok: true };
        }
        if (!PRIVACIDADE[campo]?.includes(corpo.valor)) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        await l.sock[MUDAR_PRIVACIDADE[campo]](corpo.valor);
        return { ok: true };
      }
      case 'fixar-mensagem': {
        if ((!PESSOA.test(jid) && !GRUPO.test(jid)) || !ID.test(String(corpo.id ?? ''))) throw Object.assign(new Error('dados_invalidos'), { status: 400 });
        const participante = typeof corpo.participante === 'string' && PESSOA.test(corpo.participante) ? corpo.participante : undefined;
        await l.sock.sendMessage(jid, { pin: { remoteJid: jid, fromMe: corpo.fromMe === true, id: corpo.id, ...(participante ? { participant: participante } : {}) }, type: corpo.fixar === true ? 1 : 2, time: SETE_DIAS });
        return { ok: true };
      }
      default:
        throw Object.assign(new Error('acao_desconhecida'), { status: 400 });
    }
  }

  marcarTique(chave) {
    if (this.tiquesEmitidos.size >= MAX_TIQUES) this.tiquesEmitidos.delete(this.tiquesEmitidos.keys().next().value);
    this.tiquesEmitidos.set(chave, true);
  }

  /** Emite o status no próprio socket: a Evolution trata como veio do WhatsApp e repassa ao Omni. */
  emitirStatus(sock, chave, status) {
    if (!sock.ws?.isOpen) return;
    const key = { remoteJid: chave.remoteJid, fromMe: true, id: chave.id };
    this.marcarTique(`${key.id}:${status}`);
    sock.ev.emit('messages.update', [{ key, update: { status } }]);
  }

  reemitir(sock, chave, status) {
    for (const ms of REEMITIR_MS) {
      const t = setTimeout(() => this.emitirStatus(sock, chave, status), ms);
      t.unref?.();
    }
  }

  /** Participantes do grupo sem contar eu (guardado 10 min). */
  async participantesDoGrupo(sock, jid) {
    const g = this.participantes.get(jid);
    if (g && Date.now() - g.em < PARTICIPANTES_MS) return g.n;
    const md = await sock.groupMetadata(jid);
    const n = Math.max(0, (md?.participants?.length ?? 0) - 1);
    if (this.participantes.size >= 2000) this.participantes.delete(this.participantes.keys().next().value);
    this.participantes.set(jid, { n, em: Date.now() });
    return n;
  }

  async conferirTiqueDoGrupo(sock, key, recibos) {
    const me = sock.authState?.creds?.me;
    const eu = new Set([semAparelho(me?.id), semAparelho(me?.lid)].filter(Boolean));
    const nivel = tiqueDoGrupo(recibos, await this.participantesDoGrupo(sock, key.remoteJid), eu);
    if (!nivel || nivel <= (this.tiqueDoGrupoEmitido.get(key.id) ?? 0)) return;
    if (this.tiqueDoGrupoEmitido.size >= MAX_TIQUES) this.tiqueDoGrupoEmitido.delete(this.tiqueDoGrupoEmitido.keys().next().value);
    this.tiqueDoGrupoEmitido.set(key.id, nivel);
    this.emitirStatus(sock, key, nivel);
    this.reemitir(sock, key, nivel);
  }

  /**
   * Arquivo grande como documento: o corpo é o arquivo (Content-Length = tamanho anunciado) e os dados
   * vêm em X-Omni-Envio (JSON em base64url). O corpo vai direto para a cifragem do Baileys, que grava
   * só o arquivo cifrado numa pasta temporária, manda e apaga. Pedido cortado no meio: nada sai.
   */
  async enviarArquivo(req) {
    let d = null;
    try {
      const bruto = String(req.headers['x-omni-envio'] ?? '');
      if (bruto.length <= 8192) d = JSON.parse(Buffer.from(bruto, 'base64url').toString('utf8'));
    } catch {
      d = null;
    }
    const jid = String(d?.jid ?? '');
    const tamanho = Number(d?.tamanho);
    const mimetype = String(d?.mimetype ?? '');
    const exp = Number(d?.expiracao ?? 0);
    if (!d || (!PESSOA.test(jid) && !GRUPO.test(jid)) || !Number.isInteger(tamanho) || tamanho < 1 || tamanho > MAX_ARQUIVO ||
        Number(req.headers['content-length']) !== tamanho || mimetype.length > 100 || !MIME.test(mimetype) || (exp && !DURACOES.has(exp))) {
      throw Object.assign(new Error('dados_invalidos'), { status: 400 });
    }
    const l = this.linha(d.telefone);
    const nome = String(d.nome ?? '').replace(/[\x00-\x1f\x7f/\\]/g, '_').trim().slice(0, 255) || 'arquivo';
    const legenda = typeof d.legenda === 'string' && d.legenda.trim() ? d.legenda.trim().slice(0, 1024) : undefined;
    // Se o Baileys desistir no meio, o pedido continua aberto para responder o erro (atender lê o resto).
    const corpo = Readable.from(req.iterator({ destroyOnReturn: false }), { objectMode: false });
    const r = await l.sock.sendMessage(jid, { document: { stream: corpo }, mimetype, fileName: nome, caption: legenda }, exp ? { ephemeralExpiration: exp } : {});
    if (!r?.key?.id) throw Object.assign(new Error('falhou'), { status: 502 });
    avisarQueSaiu(l.sock, r);
    return { id: r.key.id, jid: r.key.remoteJid };
  }

  autorizado(req) {
    const recebido = Buffer.from(String(req.headers.authorization ?? ''));
    const esperado = Buffer.from('Bearer ' + this.token);
    return req.method === 'POST' && (req.url === '/v1/acoes' || req.url === '/v1/arquivo') && !req.headers.origin && req.headers.host === this.esperado &&
      recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
  }

  async atender(req, res) {
    const responder = (status, corpo) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(corpo));
    };
    if (!this.autorizado(req)) return responder(401, { erro: 'nao_autorizado' });
    if (req.url === '/v1/arquivo') {
      try {
        return responder(200, await this.enviarArquivo(req));
      } catch (e) {
        req.resume();
        return responder(e?.status ?? 502, { erro: e?.status ? e.message : 'falhou' });
      }
    }
    let texto = '';
    try {
      for await (const parte of req) {
        texto += parte;
        if (texto.length > MAX_CORPO) return responder(413, { erro: 'grande_demais' });
      }
      return responder(200, await this.executar(JSON.parse(texto)));
    } catch (e) {
      // Só o código: nada de dados da conversa no log.
      return responder(e?.status ?? 502, { erro: e?.status ? e.message : 'falhou' });
    }
  }
}
