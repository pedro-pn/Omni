// Confere, na imagem, que o pedido de reenvio da mídia ao celular tem prazo (patch-reenvio-midia.mjs):
// roda só o `updateMediaMessage` instalado, com o WhatsApp simulado. Sem socket, rede ou sessão.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const arquivo = process.argv[2] || '/evolution/node_modules/baileys/lib/Socket/messages-send.js';
const { bindWaitForEvent } = await import('/evolution/node_modules/baileys/lib/Utils/generics.js');
const { Boom } = await import('/evolution/node_modules/@hapi/boom/lib/index.js');

const source = readFileSync(arquivo, 'utf8');
const start = source.indexOf('updateMediaMessage: async (message) => {');
const end = source.indexOf('\n        },\n        sendMessage: async (jid, content', start);
assert(start >= 0 && end > start, 'updateMediaMessage instalado');
const corpo = source.slice(start + 'updateMediaMessage: '.length, end) + '\n        }';
assert.match(corpo, /\}, 30000\)\n {12}\]\);/, 'a espera pelo celular tem prazo de 30 s');

function montar({ esperar, decifrado }) {
  const emitidos = [];
  const ctx = {
    assertMediaContent: (m) => m.imageMessage,
    encryptMediaRetryRequest: async () => ({ tag: 'receipt' }),
    authState: { creds: { me: { id: '5547900000001@s.whatsapp.net' } } },
    sendNode: async () => {},
    waitForMsgMediaUpdate: esperar,
    decryptMediaRetryData: async () => decifrado,
    proto: { MediaRetryNotification: { ResultType: { 0: 'GENERAL_ERROR', 1: 'SUCCESS', 2: 'NOT_FOUND', SUCCESS: 1 } } },
    Boom,
    getStatusCodeForMediaRetry: (r) => ({ 2: 404 })[r],
    getUrlFromDirectPath: (p) => `https://mmg.whatsapp.net${p}`,
    logger: { debug() {} },
    ev: { emit: (evento, dados) => emitidos.push([evento, dados]) },
  };
  return { atualizar: vm.runInNewContext(`(${corpo})`, ctx, { timeout: 1000 }), emitidos };
}
const mensagem = () => ({ key: { id: 'ABC123', remoteJid: '5547900000011@s.whatsapp.net' }, message: { imageMessage: { mediaKey: new Uint8Array(32), directPath: '/v/antigo' } } });

// 1. O celular não responde: com o prazo, o Baileys desiste (408) e solta os ouvintes do evento.
const ev = new EventEmitter();
const esperaReal = bindWaitForEvent(ev, 'messages.media-update');
const prazos = [];
const semResposta = montar({ esperar: (check, ms) => (prazos.push(ms), esperaReal(check, 50)) });
await assert.rejects(semResposta.atualizar(mensagem()), (e) => e?.output?.statusCode === 408);
assert.deepEqual(prazos, [30000]);
assert.equal(ev.listenerCount('messages.media-update'), 0);
assert.equal(ev.listenerCount('connection.update'), 0);

// 2. O celular reenviou: o endereço novo vai para a mensagem, como antes.
const ok = montar({ esperar: async (check) => { await check([{ key: { id: 'ABC123' }, media: {} }]); }, decifrado: { result: 1, directPath: '/v/novo' } });
const m = mensagem();
await ok.atualizar(m);
assert.equal(m.message.imageMessage.url, 'https://mmg.whatsapp.net/v/novo');
assert.equal(ok.emitidos[0][0], 'messages.update');

// 3. O celular não tem mais o arquivo: o erro do celular segue para a Evolution, como antes.
const sumiu = montar({ esperar: async (check) => { await check([{ key: { id: 'ABC123' }, media: {} }]); }, decifrado: { result: 2 } });
await assert.rejects(sumiu.atualizar(mensagem()), (e) => e?.output?.statusCode === 404);
console.log('REENVIO_MIDIA_TEST_OK');
