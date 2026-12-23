import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

// Grupo renomeado (23/12/2026). A Evolution 2.3.7 aceita no webhook só o evento GROUP_UPDATE, mas manda
// "groups.update" (GROUPS_UPDATE), que não está na lista aceita: o aviso nunca saía e o Omni ficava com o
// nome antigo. Aqui ele sai como "group.update", e só com o id e o nome — o original leva também todos os
// participantes de cada grupo, e a cada releitura vêm todos os grupos de uma vez.
// Vale no dist/main.js (o que a Evolution roda) e no dist/main.mjs, como o patch-status.
const arquivos = process.argv.length > 2 ? process.argv.slice(2) : ['/evolution/dist/main.js', '/evolution/dist/main.mjs'];
const antes = '"groups.update":e=>{this.sendDataWebhook("groups.update",e),';
const depois =
  '"groups.update":e=>{let omniNomes=e.filter(g=>g?.id&&typeof g.subject=="string").map(g=>({id:g.id,subject:g.subject}));omniNomes.length&&this.sendDataWebhook("group.update",omniNomes),';

for (const filename of arquivos) {
  const source = readFileSync(filename, 'utf8');
  if (source.split(antes).length !== 2) throw new Error(`Evento groups.update diferente do esperado em ${filename}; revise antes de aplicar`);
  writeFileSync(filename, source.replace(antes, () => depois));
  console.log(`EVOLUTION_GROUP_RENAME_EVENT ${basename(filename)}`);
}
