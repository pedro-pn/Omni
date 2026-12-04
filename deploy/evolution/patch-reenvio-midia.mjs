import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Mídia antiga (04/12/2026): quando o arquivo já saiu do servidor do WhatsApp, o Baileys pede ao
// celular do dono que o envie de novo e esperava a resposta SEM PRAZO (`waitForMsgMediaUpdate` sem
// `timeoutMs` → `promiseTimeout` sem limite). Celular que não responde (iPhone em segundo plano,
// sem internet) prendia o pedido na Evolution, que nunca respondia; o Omni desistia aos 60 s e a
// rota da mídia virava 502 (erro do sistema). Com o prazo, o Baileys desiste (Boom 408), a
// Evolution tenta o endereço antigo depois de 5 s e responde 400 — o Omni mostra "não está mais
// disponível" — e os ouvintes do evento saem (o `finally` de `bindWaitForEvent`).
const filename = process.argv[2] || '/evolution/node_modules/baileys/lib/Socket/messages-send.js';
const expected = 'd292175b0a148a44bfc3a42bf8e26e5b96fa3dce83415df96cc65147d8f56b8b';
const PRAZO_DO_REENVIO_MS = 30_000;

const source = readFileSync(filename, 'utf8');
if (createHash('sha256').update(source).digest('hex') !== expected) {
  throw new Error('Unexpected Baileys source; review before applying media retry timeout');
}
const start = source.indexOf('updateMediaMessage: async (message) => {');
const end = source.indexOf('sendMessage: async (jid, content', start);
if (start < 0 || end < 0) throw new Error('updateMediaMessage not found');
const trecho = source.slice(start, end);
const antigo = '                })\n            ]);';
if (trecho.split(antigo).length !== 2) throw new Error('Ambiguous media retry wait');
const novo = `                }, ${PRAZO_DO_REENVIO_MS})\n            ]);`;
writeFileSync(filename, source.slice(0, start) + trecho.replace(antigo, novo) + source.slice(end));
console.log('BAILEYS_MEDIA_RETRY_TIMEOUT_SET');
