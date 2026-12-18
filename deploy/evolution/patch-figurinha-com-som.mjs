import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

// Figurinhas com som (18/12/2026). O WhatsApp passou a mandar a figurinha com som (nov/2026) assim:
//   Message.audioStickerMessage (campo 134, FutureProofMessage) → message.stickerMessage, com o som em
//   StickerMessage.audioMessage (campo 26, AudioMessage: Ogg Opus ou MP4/M4A, até 1 MB e 30 s).
// O invólucro existe para que o aparelho antigo pule a mensagem. O Baileys rc.9 da Evolution 2.3.7 não
// conhece nenhum dos dois campos: o protobuf descartava o invólucro inteiro e a figurinha não chegava
// (nem como figurinha sem som). Os números dos campos são os do Baileys 7.2.4 (protococktail, que lê o
// WhatsApp Web: WAWebSoundStickerUtils, WAWebE2EProtoGenerator).
//
// 1. WAProto/index.js: os dois campos no Message e no StickerMessage (decode, encode, fromObject,
//    toObject), escritos como o gerador escreve os campos vizinhos (lottieStickerMessage, campo 74,
//    também FutureProofMessage; contextInfo, mensagem dentro da figurinha).
// 2. Utils/messages.js: normalizeMessageContent abre o invólucro, como o 7.2.4 (getFutureProofMessage):
//    a citação e a expiração da conversa temporária vão para dentro da figurinha.
// 3. Socket/messages-send.js: o envio leva mediatype="sticker", como o 7.2.4 (getEncMediaType).
// 4. dist/main.js e dist/main.mjs (Evolution): a mensagem guardada e a do webhook viram stickerMessage
//    (com o audioMessage dentro), como a Evolution já faz com documentWithCaptionMessage; a mídia abre o
//    invólucro (as guardadas antes, do histórico); e `omniSomDaFigurinha: true` em
//    chat/getBase64FromMediaMessage devolve o som da figurinha em vez da imagem — as chaves do som não
//    saem da Evolution.
const raiz = process.argv[2] || '/evolution';
const proto = `${raiz}/node_modules/baileys/WAProto/index.js`;
const mensagens = `${raiz}/node_modules/baileys/lib/Utils/messages.js`;
const envio = `${raiz}/node_modules/baileys/lib/Socket/messages-send.js`;
const evolution = [`${raiz}/dist/main.js`, `${raiz}/dist/main.mjs`];

/** Troca `antes` (uma vez só no trecho) por `depois`. */
function trocar(texto, antes, depois, onde) {
  if (texto.split(antes).length !== 2) throw new Error(`Trecho diferente do esperado (${onde}); revise antes de aplicar`);
  return texto.replace(antes, () => depois);
}

// ---------------------------------------------------------------- 1. protobuf
let p = readFileSync(proto, 'utf8');
if (p.includes('audioStickerMessage')) throw new Error('WAProto já tem audioStickerMessage: patch aplicado duas vezes?');

// Message.audioStickerMessage = 134 (FutureProofMessage). Tag: 134 << 3 | 2 = 1074.
p = trocar(p, '        Message.prototype.lottieStickerMessage = null;\n', '        Message.prototype.lottieStickerMessage = null;\n        Message.prototype.audioStickerMessage = null;\n', 'Message.prototype');
p = trocar(
  p,
  '        Object.defineProperty(Message.prototype, "_lottieStickerMessage", {\n            get: $util.oneOfGetter($oneOfFields = ["lottieStickerMessage"]),\n            set: $util.oneOfSetter($oneOfFields)\n        });\n',
  '        Object.defineProperty(Message.prototype, "_lottieStickerMessage", {\n            get: $util.oneOfGetter($oneOfFields = ["lottieStickerMessage"]),\n            set: $util.oneOfSetter($oneOfFields)\n        });\n\n' +
    '        // Virtual OneOf for proto3 optional field\n        Object.defineProperty(Message.prototype, "_audioStickerMessage", {\n            get: $util.oneOfGetter($oneOfFields = ["audioStickerMessage"]),\n            set: $util.oneOfSetter($oneOfFields)\n        });\n',
  'Message oneof',
);
p = trocar(
  p,
  '                $root.proto.Message.FutureProofMessage.encode(m.lottieStickerMessage, w.uint32(594).fork()).ldelim();\n',
  '                $root.proto.Message.FutureProofMessage.encode(m.lottieStickerMessage, w.uint32(594).fork()).ldelim();\n' +
    '            if (m.audioStickerMessage != null && Object.hasOwnProperty.call(m, "audioStickerMessage"))\n                $root.proto.Message.FutureProofMessage.encode(m.audioStickerMessage, w.uint32(1074).fork()).ldelim();\n',
  'Message.encode',
);
p = trocar(
  p,
  '                        m.lottieStickerMessage = $root.proto.Message.FutureProofMessage.decode(r, r.uint32());\n                        break;\n                    }\n',
  '                        m.lottieStickerMessage = $root.proto.Message.FutureProofMessage.decode(r, r.uint32());\n                        break;\n                    }\n' +
    '                case 134: {\n                        m.audioStickerMessage = $root.proto.Message.FutureProofMessage.decode(r, r.uint32());\n                        break;\n                    }\n',
  'Message.decode',
);
p = trocar(
  p,
  '                m.lottieStickerMessage = $root.proto.Message.FutureProofMessage.fromObject(d.lottieStickerMessage);\n            }\n',
  '                m.lottieStickerMessage = $root.proto.Message.FutureProofMessage.fromObject(d.lottieStickerMessage);\n            }\n' +
    '            if (d.audioStickerMessage != null) {\n                if (typeof d.audioStickerMessage !== "object")\n                    throw TypeError(".proto.Message.audioStickerMessage: object expected");\n                m.audioStickerMessage = $root.proto.Message.FutureProofMessage.fromObject(d.audioStickerMessage);\n            }\n',
  'Message.fromObject',
);
p = trocar(
  p,
  '                    d._lottieStickerMessage = "lottieStickerMessage";\n            }\n',
  '                    d._lottieStickerMessage = "lottieStickerMessage";\n            }\n' +
    '            if (m.audioStickerMessage != null && m.hasOwnProperty("audioStickerMessage")) {\n                d.audioStickerMessage = $root.proto.Message.FutureProofMessage.toObject(m.audioStickerMessage, o);\n                if (o.oneofs)\n                    d._audioStickerMessage = "audioStickerMessage";\n            }\n',
  'Message.toObject',
);

