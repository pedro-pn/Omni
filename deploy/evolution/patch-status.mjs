import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

// Status do WhatsApp (07/12/2026). Na Evolution 2.3.7 o readStatus faz duas coisas:
//  1. deixa o Baileys receber o status@broadcast (shouldIgnoreJid descarta todo JID de broadcast
//     com ele desligado) — é por isso que o Omni liga o readStatus;
//  2. "lê" sozinho cada status que chega, o que avisaria quem postou que a pessoa viu sem ela ter
//     visto. Na 2.3.7 essa leitura compara o id da mensagem com "status@broadcast" e nunca acontece,
//     mas uma correção da Evolution a ligaria sem aviso. Aqui ela sai de vez: no Omni, só abrir o
//     status marca como visto (lib/status-fns.ts, com o envio real).
//
// Vale no dist/main.js, o que a Evolution roda (`npm run start:prod` = `node dist/main`, CommonJS), e no
// dist/main.mjs (o mesmo código em ESM, que ninguém carrega). Até a imagem chamadas.27 ia só no main.mjs
// e não valia: na produção, cada status seguia pedindo a foto de status@broadcast (abaixo).
const arquivos = process.argv.length > 2 ? process.argv.slice(2) : ['/evolution/dist/main.js', '/evolution/dist/main.mjs'];

// O filtro do Baileys: `f(l)` no main.mjs, `(0,R.isJidBroadcast)(l)` no main.js.
const filtro = /!this\.localSettings\.readStatus&&(?:[\w$]+|\(0,[\w$]+\.[\w$]+\))\([\w$]+\)/g;
const leitura = /this\.localSettings\.readStatus&&([\w$]+)\.key\.(?:id|remoteJid)===?"status@broadcast"&&await this\.client\.readMessages\(\[\1\.key\]\)/g;

// Foto de perfil de status@broadcast (07/12/2026): depois de mandar cada mensagem ao webhook, a Evolution
// pede ao WhatsApp a foto de perfil da conversa — para um status, a de "status@broadcast", que não existe:
// o WhatsApp só responde quando a consulta vence, 60 s depois. A fila de eventos do número é uma só e
// espera cada mensagem: cada status segurava 60 s tudo o que vinha depois (na produção, um número com
// muitos contatos postando ficou horas atrás, as mensagens novas esperando os status). Sem foto para ele.
const foto = 'profilePicUrl:(await this.profilePicture(n.key.remoteJid)).profilePictureUrl';
const semFoto = 'profilePicUrl:n.key.remoteJid==="status@broadcast"?null:(await this.profilePicture(n.key.remoteJid)).profilePictureUrl';

for (const filename of arquivos) {
  const source = readFileSync(filename, 'utf8');
  if ((source.match(filtro) ?? []).length !== 1) throw new Error(`Filtro do status@broadcast diferente do esperado em ${filename}; revise antes de aplicar`);
  const achadas = source.match(leitura) ?? [];
  if (achadas.length !== 1) throw new Error(`Esperava 1 leitura automática de status em ${filename}, achei ${achadas.length}; revise antes de aplicar`);
  let patched = source.replace(leitura, '!1');
  if (/localSettings\.readStatus&&[^,;]*readMessages/.test(patched)) throw new Error(`Sobrou leitura automática de status em ${filename}`);
  if (patched.split(foto).length !== 2) throw new Error(`Foto de perfil da mensagem recebida diferente do esperado em ${filename}; revise antes de aplicar`);
  patched = patched.replace(foto, semFoto);
  writeFileSync(filename, patched);
  console.log(`EVOLUTION_STATUS_AUTOREAD_DISABLED ${basename(filename)}`);
  console.log(`EVOLUTION_STATUS_NO_PROFILE_PICTURE ${basename(filename)}`);
}
