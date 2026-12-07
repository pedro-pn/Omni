// Na imagem: o readStatus só deixa o status@broadcast chegar; a Evolution não lê status sozinha e não pede
// a foto de status@broadcast — no arquivo que a Evolution roda de fato.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// `npm run start:prod` = `node dist/main`, que o Node resolve para o dist/main.js (CommonJS). Até a imagem
// chamadas.27 as correções iam só no main.mjs, que ninguém carrega. Se a Evolution trocar a entrada, isto falha.
const pacote = JSON.parse(readFileSync('/evolution/package.json', 'utf8'));
assert.equal(pacote.scripts['start:prod'], 'node dist/main');
const roda = createRequire('/evolution/package.json').resolve('/evolution/dist/main');
assert.equal(roda, '/evolution/dist/main.js');

for (const arquivo of [roda, '/evolution/dist/main.mjs']) {
  const main = readFileSync(arquivo, 'utf8');
  // O filtro do Baileys continua dependendo do readStatus (é o que o Omni liga).
  assert.equal((main.match(/!this\.localSettings\.readStatus&&(?:[\w$]+|\(0,[\w$]+\.[\w$]+\))\([\w$]+\)/g) ?? []).length, 1, arquivo);
  // Nenhuma leitura automática ligada ao readStatus.
  assert.equal((main.match(/localSettings\.readStatus&&[^,;]*readMessages/g) ?? []).length, 0, arquivo);
  // A leitura do readMessages (desligado no Omni) continua como estava.
  assert.equal((main.match(/this\.localSettings\.readMessages&&[\w$]+\.key\.id!=="status@broadcast"&&await this\.client\.readMessages/g) ?? []).length, 1, arquivo);
  // Status não pede a foto de perfil de status@broadcast (a espera de 60 s segurava a fila do número).
  assert.equal((main.match(/profilePicUrl:n\.key\.remoteJid==="status@broadcast"\?null:\(await this\.profilePicture\(n\.key\.remoteJid\)\)\.profilePictureUrl/g) ?? []).length, 1, arquivo);
  assert.equal((main.match(/profilePicUrl:\(await this\.profilePicture\(n\.key\.remoteJid\)\)/g) ?? []).length, 0, arquivo);
}
console.log('STATUS_TEST_OK');
