import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Arquivo grande sem encher a memória (16/12/2026, arquivos de até 2 GB). No rc.9 o arquivo é lido do
// disco em fluxo, mas mesmo assim ia quase todo para a memória, em dois lugares:
//
// 1. `encryptedStream` escrevia o arquivo cifrado sem esperar o disco (`write` sem olhar o retorno): o
//    que o disco ainda não gravou ficava na memória. E devolvia o caminho sem esperar a gravação
//    terminar: o envio começava a ler um arquivo incompleto.
// 2. `getWAUploadToServer` mandava pelo `fetch` (undici), que guarda o corpo que a rede ainda não levou.
//
// Medido com a Evolution em 768 MB (o mem_limit dela): 2 GB derrubavam o processo por falta de memória
// — e, com ele, o WhatsApp de todos os números — e 500 MB encostavam no teto. O Baileys 7.2 corrigiu os
// dois (espera o `drain` e o `finish`; envia por `https` com Content-Length, "avoids undici buffering
// bug"); aqui é a mesma correção no rc.9, mais o erro do disco (cheio, por exemplo), que vira erro do
// envio em vez de um evento sem ninguém ouvindo. Com proxy do undici (o Omni não usa), segue no `fetch`.
//
// Depois do patch-reenvio-pedido, que mexe no mesmo arquivo: o hash é o do arquivo já com ele.
const raiz = process.argv[2] || '/evolution/node_modules/baileys/lib';
const arquivo = `${raiz}/Utils/messages-media.js`;
let source = readFileSync(arquivo, 'utf8');
if (createHash('sha256').update(source).digest('hex') !== '75deb8c8c05cfd1866d84e092377cd8b7631722e66ee7bf1cc6d62c4726f4d39') {
  throw new Error('Unexpected Baileys source (Utils/messages-media.js); review before applying the media streaming fix');
}

for (const [antes, depois] of [
  [
    `    const onChunk = (buff) => {
        sha256Enc.update(buff);
        hmac.update(buff);
        encFileWriteStream.write(buff);
    };
`,
    `    // Omni: espera o disco, para o arquivo não se acumular na memória (patch-midia-em-fluxo)
    encFileWriteStream.on('error', () => { });
    const gravar = async (buff) => {
        if (encFileWriteStream.errored) {
            throw encFileWriteStream.errored;
        }
        if (!encFileWriteStream.write(buff)) {
            await once(encFileWriteStream, 'drain');
        }
    };
    const onChunk = async (buff) => {
        sha256Enc.update(buff);
        hmac.update(buff);
        await gravar(buff);
    };
`,
  ],
  ['            onChunk(aes.update(data));\n', '            await onChunk(aes.update(data));\n'],
  ['        onChunk(aes.final());\n', '        await onChunk(aes.final());\n'],
  [
    `        encFileWriteStream.write(mac);
        encFileWriteStream.end();
        originalFileStream?.end?.();
        stream.destroy();
`,
    `        await gravar(mac);
        // Omni: só devolve com os arquivos inteiros no disco (patch-midia-em-fluxo)
        const gravados = [encFileWriteStream, originalFileStream].filter(Boolean).map((s) => once(s, 'finish'));
        encFileWriteStream.end();
        originalFileStream?.end?.();
        stream.destroy();
        await Promise.all(gravados);
`,
  ],
  [
    'export const getWAUploadToServer = (',
    `// Omni: envio por https, com Content-Length e no ritmo da rede; devolve o que o código do fetch usa (patch-midia-em-fluxo)
const OMNI_ENVIO_PARADO_MS = 5 * 60000;
const omniEnviarPorHttps = async (url, { method, headers, body: filePath, signal }) => {
    const { size } = await fs.stat(filePath);
    const { request } = await import('https');
    return new Promise((resolve, reject) => {
        const req = request(url, { method, headers: { ...headers, 'Content-Length': size }, signal, timeout: OMNI_ENVIO_PARADO_MS }, (res) => {
            let texto = '';
            res.setEncoding('utf8');
            res.on('data', (parte) => {
                texto += parte;
            });
            res.on('end', () => resolve({ json: async () => JSON.parse(texto) }));
            res.on('error', reject);
        });
        const leitura = createReadStream(filePath);
        leitura.on('error', (erro) => req.destroy(erro));
        req.on('timeout', () => req.destroy(new Error('Upload timeout')));
        req.on('error', reject);
        req.on('close', () => leitura.destroy());
        leitura.pipe(req);
    });
};
export const getWAUploadToServer = (`,
  ],
  [
    `                const stream = createReadStream(filePath);
                const response = await fetch(url, {
                    dispatcher: fetchAgent,
                    method: 'POST',
                    body: stream,
`,
    `                const comProxy = typeof fetchAgent?.dispatch === 'function';
                const response = await (comProxy ? fetch : omniEnviarPorHttps)(url, {
                    dispatcher: fetchAgent,
                    method: 'POST',
                    body: comProxy ? createReadStream(filePath) : filePath,
`,
  ],
]) {
  if (source.split(antes).length !== 2) throw new Error(`Ambiguous or missing media snippet: ${antes.slice(0, 60)}`);
  source = source.replace(antes, () => depois);
}
writeFileSync(arquivo, source);
console.log('BAILEYS_MEDIA_STREAMING_FIXED');
