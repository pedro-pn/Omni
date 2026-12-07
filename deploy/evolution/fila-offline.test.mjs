// Confere, na imagem, a fila de pendentes do Baileys (patch-fila-offline.mjs): roda a fila instalada, a
// leitura da mensagem da Meta AI e o caminho do <status>, com o WhatsApp simulado. Sem socket, rede ou sessão.
import assert from 'node:assert/strict';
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
console.log('FILA_OFFLINE_TEST_OK');