// StickerMessage.audioMessage = 26 (AudioMessage). Tag: 26 << 3 | 2 = 210. Só dentro da classe StickerMessage.
const inicio = p.indexOf('            function StickerMessage(p) {');
const fim = p.indexOf('            StickerMessage.prototype.toJSON = function toJSON() {', inicio);
if (inicio < 0 || fim < 0 || p.indexOf('            function StickerMessage(p) {', inicio + 1) >= 0) throw new Error('StickerMessage não encontrado (ou mais de um)');
let s = p.slice(inicio, fim);
s = trocar(s, '            StickerMessage.prototype.mediaKeyDomain = null;\n', '            StickerMessage.prototype.mediaKeyDomain = null;\n            StickerMessage.prototype.audioMessage = null;\n', 'StickerMessage.prototype');
s = trocar(
  s,
  '            Object.defineProperty(StickerMessage.prototype, "_mediaKeyDomain", {\n                get: $util.oneOfGetter($oneOfFields = ["mediaKeyDomain"]),\n                set: $util.oneOfSetter($oneOfFields)\n            });\n',
  '            Object.defineProperty(StickerMessage.prototype, "_mediaKeyDomain", {\n                get: $util.oneOfGetter($oneOfFields = ["mediaKeyDomain"]),\n                set: $util.oneOfSetter($oneOfFields)\n            });\n\n' +
    '            // Virtual OneOf for proto3 optional field\n            Object.defineProperty(StickerMessage.prototype, "_audioMessage", {\n                get: $util.oneOfGetter($oneOfFields = ["audioMessage"]),\n                set: $util.oneOfSetter($oneOfFields)\n            });\n',
  'StickerMessage oneof',
);
s = trocar(
  s,
  '                    w.uint32(184).int32(m.mediaKeyDomain);\n                return w;\n',
  '                    w.uint32(184).int32(m.mediaKeyDomain);\n' +
    '                if (m.audioMessage != null && Object.hasOwnProperty.call(m, "audioMessage"))\n                    $root.proto.Message.AudioMessage.encode(m.audioMessage, w.uint32(210).fork()).ldelim();\n                return w;\n',
  'StickerMessage.encode',
);
s = trocar(
  s,
  '                            m.mediaKeyDomain = r.int32();\n                            break;\n                        }\n',
  '                            m.mediaKeyDomain = r.int32();\n                            break;\n                        }\n' +
    '                    case 26: {\n                            m.audioMessage = $root.proto.Message.AudioMessage.decode(r, r.uint32());\n                            break;\n                        }\n',
  'StickerMessage.decode',
);
s = trocar(
  s,
  '                return m;\n            };\n\n            StickerMessage.toObject = function toObject(m, o) {\n',
  '                if (d.audioMessage != null) {\n                    if (typeof d.audioMessage !== "object")\n                        throw TypeError(".proto.Message.StickerMessage.audioMessage: object expected");\n                    m.audioMessage = $root.proto.Message.AudioMessage.fromObject(d.audioMessage);\n                }\n' +
    '                return m;\n            };\n\n            StickerMessage.toObject = function toObject(m, o) {\n',
  'StickerMessage.fromObject',
);
if (!s.endsWith('                return d;\n            };\n\n')) throw new Error('Fim do StickerMessage.toObject diferente do esperado');
s =
  s.slice(0, -'                return d;\n            };\n\n'.length) +
  '                if (m.audioMessage != null && m.hasOwnProperty("audioMessage")) {\n                    d.audioMessage = $root.proto.Message.AudioMessage.toObject(m.audioMessage, o);\n                    if (o.oneofs)\n                        d._audioMessage = "audioMessage";\n                }\n' +
  '                return d;\n            };\n\n';
