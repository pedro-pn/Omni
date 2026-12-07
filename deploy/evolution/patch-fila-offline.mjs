import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Fila de pendentes do Baileys 7.0.0-rc.9 (07/12/2026). Na produção, o servidor derrubava a conexão a cada
// ~50 min ("stream errored out" com <ack class="status"…>), nenhum status de contato chegava e, num número,
// as mensagens chegavam ao Omni com ~22 h de atraso desde 01/12. Cinco correções do Baileys (atual ou
// em revisão), aplicadas aqui no rc.9:
//  1. A fila de pendentes (makeOfflineNodeProcessor) parava DE VEZ quando um item dava erro: o erro
//     saía do laço e `isProcessing` ficava `true`, então nada mais da fila era tratado nem confirmado
//     até a próxima conexão. Agora cada item tem o próprio `catch` (Baileys: offline-node-processor.ts).
//  2. Mensagem da Meta AI (`…@bot`) virava "Unknown message type" fora do `try` de handleMessage — o
//     erro que derrubava a fila. Agora o `@bot` é tratado como conversa (Baileys: decode-wa-message.ts,
//     "Meta AI replies come from the bot's own @bot JID"), e qualquer outra mensagem que o Baileys não
//     consiga ler é confirmada com erro de leitura (487), em vez de ficar sem resposta para sempre.
//  3. Status com mais de 24 h que não decifra: o rc.9 pedia reenvio a quem postou e respondia com
//     erro 500, e o servidor o entregava de novo a cada conexão. Agora só confirma (Baileys:
//     "skipping retry for expired status message").
//  4. A causa do <ack class="status">: o WhatsApp passou a entregar os status dos contatos como um
//     <status> (no formato de uma mensagem de status@broadcast), e o rc.9 só ouve <message>. Sem
//     confirmação, o servidor para de entregar as pendentes (e as mensagens novas atrás delas) e, 50 min
//     depois, fecha a conexão citando o status; na volta, entrega o mesmo status de novo. Agora o
//     <status> segue o caminho das mensagens (Baileys #2958, "handle and ack the <status> stanza";
//     issue #2858): decifra, vira status@broadcast e é confirmado (recibo de entrega; no erro, ack com
//     class="status", que o sendMessageAck tira da tag).
//  5. Só um lote de pendentes por conexão (Socket/socket.js): no offline_preview o rc.9 pedia UM
//     <offline_batch count="100"/> e nunca mais. O servidor entrega um lote por pedido e segura o resto —
//     inclusive o que chega ao vivo — até o próximo pedido; com mais de 100 pendentes, o número parecia
//     conectado e não recebia mais nada, e cada reconexão trazia só mais um lote (o número que ficou
//     ~22 h atrasado não saía do atraso). Agora, como o WhatsApp Web (WAWebOfflineHandler), pede o
//     próximo lote 100 ms depois que o anterior para de chegar e, por garantia, a cada 10 s sem nada,
//     até o <ib><offline> que marca o fim (Baileys issue #2954, PRs #2926 e #3014, ainda abertos).
//  6. O meu status postado no celular chegava como de um contato (eu mesmo): no status@broadcast o
//     Baileys só compara quem postou com o meu número (isMe), e o celular posta pelo meu @lid — então
//     fromMe ficava false e o Omni o punha na lista dos contatos, com o meu nome, em vez de Meu status.
//     Agora vale também o meu @lid (isMeLid), como nos grupos e no whatsmeow (Utils/decode-wa-message.js;
//     o Baileys atual ainda só usa isMe). Com isso o recibo também sai como o de um aparelho meu.
// Sem conferir o SHA-256 dos arquivos (o patch da CVE muda o decode-wa-message.js antes): cada trecho é
// conferido por inteiro e precisa aparecer uma vez só. Roda antes da ponte das chamadas, que confere o
// SHA-256 do messages-recv.js já com esta correção (evolution-bridge/patch.mjs): mudou o texto daqui,
// atualize o hash lá.
const root = process.argv[2] || '/evolution/node_modules/baileys/lib';

function trocar(source, antigo, novo, nome) {
  const partes = source.split(antigo);
  if (partes.length !== 2) throw new Error(`Trecho "${nome}" aparece ${partes.length - 1} vez(es); revise antes de aplicar`);
  return partes.join(novo);
}

