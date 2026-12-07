// Confere, na imagem, a fila de pendentes do Baileys (patch-fila-offline.mjs): roda a fila instalada, a
// leitura da mensagem da Meta AI, o caminho do <status> e os pedidos de lotes de pendentes, com o WhatsApp
// simulado. Sem socket, rede ou sessão.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = process.argv[2] || '/evolution/node_modules/baileys/lib';
const recv = readFileSync(`${root}/Socket/messages-recv.js`, 'utf8');

// 1. Um item com erro não para a fila: os seguintes são tratados, e a fila aceita itens depois.
const inicio = recv.indexOf('const makeOfflineNodeProcessor = () => {');
const fim = recv.indexOf('return { enqueue };', inicio);
assert(inicio >= 0 && fim > inicio, 'fila de pendentes instalada');
const fila = recv.slice(inicio + 'const makeOfflineNodeProcessor = '.length, fim) + 'return { enqueue };\n}';
const tratados = [];
const erros = [];
const ctx = {
  ws: { isOpen: true },
  onUnexpectedError: (erro, onde) => erros.push([erro.message, onde]),
  handleMessage: async (node) => {
    if (node.attrs.id === 'quebra') throw new Error('Unknown message type');
    tratados.push(node.attrs.id);
  },
  handleCall: async () => {},
  handleReceipt: async (node) => tratados.push(node.attrs.id),
  handleNotification: async () => {},
  Map,
};
const { enqueue } = vm.runInNewContext(`(${fila})`, ctx, { timeout: 1000 })();
const no = (id) => ({ tag: 'message', attrs: { id, offline: '1' } });
enqueue('message', no('antes'));
enqueue('message', no('quebra'));
enqueue('message', no('depois'));
enqueue('receipt', no('recibo'));
await new Promise((r) => setTimeout(r, 20));
assert.deepEqual(tratados, ['antes', 'depois', 'recibo'], 'a fila segue depois do erro');
assert.deepEqual(erros, [['Unknown message type', 'processing offline message']]);
enqueue('message', no('mais-tarde'));
await new Promise((r) => setTimeout(r, 20));
assert.deepEqual(tratados.at(-1), 'mais-tarde', 'a fila não fica presa em "processando"');

