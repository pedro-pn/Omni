import { readFileSync, writeFileSync } from 'node:fs';

// Teto no cache das chaves do Signal (23/12/2026). O makeCacheableSignalKeyStore do Baileys guarda por
// 5 min, sem limite, cada sessão lida. Postar um status lê a sessão de todos os aparelhos da agenda: num
// número com 3 mil contatos, 8 mil sessões (121 MB em JSON no Redis, mais que isso abertas), e o Node
// estourava o heap ("heap out of memory", exit 134) — 26 quedas da Evolution de 18 a 23/12/2026, com
// todos os números juntos. Aqui o cache fica com as MAX_CHAVES usadas por último: o que sai é lido de
// novo do Redis, onde toda escrita já é gravada na hora (o cache nunca é o único lugar da chave).
//
// 1500 cobre com folga um lote de status (250 contatos, ~650 aparelhos), que lê cada sessão duas vezes:
// uma para conferir e outra para cifrar.
const MAX_CHAVES = 1500;

const arquivo = process.argv[2] || '/evolution/node_modules/baileys/lib/Utils/auth-utils.js';
let t = readFileSync(arquivo, 'utf8');

function trocar(antes, depois, onde) {
  if (t.split(antes).length !== 2) throw new Error(`Trecho diferente do esperado (${onde}); revise antes de aplicar`);
  t = t.replace(antes, () => depois);
}

trocar("import { Mutex } from 'async-mutex';\n", "import { Mutex } from 'async-mutex';\nimport { LRUCache } from 'lru-cache';\n", 'import');
trocar(
  `        new NodeCache({
            stdTTL: DEFAULT_CACHE_TTLS.SIGNAL_STORE, // 5 minutes
            useClones: false,
            deleteOnExpire: true
        });
    // Mutex for protecting cache operations`,
  `        // Teto do Omni (patch-cache-das-chaves): as usadas por último, não todas.
        new LRUCache({ max: ${MAX_CHAVES}, ttl: DEFAULT_CACHE_TTLS.SIGNAL_STORE * 1000 });
    // Mutex for protecting cache operations`,
  'cache',
);
trocar('            await cache.flushAll();\n', '            await (cache.flushAll ? cache.flushAll() : cache.clear());\n', 'clear');
writeFileSync(arquivo, t);
console.log('BAILEYS_SIGNAL_CACHE_LIMIT');
