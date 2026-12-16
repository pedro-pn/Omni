import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MAX_ARQUIVO_WHATSAPP, MB, PARTE_DO_ARQUIVO } from "../lib/arquivo-grande.ts";
import { ErroParaTela } from "../lib/erros.ts";
import { criarEnviosGrandes, type DadosDoEnvio } from "./arquivos-grandes.ts";

/** Arquivo grande pelo WhatsApp: partes em ordem, conferidas, e o arquivo some depois de mandar. */
const fluxo = (b: Buffer) => new Blob([new Uint8Array(b)]).stream();

type Opcoes = Partial<Pick<Parameters<typeof criarEnviosGrandes>[0], "agora" | "conferir" | "livre" | "esperaDaSaidaMs">> & { antesDeEnviar?: () => Promise<void> };
const GB = 1024 * MB;
async function montar({ antesDeEnviar, ...o }: Opcoes = {}) {
  const pasta = await mkdtemp(join(tmpdir(), "omni-envios-teste-"));
  const enviados: Array<{ personId: string; chatId: string; nome: string; conteudo: Buffer; caminho: string; legenda: string }> = [];
  const envios = criarEnviosGrandes({
    pasta,
    conferir: async () => {},
    livre: async () => 100 * GB,
    ...o,
    enviar: async (personId, d) => {
      await antesDeEnviar?.();
      enviados.push({ personId, chatId: d.chatId, nome: d.nome, conteudo: readFileSync(d.caminho), caminho: d.caminho, legenda: d.legenda });
      return { modo: "real" };
    },
  });
  return { pasta, envios, enviados };
}
const dados = (tamanho: number): DadosDoEnvio => ({ chatId: "c1", nome: "obra.mp4", mimetype: "video/mp4", tamanho, legenda: "Visita" });

