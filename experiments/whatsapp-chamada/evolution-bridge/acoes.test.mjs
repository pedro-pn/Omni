import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';

import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { request } from 'node:http';

import { cifrarVoto, ligacaoDoRegistro, MAX_ARQUIVO, PonteDeAcoes, prepararFigurinha, segundosDoOgg, somDaFavorita, tiqueDoGrupo, tipoDoSom, webpAnimada } from './acoes.mjs';

const TOKEN = 'x'.repeat(40);

// Baileys falso: o "registro cifrado" é o JSON da ação; "RUIM" no começo não decifra (como o bad decrypt).
const baileys = (colecao, outras = {}) => ({
  extractSyncdPatches: async (r) => {
    const nome = r?.nome ?? 'critical_unblock_low';
    return { [nome]: { critical_unblock_low: colecao, ...outras }[nome] };
  },
  downloadContentFromMessage: async (m) => [Buffer.from(`webp:${m.directPath}`)],
  downloadExternalPatch: async () => ({ mutations: [] }),
  hkdf: async () => Buffer.alloc(160, 7),
  aesDecrypt: (buf) => {
    if (buf.toString().startsWith('RUIM')) throw new Error('bad decrypt');
    return buf;
  },
  proto: { SyncActionData: { decode: (buf) => { const o = JSON.parse(buf.toString()); return { index: Buffer.from(JSON.stringify(o.index)), value: o.value }; } } },
});
const registro = (jid, acao, chave = 'K1') => ({
  keyId: { id: Buffer.from(chave) },
  value: { blob: Buffer.concat([Buffer.from(JSON.stringify({ index: ['contact', jid], value: { contactAction: acao } })), Buffer.alloc(32)]) },
});
const registroDe = (indice, valor, chave = 'K1') => ({
  keyId: { id: Buffer.from(chave) },
  value: { blob: Buffer.concat([Buffer.from(JSON.stringify({ index: indice, value: valor })), Buffer.alloc(32)]) },
});
const ruim = () => ({ keyId: { id: Buffer.from('K1') }, value: { blob: Buffer.concat([Buffer.from('RUIM'), Buffer.alloc(32)]) } });

function sessao(telefone, { versoes = { critical_unblock_low: { version: 42 }, regular_low: { version: 9 } } } = {}) {
  const ev = new EventEmitter();
  const chamadas = [];
  const consultar = async (no) => (chamadas.push(['query', no.content[0].content[0].attrs]), { nome: no.content[0].content[0].attrs.name });
  const sock = {
    ws: { isOpen: true },
    ev,
    authState: {
      creds: { me: { id: `${telefone}:12@s.whatsapp.net` } },
      keys: {
        set: async () => {},
        get: async (tipo, ids) =>
          Object.fromEntries(ids.map((i) => [i, tipo === 'app-state-sync-version' ? (versoes[i] ?? null) : tipo === 'app-state-sync-key' && i === Buffer.from('K1').toString('base64') ? { keyData: Buffer.alloc(32, 1) } : undefined])),
      },
    },
    signalRepository: {
      lidMapping: {
        getLIDForPN: async (pn) => (pn === '5547900000077@s.whatsapp.net' ? '777777777777777:0@lid' : null),
        getPNForLID: async (lid) => (lid === '777777777777777@lid' ? '5547900000077:0@s.whatsapp.net' : null),
      },
    },
    query: async (no) => {
      if (no.attrs.xmlns !== 'blocklist') return consultar(no);
      if (no.attrs.type === 'set') return void chamadas.push(['bloqueio', no.content[0].attrs]);
      return { tag: 'iq', content: [{ tag: 'list', attrs: {}, content: [
        { tag: 'item', attrs: { jid: '777777777777777@lid', pn_jid: '5547900000077@s.whatsapp.net' } },
        { tag: 'item', attrs: { jid: '5547900000088:3@s.whatsapp.net' } },
        { tag: 'item', attrs: { jid: 'x@broadcast' } },
      ] }] };
    },
    resyncAppState: async (colecoes, inicial) => chamadas.push(['resync', colecoes, inicial]),
    addOrEditContact: async (jid, c) => chamadas.push(['contato', jid, c]),
    chatModify: async (m, jid) => chamadas.push(['modify', m, jid]),
    sendMessage: async (jid, m) => chamadas.push(['send', jid, m]),
    sendPresenceUpdate: async (tipo, jid) => chamadas.push(['presenca', tipo, jid ?? null]),
    presenceSubscribe: async (jid) => chamadas.push(['assinar', jid]),
    readMessages: async (chaves) => chamadas.push(['ler', chaves]),
    groupToggleEphemeral: async (jid, s) => chamadas.push(['temporarias-grupo', jid, s]),
    fetchPrivacySettings: async () => ({ last: 'contacts', online: 'match_last_seen', profile: 'all', status: 'contacts', readreceipts: 'all', groupadd: 'estranho', calladd: 'all' }),
    updateLastSeenPrivacy: async (v) => chamadas.push(['privacidade', 'last', v]),
    updateReadReceiptsPrivacy: async (v) => chamadas.push(['privacidade', 'readreceipts', v]),
    updateDefaultDisappearingMode: async (s) => chamadas.push(['temporarias-padrao', s]),
  };
  sock.sendMessage = async (jid, m, o) => (chamadas.push(['send', jid, m, o]), { key: { id: 'NOVA1', remoteJid: jid } });
  return { sock, chamadas, ev };
}

test('agenda lida do servidor sem mexer no estado: registro que não abre é pulado, os outros valem; REMOVE tira', async () => {
  const colecao = {
    snapshot: {
      version: { version: 48 },
      records: [
        registro('5547900000011@s.whatsapp.net', { fullName: 'Ana Campo', lidJid: '222222222222222@lid' }),
        ruim(),
        registro('5547900000012@s.whatsapp.net', { fullName: '+55 47 90000-0012' }), // "nome" que é só o número
        registro('5547900000013@s.whatsapp.net', { fullName: 'Caio Removido' }),
        registro('5547900000014@s.whatsapp.net', { fullName: 'Sem Chave' }, 'K9'),
        registro('120363000000000001@g.us', { fullName: 'Grupo' }),
      ],
    },
    patches: [{ version: { version: 49 }, mutations: [{ operation: 1, record: registro('5547900000013@s.whatsapp.net', { fullName: 'Caio Removido' }) }] }],
    hasMorePatches: false,
  };
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys(colecao) });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const r = await p.executar({ telefone: '5547900000001', acao: 'contatos' });
  assert.deepEqual(r.contatos, [{ jid: '5547900000011@s.whatsapp.net', lid: '222222222222222@lid', telefone: '5547900000011@s.whatsapp.net', nome: 'Ana Campo' }]);
  assert.equal(r.completa, true);
  assert.deepEqual(r.diagnostico, { versaoDaColecao: 49, registros: 7, ignorados: 1, semChave: 1, doServidor: 1, doHistorico: 0, eventosNaLeitura: 0 });
  // Pediu a coleção do zero (snapshot) e não chamou o resync do Baileys.
  assert.deepEqual(s.chamadas, [['query', { name: 'critical_unblock_low', version: '0', return_snapshot: 'true' }]]);
});

test('o histórico só acrescenta (nunca apaga) e o servidor vence; grupos não entram; sem servidor, a lista do histórico é completa só se houve histórico', async () => {
  const colecao = { snapshot: { version: { version: 3 }, records: [registro('5547900000011@s.whatsapp.net', { fullName: 'Ana Campo' })] }, patches: [], hasMorePatches: false };
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys(colecao) });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  s.ev.emit('messaging-history.set', {
    contacts: [
      { id: '5547900000011@s.whatsapp.net', name: 'Ana (histórico)' },
      { id: '5547900000016@s.whatsapp.net', name: 'Eva Salva' },
      { id: '5547900000016@s.whatsapp.net', name: undefined }, // conversa sem nome no histórico: não apaga
      { id: '120363000000000001@g.us', name: 'Obra Fictícia' },
    ],
  });
  s.ev.emit('contacts.upsert', [{ id: '5547900000017@s.whatsapp.net', name: 'Fábio' }, { id: '5547900000017@s.whatsapp.net', name: undefined }]); // a agenda apaga
  const r = await p.executar({ telefone: '5547900000001', acao: 'contatos' });
  assert.deepEqual(r.contatos.map((c) => c.nome).sort(), ['Ana Campo', 'Eva Salva']);

  const falha = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: { ...baileys(colecao), extractSyncdPatches: async () => { throw new Error('timed out\n at x'); } } });
  const s2 = sessao('5547900000001');
  falha.attach(s2.sock);
  const r2 = await falha.executar({ telefone: '5547900000001', acao: 'contatos' });
  assert.equal(r2.completa, false);
  assert.deepEqual(r2.mensagens, ['leitura: timed out']);
  s2.ev.emit('messaging-history.set', { contacts: [{ id: '5547900000016@s.whatsapp.net', name: 'Eva Salva' }] });
  assert.equal((await falha.executar({ telefone: '5547900000001', acao: 'contatos' })).completa, true);
});

test('alterar o app state só com a coleção sincronizada (senão o Baileys manda na versão 0 e pode corromper o servidor)', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys({}) });
  const s = sessao('5547900000001', { versoes: { critical_unblock_low: null, regular_low: { version: 0 } } });
  p.attach(s.sock);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'contato', jid: '5547900000077@s.whatsapp.net', nome: 'Bruno' }), /colecao_fora_de_sincronia/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'fixar-conversa', jid: '120363000000000001@g.us', fixar: true }), /colecao_fora_de_sincronia/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'favoritar', jid: '5547900000077@s.whatsapp.net', id: 'ABC123', favorita: true }), /colecao_fora_de_sincronia/);
  assert.equal(s.chamadas.filter((c) => c[0] === 'contato' || c[0] === 'modify').length, 0);
  // Tentou sincronizar antes de recusar.
  assert.deepEqual(s.chamadas.filter((c) => c[0] === 'resync').map((c) => c[1][0]), ['critical_unblock_low', 'regular_low', 'regular_low']);
});

