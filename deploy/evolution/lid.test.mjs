import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

// Executa só o fetchContacts corrigido, com sessão e banco falsos: sem rede. No dist/main.js, que a
// Evolution roda (`node dist/main`), e no dist/main.mjs; sem argumento, os dois (com o da entrada conferido).
const padrao = () => {
  assert.equal(createRequire('/evolution/package.json').resolve('/evolution/dist/main'), '/evolution/dist/main.js');
  return ['/evolution/dist/main.js', '/evolution/dist/main.mjs'];
};
const arquivos = process.argv.length > 2 ? process.argv.slice(2) : padrao();

for (const arquivo of arquivos) {
  const source = readFileSync(arquivo, 'utf8');
  const start = source.indexOf('async fetchContacts({instanceName:s},e){let r=');
  assert(start >= 0, `patch não aplicado em ${arquivo}`);
  let i = source.indexOf('{', source.indexOf(')', start)), depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) break;
  }
  const methodSource = source.slice(start, i + 1);

  const pedidos = [];
  const chaves = { 5547900000001: '111111111111111', '222222222222222_reverse': '5547900000002', '333333333333333_reverse': 'lixo' };
  const instancia = {
    fetchContacts: async () => [
      { remoteJid: '5547900000001@s.whatsapp.net', pushName: 'Pelo número' },
      { remoteJid: '222222222222222@lid', pushName: 'Pelo LID' },
      { remoteJid: '5547900000009@s.whatsapp.net', pushName: 'Sem mapeamento' },
      { remoteJid: '333333333333333@lid', pushName: 'Mapeamento inválido' },
      { remoteJid: '120363000000000000@g.us', pushName: 'Grupo' },
    ],
    client: {
      signalRepository: {
        lidMapping: {
          keys: { get: async (tipo, ids) => (pedidos.push([tipo, ids]), Object.fromEntries(ids.filter((k) => k in chaves).map((k) => [k, chaves[k]]))) },
          getLIDForPN: async () => assert.fail('não pode consultar a rede'),
        },
      },
    },
  };
  const ctrl = vm.runInNewContext(`({ ${methodSource} })`, { console, Promise }, { timeout: 1000 });
  const r = await ctrl.fetchContacts.call({ waMonitor: { waInstances: { x: instancia } } }, { instanceName: 'x' }, {});
  assert.equal(r[0].lidJid, '111111111111111@lid', arquivo);
  assert.equal(r[1].pnJid, '5547900000002@s.whatsapp.net', arquivo);
  assert.equal(r[2].lidJid, undefined, arquivo);
  assert.equal(r[3].pnJid, undefined, arquivo);
  assert.equal(r[4].lidJid, undefined, arquivo);
  assert.deepEqual(pedidos.map((p) => p[0]), ['lid-mapping', 'lid-mapping'], arquivo);
  // Sem sessão (desconectado): devolve a lista como veio.
  const sem = await ctrl.fetchContacts.call({ waMonitor: { waInstances: { x: { fetchContacts: async () => [{ remoteJid: '1@lid' }] } } } }, { instanceName: 'x' }, {});
  assert.deepEqual(sem, [{ remoteJid: '1@lid' }], arquivo);
}
console.log('EVOLUTION_LID_MAPPING_TEST_OK');
