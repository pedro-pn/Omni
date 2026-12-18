// Na imagem: a figurinha com som (patch-figurinha-com-som.mjs) passa pelo protobuf do Baileys de ida e volta,
// o invólucro abre, a citação/expiração vão para dentro da figurinha, o envio leva mediatype="sticker" e a
// Evolution guarda e manda ao webhook como stickerMessage (com o som dentro) — no arquivo que ela roda.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const raiz = process.argv[2] || '/evolution';
const { proto } = await import(`${raiz}/node_modules/baileys/WAProto/index.js`);
const U = await import(`${raiz}/node_modules/baileys/lib/Utils/index.js`);

const som = { url: 'https://mmg.whatsapp.net/som', directPath: '/v/som', mediaKey: Buffer.alloc(32, 7), mimetype: 'audio/ogg; codecs=opus', seconds: 4, fileLength: 9000 };
const figurinha = { url: 'https://mmg.whatsapp.net/fig', directPath: '/v/fig', mediaKey: Buffer.alloc(32, 3), mimetype: 'image/webp', isAnimated: true, fileSha256: Buffer.alloc(32, 1), audioMessage: som };
const bruto = { audioStickerMessage: { message: { stickerMessage: figurinha } }, messageContextInfo: { messageSecret: Buffer.alloc(32, 9) } };

// 1. Ida e volta no protobuf (encode/decode), como chega do WhatsApp; o campo 134 e o 26 vão no fio.
const bytes = proto.Message.encode(proto.Message.fromObject(bruto)).finish();
assert.ok(Buffer.from(bytes).includes(Buffer.from([0xb2, 0x08])), 'tag 1074 (campo 134, invólucro) no fio');
const volta = proto.Message.decode(bytes);
const dentro = volta.audioStickerMessage?.message?.stickerMessage;
assert.ok(dentro, 'invólucro decodificado');
assert.equal(dentro.isAnimated, true);
assert.equal(dentro.audioMessage?.directPath, '/v/som');
assert.equal(dentro.audioMessage?.mimetype, 'audio/ogg; codecs=opus');
assert.equal(dentro.audioMessage?.seconds, 4);
assert.ok(Buffer.from(dentro.audioMessage.mediaKey).equals(som.mediaKey));
// O que a Evolution guarda e manda ao webhook passa pelo toJSON: o som não pode sumir.
const json = JSON.parse(JSON.stringify(volta));
assert.equal(json.audioStickerMessage.message.stickerMessage.audioMessage.directPath, '/v/som');
assert.equal(proto.Message.toObject(volta).audioStickerMessage.message.stickerMessage.audioMessage.seconds, 4);

// 2. O invólucro abre (normalizeMessageContent), como o Baileys 7.2.4.
assert.equal(U.normalizeMessageContent(volta).stickerMessage?.audioMessage?.directPath, '/v/som');

// 3. Na conversa temporária, a expiração vai para dentro da figurinha (e passa pelo fio).
const msg = U.generateWAMessageFromContent('5547900000099@s.whatsapp.net', { audioStickerMessage: { message: { stickerMessage: { ...figurinha } } } }, { userJid: '5547900000001:3@s.whatsapp.net', ephemeralExpiration: 604800 });
const enviada = proto.Message.decode(proto.Message.encode(msg.message).finish());
assert.equal(enviada.audioStickerMessage.message.stickerMessage.contextInfo?.expiration, 604800);
assert.equal(enviada.audioStickerMessage.message.stickerMessage.audioMessage?.seconds, 4);