describe("arquivos grandes", () => {
  it("as partes em ordem viram o arquivo inteiro, que sai e some", async () => {
    const { pasta, envios, enviados } = await montar();
    const arquivo = Buffer.alloc(17 * MB + 5);
    for (let i = 0; i < arquivo.length; i += 4096) arquivo[i] = i % 251;
    const { id, parte } = await envios.iniciar("ana", dados(arquivo.length));
    expect(parte).toBe(PARTE_DO_ARQUIVO);
    // Concluir antes da hora: diz o que já chegou.
    await expect(envios.concluir("ana", id)).rejects.toMatchObject({ status: 409, recebidos: 0 });
    // Fora de ordem: 409 com o ponto certo para continuar.
    await expect(envios.receberParte("ana", id, 8 * MB, 8 * MB, fluxo(arquivo.subarray(8 * MB, 16 * MB)))).rejects.toMatchObject({ status: 409, recebidos: 0 });
    for (let i = 0; i < arquivo.length; i += parte) {
      const pedaco = arquivo.subarray(i, Math.min(arquivo.length, i + parte));
      expect(await envios.receberParte("ana", id, i, pedaco.length, fluxo(pedaco))).toEqual({ recebidos: i + pedaco.length });
    }
    // Outra pessoa não mexe no envio de ninguém.
    await expect(envios.concluir("bia", id)).rejects.toMatchObject({ status: 404 });
    expect(await envios.concluir("ana", id)).toEqual({ modo: "real" });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.conteudo.equals(arquivo)).toBe(true);
    expect(enviados[0]).toMatchObject({ personId: "ana", chatId: "c1", nome: "obra.mp4", legenda: "Visita" });
    expect(existsSync(enviados[0]!.caminho)).toBe(false);
    expect(await readdir(pasta)).toEqual([]);
    expect(envios.emAndamento).toBe(0);
    // A resposta se perdeu e a tela perguntou de novo: o mesmo resultado, sem mandar outra vez.
    expect(await envios.concluir("ana", id)).toEqual({ modo: "real" });
    expect(enviados).toHaveLength(1);
    await expect(envios.concluir("bia", id)).rejects.toMatchObject({ status: 404 });
  });

  async function tudoNoServidor(envios: ReturnType<typeof criarEnviosGrandes>) {
    const { id } = await envios.iniciar("ana", dados(17 * MB));
    for (let i = 0; i < 17 * MB; i += 8 * MB) {
      const tamanho = Math.min(8 * MB, 17 * MB - i);
      await envios.receberParte("ana", id, i, tamanho, fluxo(Buffer.alloc(tamanho, 1)));
    }
    return id;
  }

  it("envio demorado: responde que ainda está saindo, e perguntar de novo espera o mesmo envio", async () => {
    let soltar = () => {};
    const { pasta, envios, enviados } = await montar({ esperaDaSaidaMs: 20, antesDeEnviar: () => new Promise<void>((ok) => (soltar = ok)) });
    const id = await tudoNoServidor(envios);
    expect(await envios.concluir("ana", id)).toEqual({ enviando: true });
    expect(await envios.concluir("ana", id)).toEqual({ enviando: true });
    // Saindo: desistir não apaga o arquivo no meio, e ele ainda conta nos que estão em andamento.
    await envios.cancelar("ana", id);
    expect(envios.emAndamento).toBe(1);
    soltar();
    expect(await envios.concluir("ana", id)).toEqual({ modo: "real" });
    expect(enviados).toHaveLength(1);
    expect(envios.emAndamento).toBe(0);
    expect(await readdir(pasta)).toEqual([]);
  });

  it("envio que falha depois da primeira resposta: quem pergunta de novo recebe o erro, e o arquivo some", async () => {
    let falhar = (_: Error) => {};
    const { pasta, envios } = await montar({ esperaDaSaidaMs: 20, antesDeEnviar: () => new Promise<void>((_ok, erro) => (falhar = erro)) });
    const id = await tudoNoServidor(envios);
    expect(await envios.concluir("ana", id)).toEqual({ enviando: true });
    falhar(new ErroParaTela("O arquivo não saiu."));
    await expect(envios.concluir("ana", id)).rejects.toThrow("O arquivo não saiu.");
    expect(await readdir(pasta)).toEqual([]);
  });

  it("até 2 GB, em partes de 16 MB; só com espaço em disco para o arquivo, a cópia cifrada e a reserva", async () => {
    let livre = 9 * GB;
    const { envios } = await montar({ livre: async () => livre });
    const { id, parte } = await envios.iniciar("ana", dados(MAX_ARQUIVO_WHATSAPP));
    expect(parte).toBe(2 * PARTE_DO_ARQUIVO);
    const pedaco = Buffer.alloc(parte, 3);
    expect(await envios.receberParte("ana", id, 0, parte, fluxo(pedaco))).toEqual({ recebidos: parte });
    // O primeiro ainda vai ocupar quase 4 GB: com os mesmos 9 GB livres, o segundo não cabe.
    await expect(envios.iniciar("bia", dados(MAX_ARQUIVO_WHATSAPP))).rejects.toMatchObject({ status: 507 });
    livre = 13 * GB;
    await envios.iniciar("bia", dados(MAX_ARQUIVO_WHATSAPP));
    livre = 100 * GB;
    for (const quem of ["caio", "duda"]) await envios.iniciar(quem, dados(MAX_ARQUIVO_WHATSAPP));
    // 8 GB em andamento, de todos: o quinto espera.
    await expect(envios.iniciar("eva", dados(20 * MB))).rejects.toMatchObject({ status: 429 });
  });

  it("parte maior ou menor que o anunciado não entra e pode ser mandada de novo", async () => {
    const { envios } = await montar();
    const { id } = await envios.iniciar("ana", dados(20 * MB));
    const certa = Buffer.alloc(8 * MB, 1);
    await envios.receberParte("ana", id, 0, certa.length, fluxo(certa));
    await expect(envios.receberParte("ana", id, 8 * MB, 1000, fluxo(Buffer.alloc(2000, 2)))).rejects.toMatchObject({ status: 400, recebidos: 8 * MB });
    await expect(envios.receberParte("ana", id, 8 * MB, 3000, fluxo(Buffer.alloc(2000, 2)))).rejects.toMatchObject({ status: 400, recebidos: 8 * MB });
    // Parte maior que 8 MB ou passando do fim do arquivo: recusada antes de ler.
    await expect(envios.receberParte("ana", id, 8 * MB, 9 * MB, fluxo(Buffer.alloc(1)))).rejects.toMatchObject({ status: 400 });
    await expect(envios.receberParte("ana", id, 16 * MB, 8 * MB, fluxo(Buffer.alloc(1)))).rejects.toMatchObject({ status: 409 });
    expect(await envios.receberParte("ana", id, 8 * MB, certa.length, fluxo(certa))).toEqual({ recebidos: 16 * MB });
  });

  it("tamanho fora da faixa, conversa recusada, mais de 3 por pessoa e envio parado somem", async () => {
    let agora = 1_000_000;
    const { pasta, envios } = await montar({
      agora: () => agora,
      conferir: async (_p, chatId) => {
        if (chatId === "proibida") throw new ErroParaTela("Conversa não encontrada.");
      },
    });
    await expect(envios.iniciar("ana", dados(16 * MB))).rejects.toMatchObject({ status: 413 });
    await expect(envios.iniciar("ana", dados(MAX_ARQUIVO_WHATSAPP + 1))).rejects.toMatchObject({ status: 413 });
    await expect(envios.iniciar("ana", { ...dados(20 * MB), chatId: "proibida" })).rejects.toThrow("Conversa não encontrada.");
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await envios.iniciar("ana", dados(20 * MB))).id);
    await expect(envios.iniciar("ana", dados(20 * MB))).rejects.toMatchObject({ status: 429 });
    await envios.cancelar("ana", ids[0]!);
    expect(envios.emAndamento).toBe(2);
    agora += 31 * 60_000;
    await envios.limparParados();
    expect(envios.emAndamento).toBe(0);
    expect(await readdir(pasta)).toEqual([]);
  });

  it("o que ficou de um web que parou no meio é apagado no primeiro envio", async () => {
    const { pasta, envios } = await montar();
    writeFileSync(join(pasta, "sobra"), "x");
    await envios.iniciar("ana", dados(20 * MB));
    expect((await readdir(pasta)).includes("sobra")).toBe(false);
  });
});
