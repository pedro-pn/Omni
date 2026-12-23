// Na imagem: o grupo renomeado sai no webhook como GROUP_UPDATE, só com o id e o nome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const roda = createRequire('/evolution/package.json').resolve('/evolution/dist/main');
assert.equal(roda, '/evolution/dist/main.js');

for (const arquivo of [roda, '/evolution/dist/main.mjs']) {
  const main = readFileSync(arquivo, 'utf8');
  // A Evolution aceita GROUP_UPDATE no webhook/set e acha o evento trocando ponto por _ em maiúsculas.
  assert.ok(main.includes('"GROUP_UPDATE"'), arquivo);
  assert.equal('group.update'.replace(/[.-]/gm, '_').toUpperCase(), 'GROUP_UPDATE');
  assert.ok(!main.includes('sendDataWebhook("groups.update"'), arquivo);

  // O trecho de verdade, rodado com um webhook de mentira.
  const inicio = main.indexOf('"groups.update":e=>{let omniNomes=');
  assert.ok(inicio > 0, arquivo);
  const corpo = main.slice(main.indexOf('{', inicio) + 1, main.indexOf(',e.forEach(', inicio));
  const saidas = [];
  const evento = new Function('e', corpo).bind({ sendDataWebhook: (nome, dados) => saidas.push([nome, dados]) });
  evento([{ id: '1@g.us', subject: 'Nome novo', participants: [{ id: '2@lid' }] }, { id: '3@g.us', announce: true }]);
  evento([{ id: '3@g.us', desc: 'sem nome' }]);
  assert.deepEqual(saidas, [['group.update', [{ id: '1@g.us', subject: 'Nome novo' }]]], arquivo);
}
console.log('GROUP_RENAME_TEST_OK');