// 1, 2, 3 e 4 em Socket/messages-recv.js.
const recvFile = join(root, 'Socket/messages-recv.js');
let recv = readFileSync(recvFile, 'utf8');
recv = trocar(
  recv,
  '                    await nodeProcessor(node);\n',
  '                    // Omni: um item com erro não para a fila (Baileys offline-node-processor.ts).\n' +
    '                    await nodeProcessor(node).catch(error => onUnexpectedError(error, `processing offline ${type}`));\n',
  'fila de pendentes',
);
recv = trocar(
  recv,
  "        const { fullMessage: msg, category, author, decrypt } = decryptMessageNode(node, authState.creds.me.id, authState.creds.me.lid || '', signalRepository, logger);\n",
  '        // Omni: mensagem que o Baileys não consegue ler é confirmada com erro de leitura; sem resposta,\n' +
    '        // o WhatsApp a entregava de novo a cada conexão e derrubava a conexão por falta de confirmação.\n' +
    '        let decodificada;\n' +
    '        try {\n' +
    "            decodificada = decryptMessageNode(node, authState.creds.me.id, authState.creds.me.lid || '', signalRepository, logger);\n" +
    '        }\n' +
    '        catch (error) {\n' +
    "            logger.warn({ motivo: error?.message }, 'Omni: mensagem que o Baileys não lê, confirmada com erro de leitura');\n" +
    "            await sendMessageAck(node, NACK_REASONS.ParsingError).catch(falha => onUnexpectedError(falha, 'ack of unreadable message'));\n" +
    '            return;\n' +
    '        }\n' +
    '        const { fullMessage: msg, category, author, decrypt } = decodificada;\n',
  'leitura da mensagem',
);
recv = trocar(
  recv,
  "                    const errorMessage = msg?.messageStubParameters?.[0] || '';\n" +
    "                    const isPreKeyError = errorMessage.includes('PreKey');\n",
  '                    // Omni: status com mais de 24 h não pede reenvio; só confirma (Baileys atual).\n' +
    '                    if (isJidStatusBroadcast(msg.key.remoteJid) && unixTimestampSeconds() - Number(msg.messageTimestamp) > 24 * 60 * 60) {\n' +
    '                        return sendMessageAck(node);\n' +
    '                    }\n' +
    "                    const errorMessage = msg?.messageStubParameters?.[0] || '';\n" +
    "                    const isPreKeyError = errorMessage.includes('PreKey');\n",
  'status vencido',
);
recv = trocar(
  recv,
  "    ws.on('CB:receipt', async (node) => {\n" +
    "        await processNode('receipt', node, 'handling receipt', handleReceipt);\n" +
    '    });\n',
  "    ws.on('CB:receipt', async (node) => {\n" +
    "        await processNode('receipt', node, 'handling receipt', handleReceipt);\n" +
    '    });\n' +
    '    // Omni (Baileys #2958): o WhatsApp entrega os status dos contatos como <status>, no formato de uma\n' +
    '    // mensagem de status@broadcast. Sem confirmação, o servidor segura as pendentes e as mensagens\n' +
    '    // novas atrás dele e, 50 min depois, fecha a conexão com <ack class="status">.\n' +
    "    ws.on('CB:status', async (node) => {\n" +
    "        await processNode('message', node, 'processing status', handleMessage);\n" +
    '    });\n',
  'status como <status>',
);
// Os nomes usados acima já vêm dos imports do arquivo ou do `sock` (conferido, não presumido).
const imports = recv.split('\n').filter((l) => l.startsWith('import ')).join('\n');
const doSock = recv.match(/const \{ ev, authState, [^}]+\} = sock;/)?.[0] ?? '';
for (const [nome, onde] of [['isJidStatusBroadcast', imports], ['unixTimestampSeconds', imports], ['NACK_REASONS', imports], ['onUnexpectedError', doSock]]) {
  if (!new RegExp(`[{ ,]${nome}[ ,}]`).test(onde)) throw new Error(`${nome} não está disponível em messages-recv.js`);
}

// 2. Utils/decode-wa-message.js: a resposta da Meta AI vem do próprio JID do robô (`…@bot`).
const decodeFile = join(root, 'Utils/decode-wa-message.js');
const decode = trocar(
  readFileSync(decodeFile, 'utf8'),
  '    if (isPnUser(from) || isLidUser(from) || isHostedLidUser(from) || isHostedPnUser(from)) {\n',
  "    // Omni (Baileys atual): Meta AI replies come from the bot's own `@bot` JID.\n" +
    '    if (isPnUser(from) || isLidUser(from) || isHostedLidUser(from) || isHostedPnUser(from) || isJidMetaAI(from)) {\n',
  'mensagem da Meta AI',
);
// 6. O meu status (status@broadcast) postado pelo meu @lid é meu.
const decodeComStatusMeu = trocar(
  decode,
  '        const isParticipantMe = isMe(participant);\n',
  '        // Omni: o celular posta o status pelo meu @lid; sem isMeLid, o meu status virava de um contato.\n' +
    '        const isParticipantMe = isMe(participant) || isMeLid(participant);\n',
  'status postado por mim',
);

