// Confere, na imagem, a correção do pedido de reenvio da mídia antiga (patch-reenvio-pedido.mjs):
// as funções instaladas do Baileys, sem rede, sessão nem socket.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import vm from 'node:vm';

const raiz = process.argv[2] || '/evolution/node_modules/baileys/lib';
const { Boom } = await import('/evolution/node_modules/@hapi/boom/lib/index.js');
const { encryptMediaRetryRequest, decryptMediaRetryData } = await import(`${raiz}/Utils/messages-media.js`);

// 1. A chave em base64 (como a Evolution guarda a mensagem) gera o mesmo pedido que a chave em bytes:
//    o celular, que tem os bytes, decifra. Antes, o texto virava uma chave vazia (erro 3 do celular).
const chave = randomBytes(32);
const key = { id: '3EB0ABCDEF123456', remoteJid: '5547900000011@s.whatsapp.net', fromMe: false };
const partes = (no) => {
  const enc = no.content.find((c) => c.tag === 'encrypt').content;
  return { ciphertext: enc.find((c) => c.tag === 'enc_p').content, iv: enc.find((c) => c.tag === 'enc_iv').content };
};
for (const mediaKey of [chave, chave.toString('base64')]) {
  const no = await encryptMediaRetryRequest(key, mediaKey, '5547900000001@s.whatsapp.net');
  const claro = await decryptMediaRetryData(partes(no), chave, key.id);
  assert.equal(claro.stanzaId, key.id, `pedido com a chave em ${typeof mediaKey === 'string' ? 'base64' : 'bytes'}`);
}
// E a resposta do celular se decifra com a chave em base64 (a mesma mensagem da Evolution).
const resposta = await encryptMediaRetryRequest(key, chave, '5547900000001@s.whatsapp.net');
assert.equal((await decryptMediaRetryData(partes(resposta), chave.toString('base64'), key.id)).stanzaId, key.id);

// 2. O download que falha com 403, 404 ou 410 pede o reenvio ao celular e baixa de novo; outro erro não.
const fonte = readFileSync(`${raiz}/Utils/messages.js`, 'utf8');
const lista = JSON.parse(fonte.match(/const REUPLOAD_REQUIRED_STATUS = (\[[^\]]*\]);/)[1]);
const inicio = fonte.indexOf('export const downloadMediaMessage = async');
const fim = fonte.indexOf('/** Checks whether the given message is a media message');
assert(inicio >= 0 && fim > inicio, 'downloadMediaMessage instalado');
const corpo = fonte.slice(inicio + 'export const downloadMediaMessage = '.length, fim).trim().replace(/;$/, '');

function montar(falha) {
  let chamadas = 0;
  const ctx = {
    Boom,
    Buffer,
    REUPLOAD_REQUIRED_STATUS: lista,
    extractMessageContent: (m) => m,
    getContentType: (m) => Object.keys(m)[0],
    downloadContentFromMessage: async () => {
      chamadas += 1;
      if (chamadas === 1 && falha) throw falha;
      return Readable.from([Buffer.from('ok')]);
    },
  };
  return vm.runInNewContext(`(${corpo})`, ctx, { timeout: 1000 });
}
const mensagem = () => ({ key: { id: 'ABC123' }, message: { stickerMessage: { url: 'https://mmg.whatsapp.net/v/x', directPath: '/v/x', mediaKey: 'AAAA' } } });

for (const codigo of [403, 404, 410]) {
  const pedidos = [];
  const baixar = montar(new Boom('Failed to fetch stream from https://mmg.whatsapp.net/v/x', { statusCode: codigo }));
  const r = await baixar(mensagem(), 'buffer', {}, { logger: { info() {} }, reuploadRequest: async (m) => (pedidos.push(m.key.id), m) });
  assert.equal(r.toString(), 'ok', `baixou depois do reenvio (${codigo})`);
  assert.deepEqual(pedidos, ['ABC123'], `pediu o reenvio (${codigo})`);
}
for (const falha of [new Boom('Internal', { statusCode: 500 }), new Error('rede')]) {
  const baixar = montar(falha);
  await assert.rejects(
    baixar(mensagem(), 'buffer', {}, { logger: { info() {} }, reuploadRequest: async () => assert.fail('não devia pedir o reenvio') }),
    (e) => e === falha,
  );
}
console.log('REENVIO_PEDIDO_TEST_OK');