test('adicionar contato, fixar conversa, favoritar e fixar mensagem chamam o Baileys com os dados certos', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  await p.executar({ telefone: '+55 (47) 90000-0001', acao: 'contato', jid: '5547900000077@s.whatsapp.net', nome: 'Bruno Silva' });
  await p.executar({ telefone: '5547900000001', acao: 'fixar-conversa', jid: '120363000000000001@g.us', fixar: true });
  await p.executar({ telefone: '5547900000001', acao: 'favoritar', jid: '5547900000077@s.whatsapp.net', id: 'ABC123', fromMe: false, favorita: true });
  await p.executar({ telefone: '5547900000001', acao: 'fixar-mensagem', jid: '120363000000000001@g.us', id: 'ABC124', fromMe: false, participante: '5547900000011@s.whatsapp.net', fixar: true });
  const a = s.chamadas.filter((c) => c[0] !== 'resync');
  assert.deepEqual(a[0], ['contato', '5547900000077@s.whatsapp.net', { fullName: 'Bruno Silva', firstName: 'Bruno', saveOnPrimaryAddressbook: true, pnJid: '5547900000077@s.whatsapp.net' }]);
  assert.deepEqual(a[1], ['modify', { pin: true }, '120363000000000001@g.us']);
  assert.deepEqual(a[2], ['modify', { star: { messages: [{ id: 'ABC123', fromMe: false }], star: true } }, '5547900000077@s.whatsapp.net']);
  assert.equal(a[3][0], 'send');
  assert.deepEqual(a[3][2].pin, { remoteJid: '120363000000000001@g.us', fromMe: false, id: 'ABC124', participant: '5547900000011@s.whatsapp.net' });
  assert.equal(a[3][2].type, 1);
});

test('recusa: linha de outro número, JID inválido, ação desconhecida; e a configuração exige token longo', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  p.attach(sessao('5547900000001').sock);
  await assert.rejects(p.executar({ telefone: '5547900000002', acao: 'contatos' }), /linha_indisponivel/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'contato', jid: 'x@broadcast', nome: 'A' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'apagar-tudo' }), /acao_desconhecida/);
  assert.throws(() => new PonteDeAcoes({ token: 'curto', escutar: false }), /invalid_acoes_config/);
});

test('HTTP: só POST /v1/acoes com o token, o Host esperado e sem Origin', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, hostname: 'evolution', port: 8099 });
  const req = (h) => ({ method: 'POST', url: '/v1/acoes', headers: { host: 'evolution:8099', authorization: `Bearer ${TOKEN}`, ...h } });
  assert.equal(p.autorizado(req({})), true);
  assert.equal(p.autorizado(req({ authorization: 'Bearer errado' })), false);
  assert.equal(p.autorizado(req({ origin: 'https://site.invalid' })), false);
  assert.equal(p.autorizado(req({ host: 'outro:8099' })), false);
  assert.equal(p.autorizado({ ...req({}), method: 'GET' }), false);
});

test('lids: o telefone de cada @lid pelo mapeamento da sessão e o meu @lid; nada além de @lid', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  s.sock.authState.creds.me.lid = '111111111111111:12@lid';
  s.sock.signalRepository = { lidMapping: { getPNForLID: async (lid) => (lid === '222222222222222@lid' ? '5547900000011:0@s.whatsapp.net' : null) } };
  p.attach(s.sock);
  const r = await p.executar({ telefone: '5547900000001', acao: 'lids', lids: ['222222222222222@lid', '333333333333333@lid', '5547900000012@s.whatsapp.net'] });
  assert.deepEqual(r, { mapa: { '222222222222222@lid': '5547900000011', '333333333333333@lid': null }, eu: '111111111111111@lid' });
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'lids', lids: 'x' }), /dados_invalidos/);
});

test('perfil comercial: só os campos preenchidos, sites válidos (até 2), e-mail conferido', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys({}) });
  const s = sessao('5547900000001');
  s.sock.updateBussinesProfile = async (d) => s.chamadas.push(['comercial', d]);
  p.attach(s.sock);
  await p.executar({ telefone: '5547900000001', acao: 'perfil-comercial', descricao: '  Filtragem de óleo  ', endereco: '', email: 'contato@exemplo.invalid', sites: ['https://exemplo.invalid', 'javascript:x', 'https://b.invalid', 'https://c.invalid'] });
  assert.deepEqual(s.chamadas.at(-1), ['comercial', { description: 'Filtragem de óleo', address: undefined, email: 'contato@exemplo.invalid', websites: ['https://exemplo.invalid', 'https://b.invalid'] }]);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'perfil-comercial', email: 'sem-arroba' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'perfil-comercial' }), /dados_invalidos/);
});

test('figurinhas favoritas do celular: lê as coleções só de leitura, tira as desfavoritadas e baixa pelo id', async () => {
  const fav = (hash, extra = {}) => ({ stickerAction: { imageHash: hash, directPath: `/d/${hash}`, mediaKey: Buffer.alloc(32, 1), url: `https://mmg.invalid/${hash}`, mimetype: 'image/webp', width: 512, height: 512, isFavorite: true, ...extra } });
  const colecoes = {
    regular_high: { snapshot: { version: { version: 3 }, records: [registroDe(['favoriteSticker', 'AAAA'], fav('AAAA')), registroDe(['favoriteSticker', 'BBBB'], fav('BBBB'))] }, patches: [{ version: { version: 4 }, mutations: [{ operation: 0, record: registroDe(['favoriteSticker', 'BBBB'], fav('BBBB', { isFavorite: false })) }] }], hasMorePatches: false },
    regular_low: { snapshot: { version: { version: 1 }, records: [registroDe(['pin_v1', 'x@s.whatsapp.net'], { pinAction: { pinned: true } })] }, patches: [], hasMorePatches: false },
  };
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys({ snapshot: { version: { version: 1 }, records: [] }, patches: [], hasMorePatches: false }, colecoes) });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const r = await p.executar({ telefone: '5547900000001', acao: 'figurinhas' });
  assert.deepEqual(r, { figurinhas: [{ id: 'AAAA', mimetype: 'image/webp', largura: 512, altura: 512, animada: false, som: false }] });
  assert.deepEqual(s.chamadas.filter((c) => c[0] === 'query').map((c) => c[1].name), ['regular_high', 'regular_low', 'regular', 'critical_block', 'critical_unblock_low']);
  const f = await p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'AAAA' });
  assert.equal(Buffer.from(f.base64, 'base64').toString(), 'webp:/d/AAAA');
  // Guardada por 10 min: a segunda lista não lê de novo.
  await p.executar({ telefone: '5547900000001', acao: 'figurinhas' });
  assert.equal(s.chamadas.filter((c) => c[0] === 'query').length, 5);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'BBBB' }), /inexistente/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'figurinha', id: '../x' }), /dados_invalidos/);
});

// Protobuf à mão (só para os testes): campo de bytes/texto e de número.
const varint = (n) => {
  const b = [];
  let v = BigInt(n);
  do {
    let x = Number(v & 0x7fn);
    v >>= 7n;
    if (v) x |= 0x80;
    b.push(x);
  } while (v);
  return Buffer.from(b);
};
const pbBytes = (numero, valor) => Buffer.concat([varint((numero << 3) | 2), varint(valor.length), Buffer.from(valor)]);
const pbNum = (numero, valor) => Buffer.concat([varint(numero << 3), varint(valor)]);
/** Ogg Opus mínimo: página com OpusHead (pre-skip 312) e a última com a posição em amostras de 48 kHz. */
const oggOpus = (segundos) => {
  const cabeca = Buffer.alloc(19);
  cabeca.write('OpusHead', 0, 'latin1');
  cabeca[8] = 1;
  cabeca[9] = 1;
  cabeca.writeUInt16LE(312, 10);
  const pagina = (posicao, dados) => {
    const h = Buffer.alloc(27);
    h.write('OggS', 0, 'latin1');
    h.writeBigUInt64LE(BigInt(posicao), 6);
    h[26] = 1;
    return Buffer.concat([h, Buffer.from([dados.length]), dados]);
  };
  return Buffer.concat([pagina(0, cabeca), pagina(Math.round(segundos * 48_000) + 312, Buffer.alloc(10, 1))]);
};

