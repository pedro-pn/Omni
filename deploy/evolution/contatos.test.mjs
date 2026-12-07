import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

// Executa só o "contacts.upsert" corrigido, com banco falso: sem rede nem sessão. No dist/main.js, que a
// Evolution roda (`node dist/main`), e no dist/main.mjs; sem argumento, os dois (com o da entrada conferido).
const padrao = () => {
  assert.equal(createRequire('/evolution/package.json').resolve('/evolution/dist/main'), '/evolution/dist/main.js');
  return ['/evolution/dist/main.js', '/evolution/dist/main.mjs'];
};
const arquivos = process.argv.length > 2 ? process.argv.slice(2) : padrao();

for (const arquivo of arquivos) {
  const source = readFileSync(arquivo, 'utf8');
  const start = source.indexOf('"contacts.upsert":async');
  assert(start >= 0, arquivo);
  let i = source.indexOf('{', start), depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) break;
  }
  const handlerSource = source.slice(start + '"contacts.upsert":'.length, i + 1);
  assert.ok(handlerSource.includes('updateMany({where:{remoteJid:i.remoteJid'), `patch não aplicado em ${arquivo}`);
  // O cache do onWhatsApp que o handler chama tem um nome por arquivo (Dt no main.mjs, It no main.js).
  const cache = handlerSource.match(/i&&await ([\w$]+)\(i\.map/)?.[1];
  assert.ok(cache, arquivo);

  const contatos = new Map([['5547900000001@s.whatsapp.net', null], ['5547900000002@s.whatsapp.net', 'Já tinha nome']]);
  const self = {
    instanceId: 'inst',
    instance: { name: 'x', id: 'inst' },
    configService: { get: (k) => (k === 'DATABASE' ? { SAVE_DATA: { CONTACTS: true } } : { ENABLED: false }) },
    sendDataWebhook() {},
    profilePicture: async () => ({ profilePictureUrl: null }),
    localChatwoot: undefined,
    logger: { error: (e) => assert.fail(`erro no handler de ${arquivo}: ${e}`) },
    prismaRepository: {
      contact: {
        createMany: async ({ data }) => { for (const c of data) if (!contatos.has(c.remoteJid)) contatos.set(c.remoteJid, c.pushName); },
        updateMany: async ({ where, data }) => { if ('pushName' in data && contatos.has(where.remoteJid)) contatos.set(where.remoteJid, data.pushName); },
      },
    },
  };
  // Arrow function: o `this` vem de quem a cria (uma função comum chamada com o objeto falso).
  const handler = vm.runInNewContext(`(function () { return (${handlerSource}); })`, { [cache]: async () => {}, console, Promise }, { timeout: 1000 }).call(self);
  await handler([
    { id: '5547900000001@s.whatsapp.net', name: 'Cliente da Agenda' }, // existia sem nome → ganha o da agenda
    { id: '5547900000002@s.whatsapp.net', notify: 'Perfil' }, // sem nome da agenda → o do perfil
    { id: '123456789012345@lid', name: 'Pelo LID' }, // novo
    { id: '5547900000003@s.whatsapp.net' }, // sem nome nenhum → o número (comportamento original), não sobrescreve
    { id: '5547900000004@s.whatsapp.net', name: '+55 47 90000-0004' }, // "nome" que é o número → não vira nome
  ]);
  assert.equal(contatos.get('5547900000001@s.whatsapp.net'), 'Cliente da Agenda', arquivo);
  assert.equal(contatos.get('5547900000002@s.whatsapp.net'), 'Perfil', arquivo);
  assert.equal(contatos.get('123456789012345@lid'), 'Pelo LID', arquivo);
  assert.equal(contatos.get('5547900000003@s.whatsapp.net'), '5547900000003', arquivo);
}
console.log('EVOLUTION_CONTACT_NAMES_TEST_OK');