p = p.slice(0, inicio) + s + p.slice(fim);
writeFileSync(proto, p);
console.log('BAILEYS_PROTO_SOUND_STICKER');

// ---------------------------------------------------------------- 2. invólucro aberto
const m = readFileSync(mensagens, 'utf8');
writeFileSync(mensagens, trocar(m, '            message?.editedMessage);\n', '            message?.editedMessage ||\n            // figurinha com som (patch-figurinha-com-som do Omni)\n            message?.audioStickerMessage);\n', 'normalizeMessageContent'));
console.log('BAILEYS_NORMALIZE_SOUND_STICKER');

// ---------------------------------------------------------------- 3. mediatype do envio
const e = readFileSync(envio, 'utf8');
writeFileSync(envio, trocar(e, "        else if (message.stickerMessage) {\n            return 'sticker';\n", "        else if (message.stickerMessage || message.audioStickerMessage) {\n            return 'sticker';\n", 'getMediaType'));
console.log('BAILEYS_MEDIATYPE_SOUND_STICKER');

// ---------------------------------------------------------------- 4. Evolution
for (const arquivo of evolution) {
  let t = readFileSync(arquivo, 'utf8');
  if (t.includes('omniSomDaFigurinha')) throw new Error(`${basename(arquivo)} já tem o patch da figurinha com som`);
  // prepareMessage (webhook e o que fica guardado): como o documentWithCaptionMessage.
  const doc = /([\w$]+)\.message\.documentWithCaptionMessage&&\(\1\.messageType="documentMessage",\1\.message\.documentMessage=\1\.message\.documentWithCaptionMessage\.message\.documentMessage,delete \1\.message\.documentWithCaptionMessage\)/g;
  const achados = [...t.matchAll(doc)];
  if (achados.length !== 1) throw new Error(`prepareMessage diferente do esperado em ${basename(arquivo)} (${achados.length})`);
  const [trecho, i] = achados[0];
  t = trocar(
    t,
    trecho,
    `${trecho},${i}.message.audioStickerMessage?.message?.stickerMessage&&(${i}.messageType="stickerMessage",${i}.message.stickerMessage=${i}.message.audioStickerMessage.message.stickerMessage,${i}.contextInfo=this.deserializeMessageBuffers(${i}.message.stickerMessage.contextInfo),delete ${i}.message.audioStickerMessage)`,
    `prepareMessage ${basename(arquivo)}`,
  );
  // getBase64FromMediaMessage: abre o invólucro e, com omniSomDaFigurinha, devolve o som.
  const funcao = /async getBase64FromMediaMessage\(([\w$]+),[\w$]+=!1\)\{try\{/g;
  const f = [...t.matchAll(funcao)];
  if (f.length !== 1) throw new Error(`getBase64FromMediaMessage diferente do esperado em ${basename(arquivo)} (${f.length})`);
  const corpo = f[0][1];
  const de = f[0].index;
  const laco = /for\(let ([\w$]+) of ([\w$]+)\)([\w$]+)\.message\[\1\]&&\(\3\.message=\3\.message\[\1\]\.message\);/y;
  const pos = t.indexOf('for(let ', de);
  laco.lastIndex = pos;
  const l = laco.exec(t);
  if (!l || pos - de > 400) throw new Error(`Laço dos invólucros diferente do esperado em ${basename(arquivo)}`);
  const [original, d, lista, n] = l;
  const novo =
    `for(let ${d} of [...${lista},"audioStickerMessage"])${n}.message[${d}]&&(${n}.message=${n}.message[${d}].message);` +
    `if(${corpo}?.omniSomDaFigurinha===!0){let ${d}=${n}.message?.stickerMessage?.audioMessage;if(!${d})throw"Sticker has no sound";${n}.message={audioMessage:${d}}}`;
  t = t.slice(0, pos) + novo + t.slice(pos + original.length);
  writeFileSync(arquivo, t);
  console.log(`EVOLUTION_SOUND_STICKER ${basename(arquivo)}`);
}
