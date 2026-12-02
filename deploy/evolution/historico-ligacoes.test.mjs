// Confere, na imagem, que o pareamento pede o histórico de ligações e que ele chega no evento.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { proto } = await import('/evolution/node_modules/baileys/WAProto/index.js');
const { processHistoryMessage } = await import('/evolution/node_modules/baileys/lib/Utils/history.js');

const conexao = readFileSync('/evolution/node_modules/baileys/lib/Utils/validate-connection.js', 'utf8');
assert.ok(conexao.includes('supportCallLogHistory: true,'), 'o pareamento declara que recebe o histórico de ligações');
assert.ok(!conexao.includes('supportCallLogHistory: false'));

// Um histórico real (codificado e decodificado pelo proto) com uma ligação: ela vem no resultado,
// em qualquer tipo de sincronização — inclusive o que não traz conversas.
const historico = proto.HistorySync.decode(
  proto.HistorySync.encode({
    syncType: proto.HistorySync.HistorySyncType.NON_BLOCKING_DATA,
    callLogRecords: [{ callId: 'ABC123', isIncoming: true, callResult: proto.CallLogRecord.CallResult.MISSED, startTime: 1764100000, duration: 0, callCreatorJid: '5547900000011@s.whatsapp.net' }],
  }).finish(),
);
const r = processHistoryMessage(historico);
assert.equal(r.callLogRecords.length, 1);
assert.equal(r.callLogRecords[0].callId, 'ABC123');
assert.equal(r.callLogRecords[0].callResult, proto.CallLogRecord.CallResult.MISSED);
// Sem ligações, lista vazia (o resto do histórico continua igual).
const semLigacoes = processHistoryMessage(proto.HistorySync.decode(proto.HistorySync.encode({ syncType: proto.HistorySync.HistorySyncType.RECENT, conversations: [] }).finish()));
assert.deepEqual(semLigacoes.callLogRecords, []);
assert.deepEqual(semLigacoes.chats, []);
console.log('HISTORICO_LIGACOES_TEST_OK');