test('figurinha com som: formatos do WhatsApp, duração do Ogg, WebP animada e o som da favorita lido dos bytes', () => {
  const ogg = oggOpus(4.2);
  assert.equal(tipoDoSom(ogg), 'audio/ogg; codecs=opus');
  assert.equal(Math.round(segundosDoOgg(ogg) * 10), 42);
  const m4a = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.alloc(16)]);
  assert.equal(tipoDoSom(m4a), 'audio/mp4');
  assert.equal(tipoDoSom(Buffer.from('ID3\x04\x00 mp3 qualquer')), null);
  assert.equal(segundosDoOgg(m4a), null);
  const vp8x = (flags) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.alloc(4), Buffer.from([flags]), Buffer.alloc(9)]);
  assert.equal(webpAnimada(vp8x(0x02)), true);
  assert.equal(webpAnimada(vp8x(0x10)), false);
  // SyncActionData { value (2): SyncActionValue { stickerAction (33): StickerAction { directPath (5), audio (14): StickerAudio } } }
  const audio = Buffer.concat([pbBytes(1, 'https://mmg.invalid/som'), pbBytes(2, 'audio/ogg; codecs=opus'), pbNum(5, 7), pbBytes(7, Buffer.alloc(32, 4)), pbBytes(9, '/v/som')]);
  const acao = Buffer.concat([pbBytes(5, '/v/fig'), pbNum(9, 1), pbBytes(14, audio)]);
  const claro = Buffer.concat([pbBytes(1, '["favoriteSticker","AAAA"]'), pbBytes(2, Buffer.concat([pbNum(1, 1700000000), pbBytes(33, acao)])), pbNum(4, 2)]);
  const som = somDaFavorita(claro);
  assert.deepEqual({ ...som, mediaKey: som.mediaKey.toString('hex') }, { url: 'https://mmg.invalid/som', directPath: '/v/som', mediaKey: Buffer.alloc(32, 4).toString('hex'), mimetype: 'audio/ogg; codecs=opus', segundos: 7 });
  // Favorita sem som e bytes que não são protobuf: sem som, sem erro.
  assert.equal(somDaFavorita(Buffer.concat([pbBytes(2, pbBytes(33, pbBytes(5, '/v/fig')))])), null);
  assert.equal(somDaFavorita(Buffer.from('{"index":["x"]}')), null);
});

test('figurinha com som: a favorita do celular traz o som; som vencido no WhatsApp não segura a figurinha', async () => {
  const fav = (hash, audio) => registroDe(['favoriteSticker', hash], { stickerAction: { imageHash: hash, directPath: `/d/${hash}`, mediaKey: Buffer.alloc(32, 1), url: `https://mmg.invalid/${hash}`, mimetype: 'image/webp', isFavorite: true, ...(audio ? { audio } : {}) } });
  const colecoes = { regular_high: { snapshot: { version: { version: 3 }, records: [fav('COMSOM', { directPath: '/s/COMSOM', mediaKey: Buffer.alloc(32, 2), seconds: 4 }), fav('VENCIDO', { directPath: '/s/VENCIDO', mediaKey: Buffer.alloc(32, 2) }), fav('MUDA')] }, patches: [], hasMorePatches: false } };
  const b = baileys({ snapshot: { version: { version: 1 }, records: [] }, patches: [], hasMorePatches: false }, colecoes);
  const tipos = [];
  b.downloadContentFromMessage = async (m, tipo) => {
    tipos.push([m.directPath, tipo]);
    if (m.directPath === '/s/VENCIDO') throw Object.assign(new Error('Failed to fetch stream'), { isBoom: true, output: { statusCode: 404 } });
    return [m.directPath.startsWith('/s/') ? oggOpus(4) : Buffer.from(`webp:${m.directPath}`)];
  };
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: b });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const lista = await p.executar({ telefone: '5547900000001', acao: 'figurinhas' });
  assert.deepEqual(Object.fromEntries(lista.figurinhas.map((f) => [f.id, f.som])), { COMSOM: true, VENCIDO: true, MUDA: false });
  const comSom = await p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'COMSOM' });
  assert.equal(comSom.som.mimetype, 'audio/ogg; codecs=opus');
  assert.equal(comSom.som.segundos, 4);
  assert.ok(Buffer.from(comSom.som.base64, 'base64').equals(oggOpus(4)));
  assert.deepEqual(tipos.slice(0, 2), [['/d/COMSOM', 'sticker'], ['/s/COMSOM', 'audio']]);
  const vencido = await p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'VENCIDO' });
  assert.equal(Buffer.from(vencido.base64, 'base64').toString(), 'webp:/d/VENCIDO');
  assert.equal(vencido.som, undefined);
  assert.equal((await p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'MUDA' })).som, undefined);
});

test('figurinha com som: sobe a figurinha e o som, manda no invólucro audioStickerMessage e volta ao Omni', async () => {
  const preparadas = [];
  const relays = [];
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    sharp: (img) => ({ resize: () => ({ webp: () => ({ toBuffer: async () => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), img]) }) }) }),
    baileys: {
      prepareWAMessageMedia: async (m, o) => (preparadas.push([m, o.jid, typeof o.upload]), m.sticker ? { stickerMessage: { directPath: '/v/fig', isAnimated: m.isAnimated, mimetype: m.mimetype } } : { audioMessage: { directPath: '/v/som', mimetype: m.mimetype, seconds: m.seconds } }),
      generateWAMessageFromContent: (jid, message, o) => ({ key: { id: 'SOM1', remoteJid: jid, fromMe: true }, message, o }),
    },
  });
  const s = sessao('5547900000001');
  s.sock.waUploadToServer = async () => ({});
  s.sock.relayMessage = async (jid, message, o) => relays.push({ jid, message, o });
  const emitidos = [];
  s.ev.on('messages.upsert', (u) => emitidos.push(u));
  p.attach(s.sock);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.alloc(4), Buffer.from([0x02]), Buffer.alloc(9)]);
  const pedido = { telefone: '5547900000001', acao: 'figurinha-com-som', jid: '5547900000011@s.whatsapp.net', base64: webp.toString('base64'), som: { base64: oggOpus(3).toString('base64'), segundos: 3 }, expiracao: 604800 };
  const r = await p.executar(pedido);
  assert.deepEqual(r, { id: 'SOM1', jid: '5547900000011@s.whatsapp.net' });
  assert.equal(preparadas[0][0].isAnimated, true);
  assert.equal(preparadas[0][1], '5547900000011@s.whatsapp.net');
  assert.equal(preparadas[1][0].mimetype, 'audio/ogg; codecs=opus');
  assert.equal(preparadas[1][0].seconds, 3);
  const fig = relays[0].message.audioStickerMessage.message.stickerMessage;
  assert.equal(fig.directPath, '/v/fig');
  assert.equal(fig.audioMessage.directPath, '/v/som');
  assert.equal(relays[0].o.messageId, 'SOM1');
  assert.equal(emitidos[0].messages[0].key.id, 'SOM1');
  // PNG (criada no Safari) vira WebP antes de subir.
  await p.executar({ ...pedido, base64: Buffer.from('\x89PNG imagem').toString('base64'), expiracao: 0 });
  assert.equal(preparadas[2][0].sticker.toString('latin1', 8, 12), 'WEBP');
  assert.equal(preparadas[2][0].isAnimated, false);
  // Sem som, som que o WhatsApp não toca, longo demais ou destino inválido: recusa antes de subir.
  for (const errado of [{ som: undefined }, { som: { base64: Buffer.from('ID3 mp3').toString('base64'), segundos: 3 } }, { som: { base64: oggOpus(3).toString('base64'), segundos: 31 } }, { som: { base64: oggOpus(45).toString('base64'), segundos: 20 } }, { jid: 'status@broadcast' }, { expiracao: 5 }]) {
    await assert.rejects(p.executar({ ...pedido, ...errado }), /dados_invalidos/);
  }
  assert.equal(preparadas.length, 4);
});

test('figurinha com som: converter sem o ffmpeg da imagem é recusado; origem grande demais também', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: baileys({}), ffmpeg: null });
  await assert.rejects(p.executar({ acao: 'preparar-figurinha', base64: Buffer.from('x').toString('base64'), video: true }), (e) => e.status === 501);
  await assert.rejects(p.executar({ acao: 'preparar-figurinha', base64: '' }), /dados_invalidos/);
  await assert.rejects(prepararFigurinha({ ffmpeg: null, origem: Buffer.from('x'), video: false }), (e) => e.status === 501);
});

test('figurinhas favoritas do celular: uma leitura para o painel todo; arquivo vencido no WhatsApp vira 404 e sai da lista', async () => {
  const fav = (hash) => registroDe(['favoriteSticker', hash], { stickerAction: { imageHash: hash, directPath: `/d/${hash}`, mediaKey: Buffer.alloc(32, 1), url: `https://mmg.invalid/${hash}`, mimetype: 'image/webp', isFavorite: true } });
  const colecoes = { regular_high: { snapshot: { version: { version: 3 }, records: [fav('AAAA'), fav('VELHA'), fav('RUIMX')] }, patches: [], hasMorePatches: false } };
  const b = baileys({ snapshot: { version: { version: 1 }, records: [] }, patches: [], hasMorePatches: false }, colecoes);
  b.downloadContentFromMessage = async (m) => {
    // Como o Baileys: Boom com o código do servidor de mídia.
    if (m.directPath === '/d/VELHA') throw Object.assign(new Error('Failed to fetch stream'), { isBoom: true, output: { statusCode: 410 } });
    if (m.directPath === '/d/RUIMX') throw new Error('bad decrypt');
    return [Buffer.from(`webp:${m.directPath}`)];
  };
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false, baileys: b });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  // O painel pede várias de uma vez, sem a lista guardada (a Evolution reiniciou): uma leitura só.
  const [a] = await Promise.all(['AAAA', 'AAAA', 'AAAA'].map((id) => p.executar({ telefone: '5547900000001', acao: 'figurinha', id })));
  assert.equal(Buffer.from(a.base64, 'base64').toString(), 'webp:/d/AAAA');
  assert.equal(s.chamadas.filter((c) => c[0] === 'query').length, 5);
  // Id que não existe logo depois da leitura não relê as coleções.
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'NADA' }), (e) => e.status === 404 && /inexistente/.test(e.message));
  assert.equal(s.chamadas.filter((c) => c[0] === 'query').length, 5);
  // Arquivo vencido: 404 e some da lista; outra falha segue como falha.
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'VELHA' }), (e) => e.status === 404 && /sem_arquivo/.test(e.message));
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'figurinha', id: 'RUIMX' }), (e) => !e.status && /bad decrypt/.test(e.message));
  const r = await p.executar({ telefone: '5547900000001', acao: 'figurinhas' });
  assert.deepEqual(r.figurinhas.map((f) => f.id), ['AAAA', 'RUIMX']);
});

