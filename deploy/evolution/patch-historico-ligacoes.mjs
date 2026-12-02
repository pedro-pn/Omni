import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// Histórico de ligações do celular (02/12/2026). No pareamento, o aparelho novo diz ao celular o
// que sabe receber no histórico; o Baileys rc.9 diz que NÃO recebe o das ligações
// (historySyncConfig.supportCallLogHistory: false), e o celular nem manda. Este patch:
//   1. declara que recebe (como o WhatsApp Desktop) — vale para os números pareados depois dele;
//   2. repassa no evento messaging-history.set as ligações que vierem (HistorySync.callLogRecords,
//      campo 13), que o Baileys descartava; a ponte de ações do Omni as guarda para o worker.
const dir = process.argv[2] || '/evolution/node_modules/baileys/lib/Utils';
const arquivos = {
  'validate-connection.js': {
    sha: '9e2108cff360bbf7367d9ebcb2dce05ade04d81bf07e32bb93f031f34a38a07d',
    antes: '            supportCallLogHistory: false,',
    depois: '            // Omni: o celular manda o histórico de ligações no pareamento.\n            supportCallLogHistory: true,',
  },
  'history.js': {
    sha: 'a7b52120ede4eb42adc6a075dc4dae41d2032b6645ef8cf1a6517dea5b91fb57',
    antes: '        syncType: item.syncType,\n        progress: item.progress\n    };',
    depois:
      '        syncType: item.syncType,\n        progress: item.progress,\n' +
      '        // Omni: as ligações do histórico (o Baileys não repassava).\n' +
      '        callLogRecords: item.callLogRecords || []\n    };',
  },
};
for (const [nome, p] of Object.entries(arquivos)) {
  const arquivo = `${dir}/${nome}`;
  const fonte = readFileSync(arquivo, 'utf8');
  if (createHash('sha256').update(fonte).digest('hex') !== p.sha) {
    throw new Error(`Unexpected Baileys source in ${nome}; review before applying the call log history patch`);
  }
  if (fonte.split(p.antes).length !== 2) throw new Error(`Ambiguous patch point in ${nome}`);
  writeFileSync(arquivo, fonte.replace(p.antes, p.depois));
}
console.log('HISTORICO_LIGACOES_PATCH_OK');
