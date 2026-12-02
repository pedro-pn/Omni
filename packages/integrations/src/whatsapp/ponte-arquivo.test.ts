import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { PonteDeAcoes } from "./ponte-acoes.ts";
import { WhatsAppError } from "./tipos.ts";

/** Arquivo grande pela ponte (02/12/2026): em fluxo, com os dados no cabeçalho. */
const TOKEN = "t".repeat(40);
let servidor: Server | null = null;
afterEach(() => servidor?.close());

async function ponteFalsa(responder: (req: IncomingMessage, corpo: Buffer) => [number, unknown]) {
  servidor = createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(p as Buffer);
    const [status, corpo] = responder(req, Buffer.concat(partes));
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(corpo));
  });
  await new Promise<void>((ok) => servidor!.listen(0, "127.0.0.1", ok));
  return new PonteDeAcoes({ url: `http://127.0.0.1:${(servidor!.address() as AddressInfo).port}/`, token: TOKEN });
}

describe("ponte: arquivo grande", () => {
  it("manda o corpo em fluxo, os dados em X-Omni-Envio e lê a resposta", async () => {
    const arquivo = Buffer.alloc(2 * 1024 * 1024 + 3, 7);
    let visto: { url?: string; auth?: string; tamanho?: string; dados?: unknown; igual?: boolean } = {};
    const ponte = await ponteFalsa((req, corpo) => {
      visto = {
        url: req.url,
        auth: req.headers.authorization,
        tamanho: req.headers["content-length"],
        dados: JSON.parse(Buffer.from(String(req.headers["x-omni-envio"]), "base64url").toString("utf8")),
        igual: corpo.equals(arquivo),
      };
      return [200, { id: "DOC1", jid: "5547900000011@s.whatsapp.net" }];
    });
    const r = await ponte.enviarArquivo("5547900000001", "5547900000011@s.whatsapp.net", {
      corpo: Readable.from([arquivo.subarray(0, 1000), arquivo.subarray(1000)]),
      tamanho: arquivo.length,
      mimetype: "application/pdf",
      nome: "relatorio.pdf",
      legenda: "Segue",
      expiracao: 86400,
    });
    expect(r).toEqual({ id: "DOC1", jid: "5547900000011@s.whatsapp.net" });
    expect(visto).toEqual({
      url: "/v1/arquivo",
      auth: `Bearer ${TOKEN}`,
      tamanho: String(arquivo.length),
      dados: { telefone: "5547900000001", jid: "5547900000011@s.whatsapp.net", tamanho: arquivo.length, mimetype: "application/pdf", nome: "relatorio.pdf", legenda: "Segue", expiracao: 86400 },
      igual: true,
    });
  });

  it("erro da ponte vira WhatsAppError com o código; ponte fora do ar, 503", async () => {
    const ponte = await ponteFalsa(() => [409, { erro: "linha_indisponivel" }]);
    const envio = () => ponte.enviarArquivo("5547900000001", "5547900000011@s.whatsapp.net", { corpo: Readable.from([Buffer.from("abc")]), tamanho: 3, mimetype: "text/plain", nome: "a.txt" });
    await expect(envio()).rejects.toMatchObject({ status: 409, code: "linha_indisponivel" });
    servidor!.close();
    servidor = null;
    await expect(envio()).rejects.toBeInstanceOf(WhatsAppError);
    await expect(envio()).rejects.toMatchObject({ status: 503 });
  });
});