test('presença: online com renovação (volta a offline sozinho), digitando na conversa, acompanhar quem está nela', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const contato = '5547900000077@s.whatsapp.net';
  await p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'online', jid: contato });
  await p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'digitando', jid: contato });
  await p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'online' });
  assert.deepEqual(s.chamadas, [['presenca', 'available', null], ['assinar', contato], ['presenca', 'composing', contato]]);
  // Sem renovação, 45 s depois volta a offline (uma vez só).
  t.mock.timers.tick(46_000);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(s.chamadas.at(-1), ['presenca', 'unavailable', null]);
  const n = s.chamadas.length;
  t.mock.timers.tick(5_000);
  assert.equal(s.chamadas.length, n);
  // "ausente" encurta para 3 s.
  await p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'online' });
  await p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'ausente' });
  t.mock.timers.tick(4_000);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(s.chamadas.slice(n), [['presenca', 'available', null], ['presenca', 'unavailable', null]]);
  // Recusa: digitando sem conversa, estado desconhecido, JID inválido.
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'digitando' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'invisivel' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'presenca', estado: 'online', jid: 'x@broadcast' }), /dados_invalidos/);
});

test('ler: confirmação de leitura com as chaves certas (quem mandou, no grupo); nada sem mensagem válida', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const grupo = '120363000000000001@g.us';
  const r = await p.executar({ telefone: '5547900000001', acao: 'ler', jid: grupo, mensagens: [{ id: 'ABC123', participante: '5547900000011@s.whatsapp.net' }, { id: 'ABC124', participante: '123456789012345@lid' }, { id: '!!', participante: 'x' }] });
  assert.equal(r.lidas, 2);
  assert.deepEqual(s.chamadas[0], ['ler', [
    { remoteJid: grupo, id: 'ABC123', fromMe: false, participant: '5547900000011@s.whatsapp.net' },
    { remoteJid: grupo, id: 'ABC124', fromMe: false, participant: '123456789012345@lid' },
  ]]);
  await p.executar({ telefone: '5547900000001', acao: 'ler', jid: '5547900000077@s.whatsapp.net', mensagens: [{ id: 'ABC125', participante: '5547900000011@s.whatsapp.net' }] });
  assert.deepEqual(s.chamadas[1], ['ler', [{ remoteJid: '5547900000077@s.whatsapp.net', id: 'ABC125', fromMe: false }]]);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'ler', jid: grupo, mensagens: [] }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'ler', jid: 'x@broadcast', mensagens: [{ id: 'ABC123' }] }), /dados_invalidos/);
});

test('bloquear, silenciar (no celular também), arquivar e lida no celular, temporárias', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001', { versoes: { critical_unblock_low: { version: 42 }, regular_low: { version: 9 }, regular_high: { version: 5 } } });
  p.attach(s.sock);
  const t = '5547900000001';
  const pessoa = '5547900000077@s.whatsapp.net';
  const grupo = '120363000000000001@g.us';
  assert.deepEqual((await p.executar({ telefone: t, acao: 'bloqueados' })).bloqueados, ['777777777777777@lid', '5547900000077@s.whatsapp.net', '5547900000088@s.whatsapp.net']);
  await p.executar({ telefone: t, acao: 'bloquear', jid: pessoa, bloquear: true });
  const ate = Date.now() + 8 * 3600_000;
  await p.executar({ telefone: t, acao: 'silenciar', jid: grupo, ate });
  await p.executar({ telefone: t, acao: 'silenciar', jid: grupo, ate: -1 });
  await p.executar({ telefone: t, acao: 'silenciar', jid: grupo, ate: null });
  await p.executar({ telefone: t, acao: 'arquivar', jid: pessoa, arquivar: true, ultima: { id: 'ABC123', fromMe: false, em: 1764500000000 } });
  await p.executar({ telefone: t, acao: 'marcar-lida', jid: pessoa, lida: false, ultima: { id: 'ABC123', fromMe: false, em: 1764500000000 } });
  await p.executar({ telefone: t, acao: 'temporarias', jid: grupo, segundos: 604800 });
  await p.executar({ telefone: t, acao: 'temporarias', jid: pessoa, segundos: 0 });
  const a = s.chamadas.filter((c) => c[0] !== 'resync');
  assert.deepEqual(a[0], ['bloqueio', { action: 'block', jid: '777777777777777@lid', pn_jid: pessoa }]);
  assert.deepEqual(a.slice(1, 4).map((c) => c[1]), [{ mute: ate }, { mute: -1 }, { mute: null }]);
  const ultimas = [{ key: { remoteJid: pessoa, id: 'ABC123', fromMe: false }, messageTimestamp: 1764500000 }];
  assert.deepEqual(a[4], ['modify', { archive: true, lastMessages: ultimas }, pessoa]);
  assert.deepEqual(a[5], ['modify', { markRead: false, lastMessages: ultimas }, pessoa]);
  assert.deepEqual(a[6], ['temporarias-grupo', grupo, 604800]);
  assert.deepEqual(a[7].slice(0, 3), ['send', pessoa, { disappearingMessagesInChat: false }]);
  // Recusa: silenciar no passado, duração que o WhatsApp não tem, arquivar sem a última mensagem.
  await assert.rejects(p.executar({ telefone: t, acao: 'silenciar', jid: grupo, ate: Date.now() - 1000 }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'temporarias', jid: grupo, segundos: 3600 }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'arquivar', jid: pessoa, arquivar: true }), /dados_invalidos/);
  // Sem a coleção sincronizada, não silencia (o Baileys mandaria na versão 0).
  const s2 = sessao('5547900000002', { versoes: { regular_low: { version: 9 } } });
  p.attach(s2.sock);
  await assert.rejects(p.executar({ telefone: '5547900000002', acao: 'silenciar', jid: grupo, ate: -1 }), /colecao_fora_de_sincronia/);
});

test('bloquear pelo @lid com o número ao lado; desbloquear só pelo @lid; sem @lid, recusa', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const bloquear = (jid, b) => p.executar({ telefone: '5547900000001', acao: 'bloquear', jid, bloquear: b });
  await bloquear('777777777777777@lid', true);
  await bloquear('5547900000077@s.whatsapp.net', false);
  await bloquear('888888888888888@lid', true); // número desconhecido: vai só o @lid
  assert.deepEqual(s.chamadas, [
    ['bloqueio', { action: 'block', jid: '777777777777777@lid', pn_jid: '5547900000077@s.whatsapp.net' }],
    ['bloqueio', { action: 'unblock', jid: '777777777777777@lid' }],
    ['bloqueio', { action: 'block', jid: '888888888888888@lid' }],
  ]);
  await assert.rejects(bloquear('5547900000099@s.whatsapp.net', true), /sem_lid/);
});

test('apagar a conversa em todos os aparelhos: pela última mensagem, só com pessoa e com a coleção sincronizada', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001', { versoes: { regular_high: { version: 5 } } });
  p.attach(s.sock);
  const jid = '5547900000077@s.whatsapp.net';
  const ultima = { id: 'ABC123', fromMe: true, em: 1764500000000 };
  const apagar = (c) => p.executar({ telefone: '5547900000001', acao: 'apagar-conversa', jid, ultima, ...c });
  await apagar({});
  assert.deepEqual(s.chamadas.at(-1), ['modify', { delete: true, lastMessages: [{ key: { remoteJid: jid, id: 'ABC123', fromMe: true }, messageTimestamp: 1764500000 }] }, jid]);
  await assert.rejects(apagar({ jid: '120363000000000001@g.us' }), /dados_invalidos/);
  await assert.rejects(apagar({ ultima: undefined }), /dados_invalidos/);
  const s2 = sessao('5547900000002', { versoes: {} });
  p.attach(s2.sock);
  await assert.rejects(apagar({ telefone: '5547900000002' }), /colecao_fora_de_sincronia/);
});

test('silenciadas do celular: lê a coleção só de leitura; o que venceu ou foi tirado sai', async () => {
  const agora = Date.now();
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    baileys: baileys([], {
      regular_high: {
        snapshot: {
          records: [
            registroDe(['mute', '120363000000000001@g.us'], { muteAction: { muted: true, muteEndTimestamp: -1 } }),
            registroDe(['mute', '5547900000077@s.whatsapp.net'], { muteAction: { muted: true, muteEndTimestamp: agora + 3600_000 } }),
            registroDe(['mute', '5547900000088@s.whatsapp.net'], { muteAction: { muted: true, muteEndTimestamp: agora - 1000 } }),
            registroDe(['mute', '5547900000099@s.whatsapp.net'], { muteAction: { muted: false } }),
            registroDe(['star', '5547900000077@s.whatsapp.net', 'X', '0', '0'], { starAction: { starred: true } }),
          ],
        },
        patches: [],
      },
    }),
  });
  p.attach(sessao('5547900000001').sock);
  const r = await p.executar({ telefone: '5547900000001', acao: 'silenciadas' });
  assert.deepEqual(r.silenciadas, [{ jid: '120363000000000001@g.us', ate: -1 }, { jid: '5547900000077@s.whatsapp.net', ate: agora + 3600_000 }]);
});

