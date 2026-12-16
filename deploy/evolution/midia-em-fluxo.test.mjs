// Confere, na imagem, a mídia em fluxo (patch-midia-em-fluxo.mjs): as funções instaladas do Baileys, só
// com arquivos temporários e um servidor em 127.0.0.1, sem internet, sessão nem socket.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const raiz = process.argv[2] || '/evolution/node_modules/baileys/lib';
const { encryptedStream } = await import(`${raiz}/Utils/messages-media.js`);
const MB = 1024 * 1024;

// 1. O arquivo cifrado volta inteiro no disco (antes, o envio começava com ele pela metade) e não fica
//    na memória enquanto o disco grava.
const pedaco = randomBytes(MB);
const TOTAL = 300;
let pico = 0;
const antes = process.memoryUsage().arrayBuffers;
const r = await encryptedStream(
  {
    stream: Readable.from(
      (async function* () {
        for (let i = 0; i < TOTAL; i++) {
          pico = Math.max(pico, process.memoryUsage().arrayBuffers - antes);
          yield pedaco;
        }
      })(),
      { objectMode: false },
    ),
  },
  'document',
  {},
);
try {
  assert.equal(r.fileLength, TOTAL * MB);
  // AES-CBC completa até 16 bytes, mais os 10 do código de autenticação.
  assert.equal((await fs.stat(r.encFilePath)).size, TOTAL * MB + 16 + 10, 'arquivo cifrado inteiro no disco');
  const sha = createHash('sha256');
  for await (const p of createReadStream(r.encFilePath)) sha.update(p);
  assert.ok(sha.digest().equals(r.fileEncSha256), 'o que está no disco é o que o WhatsApp vai conferir');
  assert.ok(pico < 100 * MB, `memória durante a cifragem: ${Math.round(pico / MB)} MB`);
} finally {
  await fs.rm(r.encFilePath, { force: true });
}

// 2. Leitura que para no meio e disco que não grava viram erro do envio (sem ficar esperando para sempre).
await assert.rejects(
  encryptedStream({ stream: Readable.from((async function* () { yield pedaco; throw new Error('parou'); })(), { objectMode: false }) }, 'document', {}),
  /parou/,
);
const tmp = process.env.TMPDIR;
process.env.TMPDIR = join(tmpdir(), 'pasta-que-nao-existe');
try {
  for (const partes of [1, 50]) {
    await assert.rejects(encryptedStream({ stream: Readable.from(Array(partes).fill(pedaco), { objectMode: false }) }, 'document', {}), { code: 'ENOENT' });
  }
} finally {
  if (tmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = tmp;
}

// 3. O envio vai por https com o tamanho anunciado (aqui, a função instalada com o http no lugar).
const fonte = await fs.readFile(`${raiz}/Utils/messages-media.js`, 'utf8');
assert.ok(fonte.includes('await (comProxy ? fetch : omniEnviarPorHttps)(url, {'), 'o envio usa o https');
const inicio = fonte.indexOf('const omniEnviarPorHttps = ');
const corpo = fonte.slice(inicio, fonte.indexOf('export const getWAUploadToServer', inicio)).replace("await import('https')", 'http');
const enviar = new Function('fs', 'http', 'createReadStream', 'OMNI_ENVIO_PARADO_MS', `${corpo}; return omniEnviarPorHttps;`)(fs, http, createReadStream, 2000);
const caminho = join(tmpdir(), `omni-midia-${randomBytes(6).toString('hex')}`);
await fs.writeFile(caminho, randomBytes(5 * MB + 3));
const servidor = http.createServer(async (req, res) => {
  if (req.url === '/parado') return; // nunca responde
  const sha = createHash('sha256');
  for await (const p of req) sha.update(p);
  res.end(req.url === '/html' ? '<html>' : JSON.stringify({ direct_path: '/v/x', tamanho: req.headers['content-length'], tipo: req.headers['content-type'], sha: sha.digest('hex') }));
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${servidor.address().port}`;
const pedido = { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: caminho };
try {
  const ok = await (await enviar(`${base}/mms/document/x`, pedido)).json();
  assert.deepEqual(ok, {
    direct_path: '/v/x',
    tamanho: String(5 * MB + 3),
    tipo: 'application/octet-stream',
    sha: createHash('sha256').update(await fs.readFile(caminho)).digest('hex'),
  });
  // Resposta que não é JSON: o erro sai no json(), como no fetch (o Baileys tenta o próximo servidor).
  await assert.rejects(async () => (await enviar(`${base}/html`, pedido)).json(), SyntaxError);
  await assert.rejects(enviar(`${base}/parado`, pedido), /Upload timeout/);
  await assert.rejects(enviar(`${base}/x`, { ...pedido, body: `${caminho}-nao-existe` }), { code: 'ENOENT' });
} finally {
  servidor.closeAllConnections();
  servidor.close();
  await fs.rm(caminho, { force: true });
}
console.log('MIDIA_EM_FLUXO_TEST_OK');
