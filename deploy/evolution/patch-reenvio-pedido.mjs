import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Mídia antiga, de verdade (08/12/2026). O patch-reenvio-midia deu prazo à espera pelo celular, mas
// o pedido de reenvio nunca saía, e quando saía ia com a chave errada:
//
// 1. `downloadMediaMessage` só pede o reenvio quando o erro do download tem `error.status` 404 ou
//    410. O erro do download (Boom de `getHttpStream`) traz o código em `output.statusCode`, nunca em
//    `status`: o pedido não saía nunca, e a Evolution respondia 400 ("não está mais disponível") para
//    toda mídia que já tinha saído do servidor do WhatsApp. O servidor responde 403 ao endereço
//    vencido (o mais comum) e 404/410 ao arquivo apagado; os três pedem o reenvio, como no whatsmeow.
// 2. A Evolution guarda a mensagem no banco com a `mediaKey` em base64 (texto) e só a converte quando
//    vem como objeto. O download aceita o texto, mas a chave do pedido de reenvio (`getMediaRetryKey`)
//    fazia `new Uint8Array("<base64>")`, um vetor vazio: o celular não decifrava o pedido e respondia
//    o erro 3 ("Failed to re-upload media (3)"). Texto vira os bytes da chave.
//
// Com os dois, a foto, o documento ou a figurinha antiga volta quando o celular do dono ainda tem o
// arquivo (conferido no staging: favoritas do celular e mídia de conversas de 40 dias).
const raiz = process.argv[2] || '/evolution/node_modules/baileys/lib';

function aplicar(nome, hash, trocas) {
  const arquivo = `${raiz}/${nome}`;
  let source = readFileSync(arquivo, 'utf8');
  if (createHash('sha256').update(source).digest('hex') !== hash) {
    throw new Error(`Unexpected Baileys source (${nome}); review before applying the media retry request fix`);
  }
  for (const [antes, depois] of trocas) {
    if (source.split(antes).length !== 2) throw new Error(`Ambiguous or missing snippet in ${nome}`);
    source = source.replace(antes, depois);
  }
  writeFileSync(arquivo, source);
}

aplicar('Utils/messages.js', 'cab3c1d0f2bd87d8b7c735eaf4e149254c9bffe26dba5ed94ff50f653fb09762', [
  ['const REUPLOAD_REQUIRED_STATUS = [410, 404];', 'const REUPLOAD_REQUIRED_STATUS = [410, 404, 403];'],
  [
    "            typeof error?.status === 'number' && // treat errors with status as HTTP failures requiring reupload\n" +
      '            REUPLOAD_REQUIRED_STATUS.includes(error.status)) {',
    '            // Omni: o Boom do download traz o código em output.statusCode (patch-reenvio-pedido)\n' +
      '            REUPLOAD_REQUIRED_STATUS.includes(error?.status ?? error?.output?.statusCode)) {',
  ],
]);

aplicar('Utils/messages-media.js', '087222aab9167a7984d8255263094f5e7f82724c5a1e98913e26009ec70b664a', [
  [
    "    return hkdf(mediaKey, 32, { info: 'WhatsApp Media Retry Notification' });",
    "    // Omni: a Evolution guarda a mediaKey em base64 (patch-reenvio-pedido)\n" +
      "    return hkdf(typeof mediaKey === 'string' ? Buffer.from(mediaKey, 'base64') : mediaKey, 32, { info: 'WhatsApp Media Retry Notification' });",
  ],
]);

console.log('BAILEYS_MEDIA_RETRY_REQUEST_FIXED');