test('enviar numa conversa temporária: com a expiração, texto ou arquivo, e a citada (até de um grupo)', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const pessoa = '5547900000077@s.whatsapp.net';
  const r = await p.executar({ telefone: '5547900000001', acao: 'enviar', jid: pessoa, expiracao: 604800, texto: 'Oi', citada: { id: 'ABC123', fromMe: false, jid: '120363000000000001@g.us', participante: '5547900000077@s.whatsapp.net', texto: 'no grupo' } });
  assert.deepEqual(r, { id: 'NOVA1', jid: pessoa });
  assert.deepEqual(s.chamadas[0], ['send', pessoa, { text: 'Oi' }, {
    ephemeralExpiration: 604800,
    quoted: { key: { remoteJid: '120363000000000001@g.us', fromMe: false, id: 'ABC123', participant: '5547900000077@s.whatsapp.net' }, message: { conversation: 'no grupo' } },
  }]);
  await p.executar({ telefone: '5547900000001', acao: 'enviar', jid: pessoa, expiracao: 86400, texto: 'segue', arquivo: { tipo: 'documento', mimetype: 'application/pdf', nome: 'a.pdf', base64: Buffer.from('%PDF').toString('base64') } });
  assert.equal(s.chamadas[1][2].document.toString(), '%PDF');
  assert.equal(s.chamadas[1][2].fileName, 'a.pdf');
  assert.equal(s.chamadas[1][3].ephemeralExpiration, 86400);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'enviar', jid: pessoa, expiracao: 3600, texto: 'Oi' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'enviar', jid: '120363000000000001@g.us', expiracao: 86400, texto: 'Oi' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'enviar', jid: pessoa, expiracao: 86400, arquivo: { tipo: 'voz', mimetype: 'audio/ogg', base64: 'AAAA' } }), /dados_invalidos/);
});

test('privacidade: lê os campos conhecidos e muda um por vez, só com valores que o WhatsApp aceita', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const t = '5547900000001';
  assert.deepEqual((await p.executar({ telefone: t, acao: 'privacidade' })).privacidade, { last: 'contacts', online: 'match_last_seen', profile: 'all', status: 'contacts', readreceipts: 'all', groupadd: null });
  await p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'last', valor: 'none' });
  await p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'readreceipts', valor: 'none' });
  await p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'temporarias', valor: 86400 });
  assert.deepEqual(s.chamadas, [['privacidade', 'last', 'none'], ['privacidade', 'readreceipts', 'none'], ['temporarias-padrao', 86400]]);
  await assert.rejects(p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'readreceipts', valor: 'contacts' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'senha', valor: 'all' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'mudar-privacidade', campo: 'temporarias', valor: 60 }), /dados_invalidos/);
});

test('conta comercial: etiquetas, as conversas de cada uma e as respostas rápidas (só leitura); etiquetar e responder alteram', async () => {
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    baileys: baileys([], {
      regular: {
        snapshot: {
          version: { version: 3 },
          records: [
            registroDe(['label_edit', '1'], { labelEditAction: { name: 'Novo cliente', color: 1, predefinedId: 1 } }),
            registroDe(['label_edit', '2'], { labelEditAction: { name: 'Pago', color: 5 } }),
            registroDe(['label_edit', '3'], { labelEditAction: { name: 'Apagada', color: 2, deleted: true } }),
            registroDe(['label_jid', '1', '5547900000077@s.whatsapp.net'], { labelAssociationAction: { labeled: true } }),
            registroDe(['label_jid', '2', '5547900000077:3@s.whatsapp.net'], { labelAssociationAction: { labeled: true } }),
            registroDe(['label_jid', '2', '120363000000000001@g.us'], { labelAssociationAction: { labeled: false } }),
            registroDe(['label_jid', '3', '5547900000088@s.whatsapp.net'], { labelAssociationAction: { labeled: true } }),
            registroDe(['quick_reply', '1764500000'], { quickReplyAction: { shortcut: 'endereco', message: 'Rua Exemplo, 100' } }),
            registroDe(['quick_reply', '1764500001'], { quickReplyAction: { shortcut: 'velha', message: 'x', deleted: true } }),
          ],
        },
        patches: [],
      },
    }),
  });
  const s = sessao('5547900000001', { versoes: { regular: { version: 3 } } });
  p.attach(s.sock);
  const t = '5547900000001';
  const r = await p.executar({ telefone: t, acao: 'comercial' });
  assert.deepEqual(r.etiquetas, [{ id: '1', nome: 'Novo cliente', cor: 1, predefinida: true }, { id: '2', nome: 'Pago', cor: 5, predefinida: false }]);
  assert.deepEqual(r.porConversa, { '5547900000077@s.whatsapp.net': ['1', '2'] });
  assert.deepEqual(r.respostas, [{ id: '1764500000', atalho: 'endereco', mensagem: 'Rua Exemplo, 100' }]);
  await p.executar({ telefone: t, acao: 'etiquetar', jid: '120363000000000001@g.us', etiqueta: '2', marcar: true });
  await p.executar({ telefone: t, acao: 'resposta-rapida', atalho: '/horario', mensagem: 'Das 8h às 18h.' });
  await p.executar({ telefone: t, acao: 'resposta-rapida', id: '1764500000', apagar: true });
  const criada = await p.executar({ telefone: t, acao: 'criar-etiqueta', nome: 'Orçamento', cor: 7 });
  assert.equal(criada.id, '3');
  const a = s.chamadas.filter((c) => c[0] === 'modify');
  assert.deepEqual(a[0], ['modify', { addChatLabel: { labelId: '2' } }, '120363000000000001@g.us']);
  assert.deepEqual(a[1], ['modify', { quickReply: { shortcut: 'horario', message: 'Das 8h às 18h.' } }, '']);
  assert.deepEqual(a[2], ['modify', { quickReply: { timestamp: '1764500000', deleted: true } }, '']);
  assert.deepEqual(a[3], ['modify', { addLabel: { id: '3', name: 'Orçamento', color: 7, deleted: false } }, '']);
  await assert.rejects(p.executar({ telefone: t, acao: 'resposta-rapida', atalho: 'com espaço', mensagem: 'x' }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'criar-etiqueta', nome: 'X', cor: 20 }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'etiquetar', jid: '120363000000000001@g.us', etiqueta: 'abc', marcar: true }), /dados_invalidos/);
});

test('recibos: quem recebeu e quem leu as minhas mensagens nos grupos (memória por número)', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  const chave = (id) => ({ remoteJid: '120363000000000001@g.us', id, fromMe: true });
  s.ev.emit('message-receipt.update', [
    { key: chave('ABC123'), receipt: { userJid: '5547900000011:2@s.whatsapp.net', receiptTimestamp: 1764500000 } },
    { key: chave('ABC123'), receipt: { userJid: '123456789012345@lid', readTimestamp: 1764500100 } },
  ]);
  s.ev.emit('message-receipt.update', [{ key: chave('ABC123'), receipt: { userJid: '5547900000011@s.whatsapp.net', readTimestamp: 1764500200 } }]);
  const r = await p.executar({ telefone: '5547900000001', acao: 'recibos', ids: ['ABC123', 'NAOTEM1'] });
  assert.deepEqual(r.recibos, {
    ABC123: [
      { quem: '5547900000011@s.whatsapp.net', entregue: 1764500000, lida: 1764500200 },
      { quem: '123456789012345@lid', entregue: 1764500100, lida: 1764500100 },
    ],
    NAOTEM1: null,
  });
});

test('votar: o voto cifrado decifra pelo caminho do Baileys; @lid no grupo endereçado por @lid', async () => {
  const enviadas = [];
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    baileys: {
      proto: { Message: { PollVoteMessage: { encode: (m) => ({ finish: () => Buffer.from(JSON.stringify(m.selectedOptions.map((b) => b.toString('hex')))) }) } } },
      generateWAMessageFromContent: (jid, message) => ({ key: { id: 'VOTO1', remoteJid: jid }, message }),
    },
  });
  const s = sessao('5547900000001');
  s.sock.authState.creds.me.lid = '999999999999999:7@lid';
  s.sock.user = { id: '5547900000001:12@s.whatsapp.net' };
  s.sock.groupMetadata = async () => ({ addressingMode: 'lid' });
  s.sock.signalRepository = { lidMapping: { getLIDForPN: async () => '123456789012345@lid' } };
  s.sock.relayMessage = async (jid, message, o) => enviadas.push({ jid, message, o });
  p.attach(s.sock);
  const segredo = Buffer.alloc(32, 9);
  const r = await p.executar({ telefone: '5547900000001', acao: 'votar', jid: '120363000000000001@g.us', enqueteId: 'POLL1', deMim: false, autor: '5547900000011@s.whatsapp.net', segredo: segredo.toString('base64'), opcoes: ['Sim'] });
  assert.deepEqual(r, { ok: true, votante: '999999999999999@lid', criador: '123456789012345@lid' });
  const u = enviadas[0].message.pollUpdateMessage;
  assert.deepEqual(u.pollCreationMessageKey, { remoteJid: '120363000000000001@g.us', fromMe: false, id: 'POLL1', participant: '123456789012345@lid' });
  // Decifra como o decryptPollVote do Baileys.
  const sign = Buffer.concat([Buffer.from('POLL1'), Buffer.from(r.criador), Buffer.from(r.votante), Buffer.from('Poll Vote'), Buffer.from([1])]);
  const key0 = createHmac('sha256', Buffer.alloc(32)).update(segredo).digest();
  const chave = createHmac('sha256', key0).update(sign).digest();
  const d = createDecipheriv('aes-256-gcm', chave, u.vote.encIv);
  d.setAAD(Buffer.from(`POLL1\u0000${r.votante}`));
  d.setAuthTag(u.vote.encPayload.subarray(-16));
  const claro = Buffer.concat([d.update(u.vote.encPayload.subarray(0, -16)), d.final()]).toString();
  assert.deepEqual(JSON.parse(claro), [createHash('sha256').update('Sim').digest('hex')]);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'votar', jid: '120363000000000001@g.us', enqueteId: 'POLL1', segredo: 'curto', opcoes: [] }), /dados_invalidos/);
  assert.equal(typeof cifrarVoto, 'function');
});