// 2. Mensagem que o Baileys não lê: confirmada com erro de leitura (487), sem sair de handleMessage.
assert.match(recv, /catch \(error\) \{\n.*Omni: mensagem que o Baileys não lê.*\n\s+await sendMessageAck\(node, NACK_REASONS\.ParsingError\)/);
assert.equal(recv.match(/= decryptMessageNode\(/g)?.length, 1, 'uma leitura só, dentro do try');

// 3. Status com mais de 24 h que não decifra: só confirma, antes de pedir reenvio.
const vencido = recv.indexOf('if (isJidStatusBroadcast(msg.key.remoteJid) && unixTimestampSeconds() - Number(msg.messageTimestamp) > 24 * 60 * 60) {');
const reenvio = recv.indexOf('await sendRetryRequest(node, !encNode);');
assert(vencido > 0 && vencido < reenvio, 'status vencido confirmado antes do pedido de reenvio');

// 4. A resposta da Meta AI (`…@bot`) é lida como conversa, em vez de "Unknown message type".
const { decodeMessageNode } = await import(`${root}/Utils/decode-wa-message.js`);
const meu = '5547900000001@s.whatsapp.net';
const bot = decodeMessageNode({ tag: 'message', attrs: { from: '13135550002@bot', id: 'BOT1', t: '1796600000', type: 'text' }, content: [] }, meu, '');
assert.equal(bot.fullMessage.key.remoteJid, '13135550002@bot');
assert.equal(bot.fullMessage.key.fromMe, false);
// Status de contato e mensagem de pessoa continuam como antes.
const status = decodeMessageNode({ tag: 'message', attrs: { from: 'status@broadcast', participant: '5547900000011@s.whatsapp.net', id: 'ST1', t: '1796600000', type: 'media' }, content: [] }, meu, '');
assert.equal(status.fullMessage.key.remoteJid, 'status@broadcast');
assert.equal(status.author, '5547900000011@s.whatsapp.net');
const pessoa = decodeMessageNode({ tag: 'message', attrs: { from: '5547900000011@s.whatsapp.net', id: 'P1', t: '1796600000', type: 'text' }, content: [] }, meu, '');
assert.equal(pessoa.fullMessage.key.remoteJid, '5547900000011@s.whatsapp.net');
assert.throws(() => decodeMessageNode({ tag: 'message', attrs: { from: 'algo@desconhecido', id: 'X', t: '1' }, content: [] }, meu, ''), /Unknown message type/);

// 6. O meu status postado no celular (pelo meu @lid ou pelo meu número) é meu; o de um contato, não.
const meuLid = '111111111111111:12@lid';
const statusDe = (participant) =>
  decodeMessageNode({ tag: 'message', attrs: { from: 'status@broadcast', participant, id: 'ST2', t: '1796600000', type: 'text' }, content: [] }, '5547900000001:12@s.whatsapp.net', meuLid);
assert.equal(statusDe('111111111111111@lid').fullMessage.key.fromMe, true, 'status pelo meu @lid é meu');
assert.equal(statusDe('5547900000001@s.whatsapp.net').fullMessage.key.fromMe, true, 'status pelo meu número é meu');
assert.equal(statusDe('222222222222222@lid').fullMessage.key.fromMe, false, 'status de contato pelo @lid não é meu');
assert.equal(statusDe('5547900000011@s.whatsapp.net').fullMessage.key.fromMe, false, 'status de contato pelo número não é meu');
// Sem @lid conhecido (conta antiga): só o número conta.
assert.equal(decodeMessageNode({ tag: 'message', attrs: { from: 'status@broadcast', participant: '111111111111111@lid', id: 'ST3', t: '1796600000' }, content: [] }, meu, '').fullMessage.key.fromMe, false);

// 5. Status de contato que chega como <status> (Baileys #2958): vai à fila/handleMessage como mensagem,
// decifra como status@broadcast de quem postou e, sem recibo, é confirmado com class="status".
const registro = recv.slice(recv.indexOf('    // recv a message\n'), recv.indexOf("    ws.on('CB:ack,class:message'"));
assert(registro.includes("ws.on('CB:status'"), 'ouvinte do <status> registrado junto dos outros');
const ouvintes = {};
const processados = [];
const handleMessage = async () => {};
vm.runInNewContext(registro, {
  ws: { on: (evento, fn) => { ouvintes[evento] = fn; } },
  processNode: async (...args) => processados.push(args),
  forwardCall: async () => false,
  sock: {},
  handleMessage,
  handleCall: async () => {},
  handleReceipt: async () => {},
  handleNotification: async () => {},
}, { timeout: 1000 });
const stanza = {
  tag: 'status',
  attrs: { from: 'status@broadcast', participant: '100000000000001@lid', participant_pn: '5547900000011@s.whatsapp.net', type: 'media', id: 'AC00000000000000000000000000001', t: '1796600000', offline: '2' },
  content: [],
};
await ouvintes['CB:status'](stanza);
assert.equal(processados.length, 1);
assert.deepEqual(processados[0].slice(0, 3), ['message', stanza, 'processing status']);
assert.equal(processados[0][3], handleMessage, 'o <status> passa por handleMessage, como a mensagem');
const doStatus = decodeMessageNode(stanza, meu, '');
assert.equal(doStatus.fullMessage.key.remoteJid, 'status@broadcast');
assert.equal(doStatus.fullMessage.key.participant, '100000000000001@lid');
assert.equal(doStatus.fullMessage.key.fromMe, false);
assert.equal(doStatus.author, '100000000000001@lid');
const ackInicio = recv.indexOf('const sendMessageAck = async ({ tag, attrs, content }, errorCode) => {');
const ackFim = recv.indexOf('    const rejectCall = ', ackInicio);
assert(ackInicio > 0 && ackFim > ackInicio, 'sendMessageAck encontrado');
const enviados = [];
const sendMessageAck = vm.runInNewContext(`(() => { ${recv.slice(ackInicio, ackFim)}; return sendMessageAck; })()`, {
  sendNode: async (no) => enviados.push(no),
  getBinaryNodeChild: (no, tag) => (Array.isArray(no?.content) ? no.content.find((c) => c?.tag === tag) : undefined),
  logger: { debug: () => {} },
  authState: { creds: { me: { id: meu } } },
}, { timeout: 1000 });
await sendMessageAck(stanza, 487);
// O nó vem de outro contexto do vm: compara o conteúdo, não o protótipo.
assert.deepEqual(JSON.parse(JSON.stringify(enviados[0])), {
  tag: 'ack',
  attrs: { id: stanza.attrs.id, to: 'status@broadcast', class: 'status', error: '487', participant: '100000000000001@lid', type: 'media' },
});

// 6. Lotes de pendentes (Socket/socket.js): pede o próximo lote quando o anterior para de chegar, e por
// garantia a cada 10 s sem nada, até o <ib><offline> do fim ou o fim da conexão.
const socketJs = readFileSync(`${root}/Socket/socket.js`, 'utf8');
const blocoInicio = socketJs.indexOf('    // Omni: lotes de pendentes (início)');
const blocoFim = socketJs.indexOf('    // Omni: lotes de pendentes (fim)');
assert(blocoInicio > 0 && blocoFim > blocoInicio, 'trecho dos lotes instalado');
assert.equal(socketJs.match(/tag: 'offline_batch'/g)?.length, 1, 'um só lugar pede lotes');
assert.match(socketJs, /ws\.on\('CB:ib,,offline', \(node\) => \{\n\s+offlineCatchUp\.stop\(\);/, 'o fim das pendentes para os pedidos');
assert.match(socketJs, /closed = true;\n\s+offlineCatchUp\?\.stop\(\);/, 'o fim da conexão para os pedidos');
// Relógio controlado: os timers só andam com avancar().
let agora = 0;
let proximoId = 1;
const timers = new Map();
const agenda = (fn, ms, repete) => { const id = proximoId++; timers.set(id, { fn, quando: agora + ms, ms, repete }); return id; };
async function avancar(ms) {
  const ate = agora + ms;
  for (;;) {
    const [id, t] = [...timers].filter(([, x]) => x.quando <= ate).sort((a, b) => a[1].quando - b[1].quando)[0] ?? [];
    if (!t) break;
    agora = t.quando;
    if (t.repete) t.quando += t.ms; else timers.delete(id);
    t.fn();
    await new Promise((r) => setImmediate(r));
  }
  agora = ate;
}
const wsLotes = new EventEmitter();
const pedidos = [];
const lotes = vm.createContext({
  ws: wsLotes,
  closed: false,
  logger: { info: () => {}, debug: () => {}, warn: () => {} },
  sendNode: async (no) => { pedidos.push(JSON.parse(JSON.stringify(no))); },
  setTimeout: (fn, ms) => agenda(fn, ms, false),
  setInterval: (fn, ms) => agenda(fn, ms, true),
  clearTimeout: (id) => timers.delete(id),
  clearInterval: (id) => timers.delete(id),
  Uint8Array,
  JSON,
});
vm.runInContext(socketJs.slice(blocoInicio, blocoFim), lotes, { timeout: 1000 });
const pedido = { tag: 'ib', attrs: {}, content: [{ tag: 'offline_batch', attrs: { count: '100' } }] };
const pendente = (i) => wsLotes.emit('frame', { tag: 'message', attrs: { id: `P${i}`, offline: '1' } });
// Sem preview, nada é pedido.
pendente(0);
await avancar(1000);
assert.equal(pedidos.length, 0, 'sem offline_preview não pede lote');
// O preview pede o primeiro lote; cada lote que para de chegar pede o próximo.
await wsLotes.listeners('CB:ib,,offline_preview')[0]({ tag: 'ib', attrs: {}, content: [] });
assert.deepEqual(pedidos, [pedido], 'primeiro lote no preview');
for (let i = 0; i < 100; i++) pendente(i);
await avancar(50);
assert.equal(pedidos.length, 1, 'espera o lote parar de chegar');
await avancar(100);
assert.equal(pedidos.length, 2, 'segundo lote pedido depois do primeiro');
for (let i = 0; i < 37; i++) pendente(i);
await avancar(150);
assert.equal(pedidos.length, 3, 'terceiro lote pedido');
// Mensagem ao vivo e quadro binário não contam.
wsLotes.emit('frame', { tag: 'message', attrs: { id: 'AO-VIVO' } });
wsLotes.emit('frame', new Uint8Array([1, 2]));
await avancar(150);
assert.equal(pedidos.length, 3, 'só o que vem como pendente conta');
// Garantia: o servidor não mandou nada e o fim não veio — pede de novo a cada 10 s sem nada.
await avancar(20_000);
assert.equal(pedidos.length, 4, 'pede de novo depois de 10 s parado');
await avancar(10_000);
assert.equal(pedidos.length, 5);
// Parado por 5 min, desiste da garantia (sem pedido sem fim).
await avancar(10 * 60_000);
const depoisDeParado = pedidos.length;
assert(depoisDeParado <= 5 + 30, 'a garantia tem limite');
await avancar(10 * 60_000);
assert.equal(pedidos.length, depoisDeParado, 'nenhum pedido depois do limite');
// O fim das pendentes (<ib><offline>) para tudo; um novo preview (outra conexão) recomeça.
await wsLotes.listeners('CB:ib,,offline_preview')[0]({ tag: 'ib', attrs: {}, content: [] });
const aposNovoPreview = pedidos.length;
lotes.offlineCatchUp.stop();
for (let i = 0; i < 100; i++) pendente(i);
await avancar(60_000);
assert.equal(pedidos.length, aposNovoPreview, 'nada pedido depois do fim das pendentes');
assert.equal(timers.size, 0, 'nenhum timer ficou ligado');
// Conexão fechada: não pede mais.
await wsLotes.listeners('CB:ib,,offline_preview')[0]({ tag: 'ib', attrs: {}, content: [] });
lotes.closed = true;
const aposFechar = pedidos.length;
for (let i = 0; i < 100; i++) pendente(i);
await avancar(60_000);
assert.equal(pedidos.length, aposFechar, 'conexão fechada não pede lote');
console.log('FILA_OFFLINE_TEST_OK');
