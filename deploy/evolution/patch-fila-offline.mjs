import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Fila de pendentes do Baileys 7.0.0-rc.9 (07/12/2026). Na produção, o servidor derrubava a conexão a cada
// ~50 min ("stream errored out" com <ack class="status"…>), nenhum status de contato chegava e, num número,
// as mensagens chegavam ao Omni com ~22 h de atraso desde 01/12. Quatro correções do Baileys atual,
// aplicadas aqui no rc.9:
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

writeFileSync(recvFile, recv);
writeFileSync(decodeFile, decode);
console.log('BAILEYS_OFFLINE_QUEUE_FIXED');