test('responder opção de empresa: o formato de resposta de cada tipo, citando a mensagem; volta ao Omni; recusa o que não se responde', async () => {
  const enviadas = [];
  const geradas = [];
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    baileys: { generateWAMessageFromContent: (jid, message, o) => (geradas.push({ jid, message, o }), { key: { id: 'RESP1', remoteJid: jid, fromMe: true }, message }) },
  });
  const s = sessao('5547900000001');
  s.sock.user = { id: '5547900000001:12@s.whatsapp.net' };
  s.sock.relayMessage = async (jid, message, o) => enviadas.push({ jid, message, o });
  const saiu = [];
  s.ev.on('messages.upsert', (u) => saiu.push(u));
  p.attach(s.sock);
  const base = { telefone: '5547900000001', acao: 'responder-opcao', jid: '5547900000099@s.whatsapp.net', mensagemId: 'wamid.HBgM=+/x', citadaTexto: 'Escolha uma opção:' };
  const r = await p.executar({ ...base, formato: 'lista', opcaoId: 'op_exame', texto: 'Agendar exame', descricao: 'Exames de rotina' });
  assert.deepEqual(r, { id: 'RESP1', jid: '5547900000099@s.whatsapp.net' });
  assert.deepEqual(geradas[0].message, { listResponseMessage: { title: 'Agendar exame', listType: 1, singleSelectReply: { selectedRowId: 'op_exame' }, description: 'Exames de rotina' } });
  assert.deepEqual(geradas[0].o.quoted, { key: { remoteJid: '5547900000099@s.whatsapp.net', fromMe: false, id: 'wamid.HBgM=+/x' }, message: { conversation: 'Escolha uma opção:' } });
  assert.equal(geradas[0].o.ephemeralExpiration, undefined);
  assert.deepEqual(enviadas[0], { jid: '5547900000099@s.whatsapp.net', message: geradas[0].message, o: { messageId: 'RESP1' } });
  assert.equal(saiu[0].messages[0].key.id, 'RESP1');
  await p.executar({ ...base, formato: 'botoes', opcaoId: 'sim', texto: 'Sim' });
  assert.deepEqual(geradas[1].message, { buttonsResponseMessage: { selectedButtonId: 'sim', selectedDisplayText: 'Sim', type: 1 } });
  await p.executar({ ...base, formato: 'modelo', opcaoId: 'horarios', texto: 'Ver horários', indice: 2, expiracao: 604800 });
  assert.deepEqual(geradas[2].message, { templateButtonReplyMessage: { selectedId: 'horarios', selectedDisplayText: 'Ver horários', selectedIndex: 2 } });
  assert.equal(geradas[2].o.ephemeralExpiration, 604800);
  await p.executar({ ...base, formato: 'fluxo', opcaoId: 'trocar', texto: 'Trocar', lista: true });
  assert.deepEqual(geradas[3].message.interactiveResponseMessage.nativeFlowResponseMessage, { name: 'single_select', paramsJson: '{"id":"trocar"}', version: 3 });
  // No grupo, a citada leva quem escreveu.
  await p.executar({ ...base, jid: '120363000000000001@g.us', autor: '5547900000099:3@s.whatsapp.net', formato: 'botoes', opcaoId: 'nao', texto: 'Não' });
  assert.equal(geradas[4].o.quoted.key.participant, '5547900000099@s.whatsapp.net');
  for (const ruim of [
    { formato: 'lista', texto: '' },
    { formato: 'desconhecido', texto: 'x' },
    { formato: 'lista', texto: 'x', mensagemId: 'com espaço' },
    { formato: 'lista', texto: 'x', expiracao: 5 },
    { formato: 'lista', texto: 'x', jid: '120363000000000001@g.us' },
    { formato: 'lista', texto: 'x', jid: 'status@broadcast' },
  ]) await assert.rejects(p.executar({ ...base, ...ruim }), /dados_invalidos/);
  assert.equal(enviadas.length, 5);
});

test('status: posta em lotes de 250 com o mesmo id (a mídia sobe uma vez), com o meu número no primeiro; "visto" no status de um contato', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  const relays = [];
  s.sock.relayMessage = async (jid, message, o) => relays.push({ jid, message, o });
  const emitidas = [];
  s.ev.on('messages.upsert', (u) => emitidas.push(u));
  p.attach(s.sock);
  const t = '5547900000001';
  const contatos = Array.from({ length: 600 }, (_, i) => `55479100${String(i).padStart(5, '0')}@s.whatsapp.net`);
  // O meu número na agenda não conta como contato nem se repete.
  const eu = `${t}@s.whatsapp.net`;
  const r = await p.executar({ telefone: t, acao: 'status', texto: 'Obra concluída!', fundo: '#30503a', fonte: 2, contatos: [...contatos, 'x@broadcast', contatos[0], eu] });
  assert.deepEqual(r, { id: 'NOVA1', contatos: 600 });
  await p.aguardarSegundoPlano();
  const [envio] = s.chamadas.filter((c) => c[0] === 'send');
  assert.deepEqual(envio.slice(0, 3), ['send', 'status@broadcast', { text: 'Obra concluída!' }]);
  // Os meus outros aparelhos (celular, WhatsApp Web) recebem a chave junto com o primeiro lote.
  assert.deepEqual(envio[3], { backgroundColor: '#30503a', font: 2, statusJidList: [eu, ...contatos.slice(0, 250)] });
  assert.deepEqual(relays.map((x) => [x.jid, x.o.messageId, x.o.statusJidList.length]), [['status@broadcast', 'NOVA1', 250], ['status@broadcast', 'NOVA1', 100]]);
  assert.deepEqual(relays.flatMap((x) => x.o.statusJidList), contatos.slice(250));
  // Agenda pequena: um lote só, nada em segundo plano.
  relays.length = 0;
  assert.deepEqual(await p.executar({ telefone: t, acao: 'status', texto: 'oi', contatos: contatos.slice(0, 23) }), { id: 'NOVA1', contatos: 23 });
  await p.aguardarSegundoPlano();
  assert.deepEqual(relays, []);
  await assert.rejects(p.executar({ telefone: t, acao: 'status', texto: 'oi', contatos: [] }), /sem_contatos/);
  await assert.rejects(p.executar({ telefone: t, acao: 'status', texto: 'oi', contatos: [eu] }), /sem_contatos/);
  // O de texto não vai à Evolution (a rota do Omni registra com a cor).
  assert.equal(s.chamadas.filter((c) => c[0] === 'send').length, 2);
  assert.deepEqual(emitidas, []);
  // O de foto vai, para a Evolution guardar e servir a mídia ao Omni (antes: "Este status abre só no celular").
  s.sock.sendMessage = async (jid, m, o) => (s.chamadas.push(['send', jid, m, o]), { key: { id: 'FOTO1', remoteJid: jid, fromMe: true }, message: { imageMessage: { caption: 'Usina', mediaKey: 'k' } } });
  const foto = { tipo: 'imagem', mimetype: 'image/jpeg', base64: Buffer.from('jpeg-falso').toString('base64') };
  assert.deepEqual(await p.executar({ telefone: t, acao: 'status', texto: 'Usina', arquivo: foto, contatos: contatos.slice(0, 3) }), { id: 'FOTO1', contatos: 3 });
  assert.deepEqual(s.chamadas.at(-1).slice(1, 3), ['status@broadcast', { image: Buffer.from('jpeg-falso'), mimetype: 'image/jpeg', caption: 'Usina' }]);
  assert.deepEqual(emitidas, [{ messages: [{ key: { id: 'FOTO1', remoteJid: 'status@broadcast', fromMe: true }, message: { imageMessage: { caption: 'Usina', mediaKey: 'k' } } }], type: 'append' }]);
  // Visto: a chave do status leva quem postou.
  await p.executar({ telefone: t, acao: 'ler', jid: 'status@broadcast', mensagens: [{ id: 'STA1', participante: '5547900000077@s.whatsapp.net' }, { id: 'STA2' }] });
  assert.deepEqual(s.chamadas.at(-1), ['ler', [{ remoteJid: 'status@broadcast', id: 'STA1', fromMe: false, participant: '5547900000077@s.whatsapp.net' }]]);
});

test('status com agenda grande (09/12/2026): responde depois do primeiro lote, os outros saem em segundo plano, dois por vez, e um lote com falha não para os outros', async (t) => {
  t.mock.method(console, 'log', () => {});
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  const pendentes = [];
  let aoMesmoTempo = 0;
  let maximo = 0;
  const enviados = [];
  s.sock.relayMessage = (jid, message, o) =>
    new Promise((resolve, reject) => {
      aoMesmoTempo += 1;
      maximo = Math.max(maximo, aoMesmoTempo);
      pendentes.push(() => {
        aoMesmoTempo -= 1;
        enviados.push(o.statusJidList[0]);
        if (o.statusJidList[0] === contatos[500]) reject(new Error('rate-overlimit'));
        else resolve();
      });
    });
  p.attach(s.sock);
  const contatos = Array.from({ length: 3164 }, (_, i) => `55488${String(i).padStart(8, '0')}@s.whatsapp.net`);
  const r = await p.executar({ telefone: '5547900000001', acao: 'status', texto: 'Usina', contatos });
  // A resposta já saiu, com 12 lotes ainda por enviar (3164 = 13 lotes de até 250).
  assert.deepEqual(r, { id: 'NOVA1', contatos: 3164 });
  assert.equal(enviados.length, 0);
  // Libera os lotes um a um, como o WhatsApp responderia.
  while (enviados.length < 12) {
    await new Promise((resolve) => setImmediate(resolve));
    pendentes.shift()?.();
  }
  await p.aguardarSegundoPlano();
  assert.equal(maximo, 2);
  assert.equal(enviados.length, 12);
  assert.deepEqual(console.log.mock.calls.at(-1).arguments, ['[omni-acoes] status NOVA1: 13/13 lotes, 1 com falha, 0 s']);
});

