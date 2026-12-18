// Só dentro da imagem (build do Dockerfile.chamadas), com o Baileys de verdade: o Baileys cifra um contactAction (encodeSyncdPatch) e a ponte decifra pela leitura só de leitura.
import assert from 'node:assert/strict';
const U = await import('../Utils/index.js');
const { proto } = await import('../../WAProto/index.js');
const { PonteDeAcoes } = await import('./acoes.mjs');
const keyId = Buffer.from('AAAAAAAB', 'base64').toString('base64');
const keyData = Buffer.alloc(32, 5);
const getKey = async (id) => (id === keyId ? { keyData } : undefined);
const patchDe = (jid, nome, op) => U.encodeSyncdPatch({ syncAction: { contactAction: { fullName: nome, firstName: nome.split(' ')[0] } }, index: ['contact', jid], type: 'critical_unblock_low', apiVersion: 2, operation: op }, keyId, U.newLTHashState(), getKey);
const a = await patchDe('5547900000011@s.whatsapp.net', 'Ana Campo', proto.SyncdMutation.SyncdOperation.SET);
const b = await patchDe('5547900000012@s.whatsapp.net', 'Bia Obra', proto.SyncdMutation.SyncdOperation.SET);
const rec = (x) => x.patch.mutations[0].record;
// Registro estragado: mesmo id de chave, conteúdo trocado.
const estragado = proto.SyncdRecord.fromObject({ ...rec(b), value: { blob: Buffer.concat([Buffer.alloc(48, 9), Buffer.alloc(32)]) } });
const sock = {
  ws: { isOpen: true }, ev: { on() {} },
  authState: { creds: { me: { id: '5547900000001:3@s.whatsapp.net' } }, keys: { get: async (t, ids) => Object.fromEntries(ids.map((i) => [i, t === 'app-state-sync-key' && i === keyId ? proto.Message.AppStateSyncKeyData.create({ keyData }) : undefined])) } },
  query: async () => ({}),
};
const B = { extractSyncdPatches: async () => ({ critical_unblock_low: { snapshot: { version: { version: 7 }, records: [rec(a), estragado, rec(b)] }, patches: [], hasMorePatches: false } }), downloadExternalPatch: U.downloadExternalPatch, aesDecrypt: U.aesDecrypt, hkdf: U.hkdf, proto };
const p = new PonteDeAcoes({ token: 'x'.repeat(40), escutar: false, baileys: B });
p.attach(sock);
const r = await p.executar({ telefone: '5547900000001', acao: 'contatos' });
assert.deepEqual(r.contatos.map((c) => c.nome).sort(), ['Ana Campo', 'Bia Obra']);
assert.equal(r.diagnostico.ignorados, 1);
// Chave como a Evolution 2.3.7 grava (keyData em texto base64, sem o patch da imagem): também abre.
const sockTexto = { ...sock, authState: { ...sock.authState, keys: { get: async (t, ids) => Object.fromEntries(ids.map((i) => [i, t === 'app-state-sync-key' && i === keyId ? { keyData: keyData.toString('base64') } : undefined])) } } };
const p3 = new PonteDeAcoes({ token: 'x'.repeat(40), escutar: false, baileys: B });
p3.attach(sockTexto);
assert.equal((await p3.executar({ telefone: '5547900000001', acao: 'contatos' })).contatos.length, 2);
// E o carregamento padrão (sem injeção) acha as peças do Baileys da imagem.
const p2 = new PonteDeAcoes({ token: 'x'.repeat(40), escutar: false });
const pecas = await p2.baileys();
assert.equal(typeof pecas.extractSyncdPatches, 'function'); assert.equal(typeof pecas.downloadContentFromMessage, 'function'); assert.equal(typeof pecas.hkdf, 'function'); assert.equal(typeof pecas.proto.SyncActionData.decode, 'function');
assert.equal(typeof pecas.generateWAMessageFromContent, 'function');
// Voto de enquete: o que a ponte cifra, o decryptPollVote do Baileys abre (as mesmas opções).
const { cifrarVoto } = await import('./acoes.mjs');
const { createHash } = await import('node:crypto');
const segredo = Buffer.alloc(32, 3);
const ctx = { enqueteId: '3EB0POLL', criador: '5547900000011@s.whatsapp.net', votante: '5547900000001@s.whatsapp.net' };
const voto = cifrarVoto({ ...ctx, segredo, opcoes: ['Sim', 'Talvez'], encode: (m) => proto.Message.PollVoteMessage.encode(m).finish() });
const aberto = U.decryptPollVote(voto, { pollCreatorJid: ctx.criador, pollMsgId: ctx.enqueteId, pollEncKey: segredo, voterJid: ctx.votante });
assert.deepEqual(aberto.selectedOptions.map((b) => Buffer.from(b).toString('hex')), ['Sim', 'Talvez'].map((o) => createHash('sha256').update(o).digest('hex')));
// Arquivo grande: o documento em fluxo, como a ponte manda, vira a mensagem de verdade; e o tamanho de 2 GB (passa de 32 bits) vai inteiro.
const { MAX_ARQUIVO } = await import('./acoes.mjs');
const { Readable } = await import('node:stream');
const { stat } = await import('node:fs/promises');
const conteudo = Buffer.alloc(3 * 1024 * 1024 + 7, 5);
let noDisco = 0;
const doc = (await U.generateWAMessageContent(
  { document: { stream: Readable.from([conteudo.subarray(0, 1000), conteudo.subarray(1000)], { objectMode: false }) }, mimetype: 'video/mp4', fileName: 'obra.mp4', caption: 'Visita' },
  { upload: async (caminho) => ((noDisco = (await stat(caminho)).size), { mediaUrl: 'https://mmg.whatsapp.net/v/x', directPath: '/v/x' }) },
)).documentMessage;
assert.equal(noDisco, (Math.floor(conteudo.length / 16) + 1) * 16 + 10);
assert.equal(Number(doc.fileLength), conteudo.length);
assert.ok(Buffer.from(doc.fileSha256).equals(createHash('sha256').update(conteudo).digest()));
assert.deepEqual([doc.fileName, doc.mimetype, doc.caption, doc.directPath], ['obra.mp4', 'video/mp4', 'Visita', '/v/x']);
const deDoisGb = proto.Message.decode(proto.Message.encode(proto.Message.fromObject({ documentMessage: { fileLength: MAX_ARQUIVO } })).finish());
assert.equal(Number(deDoisGb.documentMessage.fileLength), MAX_ARQUIVO);
// Resposta a opção de empresa: cada formato vira a mensagem de verdade do Baileys, citando, e passa pelo encode/decode.
const { respostaDeOpcao } = await import('./acoes.mjs');
const quoted = { key: { remoteJid: '5547900000099@s.whatsapp.net', fromMe: false, id: 'wamid.HBgM=+/x' }, message: { conversation: 'Escolha uma opção:' } };
for (const [corpo, tipo, confere] of [
  [{ formato: 'lista', opcaoId: 'op_exame', texto: 'Agendar exame', descricao: 'Exames' }, 'listResponseMessage', (x) => x.singleSelectReply.selectedRowId === 'op_exame' && x.title === 'Agendar exame' && x.listType === 1],
  [{ formato: 'botoes', opcaoId: 'sim', texto: 'Sim' }, 'buttonsResponseMessage', (x) => x.selectedButtonId === 'sim' && x.selectedDisplayText === 'Sim' && x.type === 1],
  [{ formato: 'modelo', opcaoId: 'h', texto: 'Ver horários', indice: 2 }, 'templateButtonReplyMessage', (x) => x.selectedId === 'h' && x.selectedIndex === 2],
  [{ formato: 'fluxo', opcaoId: 'r', texto: 'Rastrear' }, 'interactiveResponseMessage', (x) => x.body.text === 'Rastrear' && JSON.parse(x.nativeFlowResponseMessage.paramsJson).id === 'r'],
]) {
  const msg = U.generateWAMessageFromContent('5547900000099@s.whatsapp.net', respostaDeOpcao(corpo), { userJid: '5547900000001:3@s.whatsapp.net', quoted, ephemeralExpiration: corpo.formato === 'modelo' ? 604800 : undefined });
  const volta = proto.Message.decode(proto.Message.encode(msg.message).finish());
  const x = volta[tipo] ?? volta.ephemeralMessage?.message?.[tipo];
  assert.ok(x && confere(x), tipo);
  assert.equal(x.contextInfo.stanzaId, 'wamid.HBgM=+/x');
  assert.equal(x.contextInfo.participant, '5547900000099@s.whatsapp.net');
  assert.equal(x.contextInfo.quotedMessage.conversation, 'Escolha uma opção:');
  if (corpo.formato === 'modelo') assert.equal(x.contextInfo.expiration, 604800);
}
// Figurinha com som (com o patch-figurinha-com-som da imagem): o que a ponte monta passa pelo fio e volta com o som;
// e o ffmpeg da imagem converte vídeo (animação + som) e áudio (só o som) nos limites do WhatsApp.
const { prepararFigurinha, tipoDoSom, segundosDoOgg, webpAnimada, MAX_SOM_DA_FIGURINHA } = await import('./acoes.mjs');
const somMsg = U.generateWAMessageFromContent('5547900000099@s.whatsapp.net', { audioStickerMessage: { message: { stickerMessage: { directPath: '/v/fig', mimetype: 'image/webp', audioMessage: { directPath: '/v/som', mimetype: 'audio/ogg; codecs=opus', seconds: 3 } } } } }, { userJid: '5547900000001:3@s.whatsapp.net', ephemeralExpiration: 86400 });
const somVolta = proto.Message.decode(proto.Message.encode(somMsg.message).finish());
assert.equal(somVolta.audioStickerMessage.message.stickerMessage.audioMessage.directPath, '/v/som');
assert.equal(somVolta.audioStickerMessage.message.stickerMessage.contextInfo.expiration, 86400);
const ponteImagem = new PonteDeAcoes({ token: 'x'.repeat(40), escutar: false });
assert.ok(ponteImagem.ffmpeg, 'o ffmpeg da imagem foi achado');
const { spawnSync } = await import('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const pasta = mkdtempSync(join(tmpdir(), 'omni-check-'));
const gerar = (args, nome) => {
  const r = spawnSync(ponteImagem.ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args, join(pasta, nome)]);
  assert.equal(r.status, 0, String(r.stderr));
  return readFileSync(join(pasta, nome));
};
const video = gerar(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-shortest', '-c:v', 'mpeg4', '-c:a', 'aac'], 'v.mp4');
const mudo = gerar(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=3', '-c:v', 'mpeg4'], 'm.mp4');
const longo = gerar(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=40', '-c:a', 'pcm_s16le'], 'a.wav');
rmSync(pasta, { recursive: true, force: true });
const deVideo = await prepararFigurinha({ ffmpeg: ponteImagem.ffmpeg, origem: video, video: true, inicio: 1 });
assert.ok(webpAnimada(deVideo.imagem), 'animação em WebP');
assert.ok(deVideo.imagem.length <= 1024 * 1024);
assert.equal(tipoDoSom(deVideo.som), 'audio/ogg; codecs=opus');
assert.ok(deVideo.segundos >= 7 && deVideo.segundos <= 8, `som do vídeo: ${deVideo.segundos} s`);
const semSom = await prepararFigurinha({ ffmpeg: ponteImagem.ffmpeg, origem: mudo, video: true });
assert.ok(webpAnimada(semSom.imagem) && semSom.som === null);
const deAudio = await prepararFigurinha({ ffmpeg: ponteImagem.ffmpeg, origem: longo, video: false });
assert.equal(deAudio.imagem, null);
assert.ok(deAudio.som.length <= MAX_SOM_DA_FIGURINHA && Math.round(segundosDoOgg(deAudio.som)) === 30 && deAudio.segundos === 30);
await assert.rejects(prepararFigurinha({ ffmpeg: ponteImagem.ffmpeg, origem: Buffer.from('não é mídia'), video: false }), (e) => e.status === 422);
console.log('IDA_E_VOLTA_OK', JSON.stringify(r.diagnostico), 'VOTO_OK', 'RESPOSTA_OK', 'FIGURINHA_COM_SOM_OK', deVideo.imagem.length, deVideo.som.length);