// 4. O envio leva mediatype="sticker".
const send = readFileSync(`${raiz}/node_modules/baileys/lib/Socket/messages-send.js`, 'utf8');
assert.match(send, /else if \(message\.stickerMessage \|\| message\.audioStickerMessage\) \{\n {12}return 'sticker';/);

// 5. Evolution: no arquivo que ela roda (`node dist/main`), a mensagem vira stickerMessage com o som dentro.
const pacote = JSON.parse(readFileSync(`${raiz}/package.json`, 'utf8'));
assert.equal(pacote.scripts['start:prod'], 'node dist/main');
assert.equal(createRequire(`${raiz}/package.json`).resolve(`${raiz}/dist/main`), `${raiz}/dist/main.js`);
for (const arquivo of [`${raiz}/dist/main.js`, `${raiz}/dist/main.mjs`]) {
  const main = readFileSync(arquivo, 'utf8');
  assert.equal(main.split('omniSomDaFigurinha===!0').length, 2, arquivo);
  assert.equal(main.split(',"audioStickerMessage"])').length, 2, arquivo);
  assert.equal(main.split('.messageType="stickerMessage"').length, 2, arquivo);
}
const main = readFileSync(`${raiz}/dist/main.js`, 'utf8');
// prepareMessage do main.js, rodado com as peças de que ele precisa.
const ini = main.indexOf('prepareMessage(e){');
const fim = main.indexOf('async syncChatwootLostMessages(', ini);
assert.ok(ini > 0 && fim > ini);
const metodo = main.slice(ini + 'prepareMessage'.length, fim);
const ctx = { R: { getContentType: U.getContentType, getDevice: () => 'android' }, Mt: { default: { isLong: () => false } }, ie: ['ERROR', 'PENDING', 'SERVER_ACK', 'DELIVERY_ACK', 'READ', 'PLAYED'] };
const prepareMessage = vm.runInNewContext(`(function${metodo})`, ctx);
const evo = { instanceId: 'i', deserializeMessageBuffers: (x) => x, prepareMessage };
const recebida = { key: { id: '3EB0SOM', remoteJid: '5547900000099@s.whatsapp.net', fromMe: false }, messageTimestamp: 1766000000, message: proto.Message.decode(bytes) };
const c = evo.prepareMessage(recebida);
assert.equal(c.messageType, 'stickerMessage');
assert.equal(c.message.audioStickerMessage, undefined);
assert.equal(c.message.stickerMessage.audioMessage.directPath, '/v/som');
assert.equal(JSON.parse(JSON.stringify(c.message)).stickerMessage.audioMessage.seconds, 4);
// Figurinha comum: nada muda.
const comum = evo.prepareMessage({ ...recebida, message: proto.Message.fromObject({ stickerMessage: { directPath: '/v/fig' } }) });
assert.equal(comum.messageType, 'stickerMessage');
assert.ok(!comum.message.stickerMessage.audioMessage);
assert.equal(JSON.parse(JSON.stringify(comum.message)).stickerMessage.audioMessage, undefined);

// getBase64FromMediaMessage: com omniSomDaFigurinha, a mensagem que vai ao download é só o som.
const gb = main.indexOf('async getBase64FromMediaMessage(e,t=!1){');
const trecho = main.slice(gb, main.indexOf('if("messageContextInfo"in', gb));
const abre = trecho.slice(trecho.indexOf('for(let '));
const rodar = (pedido, mensagem) => vm.runInNewContext(`(function(e,n){${abre}return n.message})`, { Xr: ['ephemeralMessage', 'documentWithCaptionMessage', 'viewOnceMessage', 'viewOnceMessageV2'] })(pedido, { message: mensagem });
const guardada = JSON.parse(JSON.stringify({ audioStickerMessage: { message: { stickerMessage: { ...figurinha } } } }));
assert.deepEqual(Object.keys(rodar({}, structuredClone(guardada))), ['stickerMessage']);
assert.equal(rodar({ omniSomDaFigurinha: true }, structuredClone(guardada)).audioMessage.directPath, '/v/som');
assert.equal(rodar({ omniSomDaFigurinha: true }, { stickerMessage: { ...figurinha } }).audioMessage.directPath, '/v/som');
assert.throws(() => rodar({ omniSomDaFigurinha: true }, { stickerMessage: { directPath: '/v/fig' } }), /no sound/);
console.log('FIGURINHA_COM_SOM_TEST_OK');
