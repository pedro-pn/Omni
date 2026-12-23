// Confere, na imagem, o teto do cache das chaves (patch-cache-das-chaves.mjs): a função instalada do
// Baileys, com um banco de mentira, sem rede nem sessão.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const instalado = '/evolution/node_modules/baileys/lib/Utils/auth-utils.js';
const MAX_CHAVES = Number(/new LRUCache\(\{ max: (\d+),/.exec(readFileSync(instalado, 'utf8'))?.[1]);
assert.ok(MAX_CHAVES > 0, 'teto do cache instalado');
const { makeCacheableSignalKeyStore } = await import(instalado);
const banco = new Map();
let lidas = 0;
const guardado = {
  get: async (tipo, ids) => Object.fromEntries(ids.map((i) => ((lidas += 1), [i, banco.get(`${tipo}.${i}`)]))),
  set: async (d) => { for (const t in d) for (const i in d[t]) banco.set(`${t}.${i}`, d[t][i]); },
  clear: async () => banco.clear(),
};
const chaves = makeCacheableSignalKeyStore(guardado, undefined);
const total = MAX_CHAVES + 500;
for (let i = 0; i < total; i += 1) await chaves.set({ session: { [`p${i}`]: { n: i } } });

// A recente vem do cache; a que passou do teto é lida de novo do banco, com o valor certo.
assert.deepEqual(await chaves.get('session', [`p${total - 1}`]), { [`p${total - 1}`]: { n: total - 1 } });
assert.equal(lidas, 0);
assert.deepEqual(await chaves.get('session', ['p0']), { p0: { n: 0 } });
assert.equal(lidas, 1);
// Um lote de status (~650 aparelhos) lê cada sessão duas vezes: a segunda sai do cache.
const lote = Array.from({ length: 650 }, (_, i) => `p${i}`);
await chaves.get('session', lote);
lidas = 0;
await chaves.get('session', lote);
assert.equal(lidas, 0);
// Apagada (null) continua apagada, no cache e fora dele.
await chaves.set({ session: { p1: null } });
assert.equal((await chaves.get('session', ['p1'])).p1 ?? null, null);
await chaves.clear();
assert.deepEqual(await chaves.get('session', ['p2']), {});
console.log('BAILEYS_SIGNAL_CACHE_LIMIT_TEST_OK');
