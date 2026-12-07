// Na imagem: o readStatus só deixa o status@broadcast chegar; a Evolution não lê status sozinha.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync('/evolution/dist/main.mjs', 'utf8');
// O filtro do Baileys continua dependendo do readStatus (é o que o Omni liga).
assert.equal((main.match(/!this\.localSettings\.readStatus&&[\w$]+\([\w$]+\)/g) ?? []).length, 1);
// Nenhuma leitura automática ligada ao readStatus.
assert.equal((main.match(/localSettings\.readStatus&&[^,;]*readMessages/g) ?? []).length, 0);
// A leitura do readMessages (desligado no Omni) continua como estava.
assert.equal((main.match(/this\.localSettings\.readMessages&&[\w$]+\.key\.id!=="status@broadcast"&&await this\.client\.readMessages/g) ?? []).length, 1);
// Status não pede a foto de perfil de status@broadcast (a espera de 60 s segurava a fila do número).
assert.equal((main.match(/profilePicUrl:n\.key\.remoteJid==="status@broadcast"\?null:\(await this\.profilePicture\(n\.key\.remoteJid\)\)\.profilePictureUrl/g) ?? []).length, 1);
assert.equal((main.match(/profilePicUrl:\(await this\.profilePicture\(n\.key\.remoteJid\)\)/g) ?? []).length, 0);
console.log('STATUS_TEST_OK');