test('apagar status: a revogação vai aos mesmos lotes do status, com o meu número no primeiro', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  const relays = [];
  s.sock.relayMessage = async (jid, message, o) => relays.push({ jid, message, o });
  const revogacao = { protocolMessage: { type: 0 } };
  s.sock.sendMessage = async (jid, m, o) => (s.chamadas.push(['send', jid, m, o]), { key: { id: 'REV1', remoteJid: jid }, message: revogacao });
  p.attach(s.sock);
  const t = '5547900000001';
  const eu = `${t}@s.whatsapp.net`;
  const contatos = Array.from({ length: 260 }, (_, i) => `55479100${String(i).padStart(5, '0')}@s.whatsapp.net`);
  assert.deepEqual(await p.executar({ telefone: t, acao: 'apagar-status', id: '3EB0ABCDEF', contatos: [...contatos, eu] }), { ok: true });
  await p.aguardarSegundoPlano();
  const [envio] = s.chamadas.filter((c) => c[0] === 'send');
  assert.deepEqual(envio, ['send', 'status@broadcast', { delete: { remoteJid: 'status@broadcast', fromMe: true, id: '3EB0ABCDEF' } }, { statusJidList: [eu, ...contatos.slice(0, 250)] }]);
  assert.deepEqual(relays, [{ jid: 'status@broadcast', message: revogacao, o: { messageId: 'REV1', statusJidList: contatos.slice(250), additionalAttributes: { edit: '7' } } }]);
  // Sem a agenda, a revogação vai pelo menos aos meus aparelhos.
  s.chamadas.length = 0;
  await p.executar({ telefone: t, acao: 'apagar-status', id: '3EB0ABCDEF', contatos: [] });
  assert.deepEqual(s.chamadas.filter((c) => c[0] === 'send')[0][3], { statusJidList: [eu] });
  await assert.rejects(p.executar({ telefone: t, acao: 'apagar-status', id: 'x y', contatos }), /dados_invalidos/);
});

test('apagar um status que ainda está saindo: os lotes que faltam não saem, e a revogação vem depois do lote no meio', async (t) => {
  t.mock.method(console, 'log', () => {});
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  const ordem = [];
  const pendentes = [];
  s.sock.relayMessage = (jid, message, o) =>
    o.additionalAttributes?.edit === '7'
      ? (ordem.push('revogação'), Promise.resolve())
      : new Promise((resolve) => pendentes.push(() => (ordem.push('status'), resolve())));
  s.sock.sendMessage = async (jid, m, o) => (s.chamadas.push(['send', jid, m, o]), { key: { id: m.delete ? 'REV1' : 'NOVA1', remoteJid: jid }, message: { m: 1 } });
  p.attach(s.sock);
  const contatos = Array.from({ length: 1500 }, (_, i) => `55488${String(i).padStart(8, '0')}@s.whatsapp.net`);
  await p.executar({ telefone: '5547900000001', acao: 'status', texto: 'oi', contatos });
  await new Promise((resolve) => setImmediate(resolve));
  // Dois lotes no meio (de 5 em segundo plano): apagar espera os dois e não manda os outros três.
  assert.equal(pendentes.length, 2);
  const apagar = p.executar({ telefone: '5547900000001', acao: 'apagar-status', id: 'NOVA1', contatos });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(s.chamadas.filter((c) => c[0] === 'send').length, 1);
  pendentes.splice(0).forEach((f) => f());
  assert.deepEqual(await apagar, { ok: true });
  await p.aguardarSegundoPlano();
  assert.deepEqual(ordem, ['status', 'status', 'revogação', 'revogação', 'revogação', 'revogação', 'revogação']);
  assert.equal(console.log.mock.calls[0].arguments[0], '[omni-acoes] status NOVA1: 3/6 lotes, 0 com falha, 0 s, interrompido');
});

test('gif: vídeo com gifPlayback (e a expiração na conversa temporária); recusa o que não é', async () => {
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  // O Baileys devolve a mensagem inteira; a ponte a emite para a Evolution guardar e avisar o Omni.
  s.sock.sendMessage = async (jid, m, o) => (s.chamadas.push(['send', jid, m, o]), { key: { id: 'NOVA1', remoteJid: jid, fromMe: true }, message: { videoMessage: { gifPlayback: true } } });
  const emitidas = [];
  s.sock.ev.on('messages.upsert', (u) => emitidas.push(u));
  p.attach(s.sock);
  const mp4 = Buffer.from('mp4-falso').toString('base64');
  const r = await p.executar({ telefone: '5547900000001', acao: 'gif', jid: '120363000000000001@g.us', base64: mp4, legenda: 'kkk' });
  assert.deepEqual(r, { id: 'NOVA1', jid: '120363000000000001@g.us' });
  assert.deepEqual(emitidas, [{ messages: [{ key: { id: 'NOVA1', remoteJid: '120363000000000001@g.us', fromMe: true }, message: { videoMessage: { gifPlayback: true } } }], type: 'append' }]);
  const [envio] = s.chamadas.filter((c) => c[0] === 'send');
  assert.equal(envio[2].gifPlayback, true);
  assert.equal(envio[2].caption, 'kkk');
  assert.deepEqual(envio[3], {});
  await p.executar({ telefone: '5547900000001', acao: 'gif', jid: '5547900000077@s.whatsapp.net', base64: mp4, expiracao: 86400 });
  assert.deepEqual(s.chamadas.filter((c) => c[0] === 'send')[1][3], { ephemeralExpiration: 86400 });
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'gif', jid: '5547900000077@s.whatsapp.net', base64: mp4, expiracao: 60 }), /dados_invalidos/);
  await assert.rejects(p.executar({ telefone: '5547900000001', acao: 'gif', jid: 'x@broadcast', base64: mp4 }), /dados_invalidos/);
});

test('arquivo grande: POST /v1/arquivo em fluxo vira documento, sem passar pelo disco; tamanho e dados conferidos', async () => {
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const p = new PonteDeAcoes({ token: TOKEN, port: porta });
  await new Promise((ok) => p.http.once('listening', ok));
  try {
    const s = sessao('5547900000001');
    let lido = null;
    let falha = null;
    s.sock.sendMessage = async (jid, m, o) => {
      // Como a cifragem do Baileys: lê em fluxo e destrói no fim ou no erro.
      const partes = [];
      for await (const parte of m.document.stream) {
        partes.push(parte);
        if (falha) {
          m.document.stream.destroy();
          throw falha;
        }
      }
      lido = Buffer.concat(partes);
      m.document.stream.destroy();
      s.chamadas.push(['send', jid, { ...m, document: null }, o]);
      return { key: { id: 'DOC1', remoteJid: jid } };
    };
    p.attach(s.sock);
    const arquivo = Buffer.alloc(3 * 1024 * 1024 + 7, 5);
    const enviar = (dados, corpo = arquivo, token = TOKEN) =>
      fetch(`http://127.0.0.1:${porta}/v1/arquivo`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream', 'x-omni-envio': Buffer.from(JSON.stringify(dados)).toString('base64url') },
        body: corpo,
      });
    const dados = { telefone: '5547900000001', jid: '5547900000011@s.whatsapp.net', tamanho: arquivo.length, mimetype: 'video/mp4', nome: 'obra/visita.mp4', legenda: ' Vídeo da visita ', expiracao: 604800 };
    const r = await enviar(dados);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { id: 'DOC1', jid: '5547900000011@s.whatsapp.net' });
    assert.ok(lido.equals(arquivo));
    assert.deepEqual(s.chamadas.at(-1), ['send', '5547900000011@s.whatsapp.net', { document: null, mimetype: 'video/mp4', fileName: 'obra_visita.mp4', caption: 'Vídeo da visita' }, { ephemeralExpiration: 604800 }]);
    // Tamanho anunciado diferente do corpo, destino inválido, sem token, linha que não está aqui.
    assert.equal((await enviar({ ...dados, tamanho: arquivo.length + 1 })).status, 400);
    assert.equal((await enviar({ ...dados, jid: 'x@broadcast' })).status, 400);
    assert.equal((await enviar({ ...dados, expiracao: 5 })).status, 400);
    assert.equal((await enviar(dados, arquivo, 'y'.repeat(40))).status, 401);
    assert.equal((await enviar({ ...dados, telefone: '5547900000002' })).status, 409);
    assert.equal(s.chamadas.filter((c) => c[0] === 'send').length, 1);
    // O Baileys falhou no meio do arquivo: a resposta ainda chega, com o erro.
    falha = new Error('Media upload failed on all hosts');
    const erro = await enviar(dados);
    assert.equal(erro.status, 502);
    assert.deepEqual(await erro.json(), { erro: 'falhou' });
    falha = null;
    // Até 2 GB (o WhatsApp não aceita mais): acima, recusado antes de ler; quem desiste no meio não manda nada.
    assert.equal(MAX_ARQUIVO, 2 * 1024 ** 3);
    const pedido = (tamanho) => {
      const req = request(`http://127.0.0.1:${porta}/v1/arquivo`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-length': tamanho, 'x-omni-envio': Buffer.from(JSON.stringify({ ...dados, tamanho })).toString('base64url') } });
      req.on('error', () => {});
      req.write(arquivo);
      return req;
    };
    const grande = pedido(MAX_ARQUIVO + 1);
    const [resposta] = await once(grande, 'response');
    assert.equal(resposta.statusCode, 400);
    grande.destroy();
    const chegou = new Promise((ok) => {
      const original = s.sock.sendMessage;
      s.sock.sendMessage = (...a) => {
        const r = original(...a);
        r.then(() => ok('saiu'), () => ok('nada saiu'));
        return r;
      };
    });
    const cortado = pedido(MAX_ARQUIVO);
    setTimeout(() => cortado.destroy(), 100);
    assert.equal(await chegou, 'nada saiu');
    assert.equal(s.chamadas.filter((c) => c[0] === 'send').length, 1);
  } finally {
    p.http.close();
  }
});