// 5. Socket/socket.js: pedir os lotes de pendentes até o fim. O estado fica num `var` (içado) porque o
// end() o encerra e pode, em tese, rodar antes desta parte do makeSocket.
const socketFile = join(root, 'Socket/socket.js');
let socket = readFileSync(socketFile, 'utf8');
socket = trocar(
  socket,
  "    ws.on('CB:ib,,offline_preview', async (node) => {\n" +
    "        logger.info('offline preview received', JSON.stringify(node));\n" +
    '        await sendNode({\n' +
    "            tag: 'ib',\n" +
    '            attrs: {},\n' +
    "            content: [{ tag: 'offline_batch', attrs: { count: '100' } }]\n" +
    '        });\n' +
    '    });\n',
  `    // Omni: lotes de pendentes (início)
    // O servidor entrega as pendentes um lote por pedido <offline_batch> e segura o resto, inclusive o que
    // chega ao vivo, até o próximo pedido. Como o WhatsApp Web: pede o próximo 100 ms depois que um lote
    // para de chegar e, por garantia, a cada 10 s sem nada (até 5 min parado), até o <ib><offline> do fim.
    var offlineCatchUp = {
        active: false,
        sinceRequest: 0,
        idleChecks: 0,
        batchTimer: undefined,
        fallbackTimer: undefined,
        stop() {
            this.active = false;
            this.sinceRequest = 0;
            clearTimeout(this.batchTimer);
            clearInterval(this.fallbackTimer);
        }
    };
    const requestOfflineBatch = async (reason) => {
        if (closed || !offlineCatchUp.active) {
            return;
        }
        offlineCatchUp.sinceRequest = 0;
        logger.debug({ reason }, 'requesting offline batch');
        try {
            await sendNode({
                tag: 'ib',
                attrs: {},
                content: [{ tag: 'offline_batch', attrs: { count: '100' } }]
            });
        }
        catch (error) {
            logger.warn({ error }, 'failed to request offline batch');
        }
    };
    ws.on('frame', (frame) => {
        if (!offlineCatchUp.active || frame instanceof Uint8Array || frame?.attrs?.offline === undefined) {
            return;
        }
        offlineCatchUp.sinceRequest += 1;
        offlineCatchUp.idleChecks = 0;
        clearTimeout(offlineCatchUp.batchTimer);
        offlineCatchUp.batchTimer = setTimeout(() => {
            if (offlineCatchUp.sinceRequest) {
                void requestOfflineBatch('offline batch received');
            }
        }, 100);
    });
    ws.on('CB:ib,,offline_preview', async (node) => {
        logger.info('offline preview received', JSON.stringify(node));
        offlineCatchUp.stop();
        offlineCatchUp.active = true;
        offlineCatchUp.idleChecks = 0;
        await requestOfflineBatch('offline preview');
        if (closed || !offlineCatchUp.active) {
            return;
        }
        offlineCatchUp.fallbackTimer = setInterval(() => {
            offlineCatchUp.idleChecks += 1;
            if (closed || offlineCatchUp.idleChecks > 30) {
                clearInterval(offlineCatchUp.fallbackTimer);
                return;
            }
            if (offlineCatchUp.idleChecks > 1) {
                void requestOfflineBatch('offline catch-up not finished yet');
            }
        }, 10000);
    });
    // Omni: lotes de pendentes (fim)
`,
  'lotes de pendentes',
);
socket = trocar(
  socket,
  "    ws.on('CB:ib,,offline', (node) => {\n",
  "    ws.on('CB:ib,,offline', (node) => {\n" + '        offlineCatchUp.stop(); // Omni: fim das pendentes\n',
  'fim das pendentes',
);
socket = trocar(
  socket,
  '        closed = true;\n' + "        logger.info({ trace: error?.stack }, error ? 'connection errored' : 'connection closed');\n",
  '        closed = true;\n' +
    '        offlineCatchUp?.stop(); // Omni: lotes de pendentes\n' +
    "        logger.info({ trace: error?.stack }, error ? 'connection errored' : 'connection closed');\n",
  'fim da conexão',
);

writeFileSync(recvFile, recv);
writeFileSync(decodeFile, decodeComStatusMeu);
writeFileSync(socketFile, socket);
console.log('BAILEYS_OFFLINE_QUEUE_FIXED');
