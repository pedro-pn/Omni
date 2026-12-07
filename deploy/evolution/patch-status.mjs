import { readFileSync, writeFileSync } from 'node:fs';

// Status do WhatsApp (07/12/2026). Na Evolution 2.3.7 o readStatus faz duas coisas:
//  1. deixa o Baileys receber o status@broadcast (shouldIgnoreJid descarta todo JID de broadcast
//     com ele desligado) — é por isso que o Omni liga o readStatus;
//  2. "lê" sozinho cada status que chega, o que avisaria quem postou que a pessoa viu sem ela ter
//     visto. Na 2.3.7 essa leitura compara o id da mensagem com "status@broadcast" e nunca acontece,
//     mas uma correção da Evolution a ligaria sem aviso. Aqui ela sai de vez: no Omni, só abrir o
//     status marca como visto (lib/status-fns.ts, com o envio real).
const filename = process.argv[2] || '/evolution/dist/main.mjs';
const source = readFileSync(filename, 'utf8');

const filtro = /!this\.localSettings\.readStatus&&[\w$]+\([\w$]+\)/g;
if ((source.match(filtro) ?? []).length !== 1) throw new Error('Filtro do status@broadcast diferente do esperado; revise antes de aplicar');

const leitura = /this\.localSettings\.readStatus&&([\w$]+)\.key\.(?:id|remoteJid)===?"status@broadcast"&&await this\.client\.readMessages\(\[\1\.key\]\)/g;
const achadas = source.match(leitura) ?? [];
if (achadas.length !== 1) throw new Error(`Esperava 1 leitura automática de status, achei ${achadas.length}; revise antes de aplicar`);
let patched = source.replace(leitura, '!1');
if (/localSettings\.readStatus&&[^,;]*readMessages/.test(patched)) throw new Error('Sobrou leitura automática de status');

// Foto de perfil de status@broadcast (07/12/2026): depois de mandar cada mensagem ao webhook, a Evolution
// pede ao WhatsApp a foto de perfil da conversa — para um status, a de "status@broadcast", que não existe
// e fica sem resposta até o limite de 60 s do Baileys. A fila de eventos do número é uma só: cada status
// segurava 60 s tudo o que vinha depois (na produção, os status chegaram um por minuto). Sem foto para ele.
const foto = 'profilePicUrl:(await this.profilePicture(n.key.remoteJid)).profilePictureUrl';
if (patched.split(foto).length !== 2) throw new Error('Foto de perfil da mensagem recebida diferente do esperado; revise antes de aplicar');
patched = patched.replace(foto, 'profilePicUrl:n.key.remoteJid==="status@broadcast"?null:(await this.profilePicture(n.key.remoteJid)).profilePictureUrl');
writeFileSync(filename, patched);
console.log('EVOLUTION_STATUS_AUTOREAD_DISABLED');
console.log('EVOLUTION_STATUS_NO_PROFILE_PICTURE');