test('ligações do celular: o outro lado, o resultado e o horário; grupo, link e em andamento ficam de fora', () => {
  const eu = ['5547900000001@s.whatsapp.net', '111111111111111@lid'];
  const outro = '5547900000011@s.whatsapp.net';
  // Recebida e não atendida (perdida); quem ligou é o outro. Início em milissegundos vira segundos.
  assert.deepEqual(ligacaoDoRegistro({ callId: 'A1B2C3', isIncoming: true, callResult: 4, startTime: 1764100000123, duration: 0, callCreatorJid: `5547900000011:3@s.whatsapp.net` }, eu), {
    callId: 'A1B2C3', jid: outro, recebida: true, video: false, resultado: 'perdida', inicio: 1764100000, duracao: 0,
  });
  // Feita e atendida, de vídeo: o outro é o participante que não sou eu (também pelo meu @lid).
  assert.deepEqual(ligacaoDoRegistro({ callId: 'D4E5F6', isIncoming: false, isVideo: true, callResult: 0, startTime: 1764100500, duration: 125, callCreatorJid: '111111111111111:7@lid', participants: [{ userJid: '111111111111111@lid' }, { userJid: '222222222222222@lid' }] }, eu), {
    callId: 'D4E5F6', jid: '222222222222222@lid', recebida: false, video: true, resultado: 'atendida', inicio: 1764100500, duracao: 125,
  });
  // Feita e cancelada antes de atender: não atendida. Recebida e recusada.
  assert.equal(ligacaoDoRegistro({ callId: 'G7H8I9', isIncoming: false, callResult: 2, startTime: 1764100600, participants: [{ userJid: outro }] }, eu).resultado, 'nao_atendida');
  assert.equal(ligacaoDoRegistro({ callId: 'J1K2L3', isIncoming: true, callResult: 1, startTime: 1764100700, callCreatorJid: outro }, eu).resultado, 'recusada');
  // Long do protobuf (toString) também vale.
  assert.equal(ligacaoDoRegistro({ callId: 'M4N5O6', isIncoming: true, callResult: 0, startTime: { toString: () => '1764100800' }, duration: { toString: () => '61' }, callCreatorJid: outro }, eu).duracao, 61);
  for (const r of [
    { callId: 'GRUPO1', isIncoming: true, callResult: 0, startTime: 1764100000, callCreatorJid: outro, groupJid: '120363000000000001@g.us' },
    { callId: 'LINK01', isIncoming: true, callResult: 0, startTime: 1764100000, callCreatorJid: outro, isCallLink: true },
    { callId: 'AGORA1', isIncoming: true, callResult: 10, startTime: 1764100000, callCreatorJid: outro },
    { callId: 'SOEU01', isIncoming: false, callResult: 0, startTime: 1764100000, participants: [{ userJid: eu[0] }] },
    { callId: 'x', isIncoming: true, callResult: 0, startTime: 1764100000, callCreatorJid: outro },
    { callId: 'SEMDATA', isIncoming: true, callResult: 0, startTime: 0, callCreatorJid: outro },
  ]) assert.equal(ligacaoDoRegistro(r, eu), null, r.callId);
});

test('ligações: as do histórico do pareamento (guardadas por telefone) e as do app state, sem repetir', async () => {
  const outro = '5547900000011@s.whatsapp.net';
  const p = new PonteDeAcoes({
    token: TOKEN,
    escutar: false,
    baileys: baileys([], {
      regular: {
        snapshot: {
          records: [
            // A mesma ligação do histórico (atualizada) e uma nova, feita pelo celular depois da conexão.
            registroDe(['call_log', 'H1'], { callLogAction: { callLogRecord: { callId: 'HIST01', isIncoming: true, callResult: 0, startTime: 1764100000, duration: 30, callCreatorJid: outro } } }),
            registroDe(['call_log', 'N1'], { callLogAction: { callLogRecord: { callId: 'NOVA01', isIncoming: false, callResult: 0, startTime: 1764200000, duration: 90, participants: [{ userJid: outro }] } } }),
            registroDe(['label_edit', '1'], { labelEditAction: { name: 'Cliente', color: 1 } }),
          ],
        },
        patches: [],
      },
    }),
  });
  const s = sessao('5547900000001');
  p.attach(s.sock);
  s.sock.ev.emit('messaging-history.set', {
    contacts: [],
    callLogRecords: [
      { callId: 'HIST01', isIncoming: true, callResult: 4, startTime: 1764100000, duration: 0, callCreatorJid: outro },
      { callId: 'HIST02', isIncoming: true, callResult: 4, startTime: 1764000000, callCreatorJid: outro },
      { callId: 'GRUPO9', isIncoming: true, callResult: 0, startTime: 1764000000, callCreatorJid: outro, groupJid: '120363000000000001@g.us' },
    ],
  });
  // Reconectou (socket novo): as do histórico continuam guardadas pelo telefone.
  s.sock.ev.emit('connection.update', { connection: 'close' });
  const s2 = sessao('5547900000001');
  p.attach(s2.sock);
  const r = await p.executar({ telefone: '5547900000001', acao: 'ligacoes' });
  assert.equal(r.doHistorico, 2);
  assert.deepEqual(r.ligacoes.map((l) => [l.callId, l.resultado, l.duracao]), [['NOVA01', 'atendida', 90], ['HIST01', 'atendida', 30], ['HIST02', 'perdida', 0]]);
});

test('tique do grupo: lida quando todos leram, entregue quando todos receberam; eu não conto', () => {
  const r = new Map([
    ['5547900000011@s.whatsapp.net', { entregue: 1, lida: 2 }],
    ['123456789012345@lid', { entregue: 1, lida: null }],
    ['5547900000001@s.whatsapp.net', { entregue: 1, lida: 1 }],
  ]);
  const eu = new Set(['5547900000001@s.whatsapp.net']);
  assert.equal(tiqueDoGrupo(r, 2, eu), 3);
  assert.equal(tiqueDoGrupo(r, 3, eu), 0);
  r.set('123456789012345@lid', { entregue: 1, lida: 3 });
  assert.equal(tiqueDoGrupo(r, 2, eu), 4);
  assert.equal(tiqueDoGrupo(r, 0, eu), 0);
});

test('tiques: o status da conversa com pessoa vai de novo depois (a Evolution perdia o que chegava antes da mensagem); o do grupo sai do total', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = new PonteDeAcoes({ token: TOKEN, escutar: false });
  const s = sessao('5547900000001');
  s.sock.groupMetadata = async () => ({ participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  p.attach(s.sock);
  const vistos = [];
  s.ev.on('messages.update', (l) => vistos.push(...l.map((u) => `${u.key.remoteJid}:${u.key.id}:${u.update.status}`)));
  const pessoa = '5547900000011@s.whatsapp.net';
  s.ev.emit('messages.update', [{ key: { remoteJid: pessoa, id: 'MSG1', fromMe: true }, update: { status: 3 } }]);
  s.ev.emit('messages.update', [{ key: { remoteJid: pessoa, id: 'MSG2', fromMe: false }, update: { status: 4 } }]); // não é minha
  s.ev.emit('messages.update', [{ key: { remoteJid: pessoa, id: 'MSG3', fromMe: true }, update: { status: 2 } }]); // só o servidor
  assert.equal(vistos.length, 3);
  t.mock.timers.tick(5000);
  assert.deepEqual(vistos.slice(3), [`${pessoa}:MSG1:3`]);
  t.mock.timers.tick(25_000);
  assert.deepEqual(vistos.slice(3), [`${pessoa}:MSG1:3`, `${pessoa}:MSG1:3`]);

  const grupo = '120363000000000001@g.us';
  const recibo = (quem, campo) => ({ key: { remoteJid: grupo, id: 'GRP1', fromMe: true }, receipt: { userJid: quem, [campo]: 1764500000 } });
  const antes = vistos.length;
  s.ev.emit('message-receipt.update', [recibo('5547900000011@s.whatsapp.net', 'receiptTimestamp')]);
  await new Promise((r) => setImmediate(r));
  assert.equal(vistos.length, antes); // falta um
  s.ev.emit('message-receipt.update', [recibo('123456789012345@lid', 'receiptTimestamp')]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vistos.slice(antes), [`${grupo}:GRP1:3`]);
  s.ev.emit('message-receipt.update', [recibo('5547900000011@s.whatsapp.net', 'readTimestamp'), recibo('123456789012345@lid', 'readTimestamp')]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vistos.slice(antes), [`${grupo}:GRP1:3`, `${grupo}:GRP1:4`]);
  t.mock.timers.tick(30_000);
  assert.equal(vistos.filter((v) => v === `${grupo}:GRP1:4`).length, 3);
});
