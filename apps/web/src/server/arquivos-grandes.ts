import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, rm, stat, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { ErroParaTela } from "../lib/erros.ts";
import { MAX_ARQUIVO_DIRETO, MAX_ARQUIVO_WHATSAPP, PARTE_DO_ARQUIVO } from "../lib/arquivo-grande.ts";

/**
 * Arquivo grande pelo WhatsApp (02/12/2026; acima de 16 MB e até 500 MB): o navegador manda o
 * arquivo em partes de 8 MB, em ordem, e o servidor junta numa pasta temporária (nada de arquivo
 * inteiro na memória nem pedido de vários minutos). Com tudo recebido, `concluir` manda pela ponte e
 * apaga o arquivo. Só quem começou continua o envio; parado por 30 min, some. Uma instância do web.
 */
export type DadosDoEnvio = { chatId: string; nome: string; mimetype: string; tamanho: number; legenda: string };
type Envio = DadosDoEnvio & { id: string; personId: string; caminho: string; recebidos: number; ocupado: boolean; mexidoEm: number };

export class ErroDoEnvio extends ErroParaTela {
  constructor(
    mensagem: string,
    readonly status: number,
    readonly recebidos?: number,
  ) {
    super(mensagem);
  }
}

const PARADO_MS = 30 * 60_000;
const POR_PESSOA = 3;
/** Soma dos envios em andamento (disco do contêiner do web). */
const EM_ANDAMENTO_MAX = 4 * 1024 * 1024 * 1024;

export function criarEnviosGrandes(o: {
  pasta: string;
  /** Confere, antes de subir, que a pessoa pode mandar arquivo nesta conversa (lança ErroParaTela). */
  conferir: (personId: string, chatId: string) => Promise<void>;
  /** Manda o arquivo pronto (registro do envio e saída pela ponte). */
  enviar: (personId: string, dados: DadosDoEnvio & { caminho: string }) => Promise<{ modo: "ensaio" | "real" }>;
  agora?: () => number;
}) {
  const envios = new Map<string, Envio>();
  const agora = o.agora ?? Date.now;
  let pastaPronta: Promise<void> | null = null;
  const prepararPasta = () =>
    (pastaPronta ??= (async () => {
      await mkdir(o.pasta, { recursive: true, mode: 0o700 });
      // O que ficou de um web que parou no meio não tem mais dono.
      for (const f of await readdir(o.pasta)) await rm(join(o.pasta, f), { force: true });
    })());

  const remover = async (e: Envio) => {
    envios.delete(e.id);
    await rm(e.caminho, { force: true });
  };
  const limparParados = async () => {
    const limite = agora() - PARADO_MS;
    for (const e of [...envios.values()]) if (!e.ocupado && e.mexidoEm < limite) await remover(e);
  };
  const doDono = (personId: string, id: string) => {
    const e = envios.get(id);
    if (!e || e.personId !== personId) throw new ErroDoEnvio("Envio não encontrado. Mande o arquivo de novo.", 404);
    if (e.ocupado) throw new ErroDoEnvio("Este arquivo já está sendo enviado.", 409, e.recebidos);
    return e;
  };

  return {
    async iniciar(personId: string, d: DadosDoEnvio): Promise<{ id: string; parte: number }> {
      if (!Number.isInteger(d.tamanho) || d.tamanho <= MAX_ARQUIVO_DIRETO || d.tamanho > MAX_ARQUIVO_WHATSAPP) {
        throw new ErroDoEnvio("Arquivo grande demais (até 500 MB).", 413);
      }
      await prepararPasta();
      await limparParados();
      const meus = [...envios.values()].filter((e) => e.personId === personId);
      const emAndamento = [...envios.values()].reduce((s, e) => s + e.tamanho, 0);
      if (meus.length >= POR_PESSOA || emAndamento + d.tamanho > EM_ANDAMENTO_MAX) {
        throw new ErroDoEnvio("Muitos arquivos grandes sendo enviados agora. Espere terminar e tente de novo.", 429);
      }
      await o.conferir(personId, d.chatId);
      const id = randomUUID();
      const caminho = join(o.pasta, id);
      await (await open(caminho, "wx", 0o600)).close();
      envios.set(id, { ...d, id, personId, caminho, recebidos: 0, ocupado: false, mexidoEm: agora() });
      return { id, parte: PARTE_DO_ARQUIVO };
    },

    /** Uma parte, a partir de `inicio` (tem de ser o que o servidor já recebeu; senão, 409 com o certo). */
    async receberParte(personId: string, id: string, inicio: number, tamanhoDaParte: number, corpo: ReadableStream<Uint8Array> | null): Promise<{ recebidos: number }> {
      const e = doDono(personId, id);
      if (inicio !== e.recebidos) throw new ErroDoEnvio("Parte fora de ordem.", 409, e.recebidos);
      if (!corpo || !Number.isInteger(tamanhoDaParte) || tamanhoDaParte < 1 || tamanhoDaParte > PARTE_DO_ARQUIVO || inicio + tamanhoDaParte > e.tamanho) {
        throw new ErroDoEnvio("Parte inválida.", 400, e.recebidos);
      }
      e.ocupado = true;
      let contados = 0;
      try {
        const contar = new Transform({
          transform(pedaco: Buffer, _c, feito) {
            contados += pedaco.length;
            feito(contados > tamanhoDaParte ? new Error("parte maior que o anunciado") : null, pedaco);
          },
        });
        await pipeline(Readable.fromWeb(corpo as import("node:stream/web").ReadableStream<Uint8Array>), contar, createWriteStream(e.caminho, { flags: "r+", start: inicio }));
        if (contados !== tamanhoDaParte) throw new Error("parte incompleta");
        e.recebidos = inicio + contados;
        return { recebidos: e.recebidos };
      } catch {
        // Volta ao que estava inteiro: a parte pode ser mandada de novo.
        await truncate(e.caminho, inicio).catch(() => {});
        throw new ErroDoEnvio("A parte do arquivo não chegou inteira. Tente de novo.", 400, e.recebidos);
      } finally {
        e.ocupado = false;
        e.mexidoEm = agora();
      }
    },

    /** Tudo recebido: manda e apaga (deu certo ou não; o arquivo não fica no Omni). */
    async concluir(personId: string, id: string): Promise<{ modo: "ensaio" | "real" }> {
      const e = doDono(personId, id);
      if (e.recebidos !== e.tamanho || (await stat(e.caminho)).size !== e.tamanho) throw new ErroDoEnvio("O arquivo ainda não chegou inteiro.", 409, e.recebidos);
      e.ocupado = true;
      try {
        return await o.enviar(personId, { chatId: e.chatId, nome: e.nome, mimetype: e.mimetype, tamanho: e.tamanho, legenda: e.legenda, caminho: e.caminho });
      } finally {
        await remover(e);
      }
    },

    async cancelar(personId: string, id: string): Promise<void> {
      const e = envios.get(id);
      if (e && e.personId === personId && !e.ocupado) await remover(e);
    },

    /** Para os testes e o relógio do servidor. */
    limparParados,
    get emAndamento() {
      return envios.size;
    },
  };
}

export type EnviosGrandes = ReturnType<typeof criarEnviosGrandes>;

let unico: EnviosGrandes | null = null;
export async function getEnviosGrandes(): Promise<EnviosGrandes> {
  if (unico) return unico;
  const { conferirConversaParaArquivo, enviarArquivoGrande } = await import("./whatsapp-envio.ts");
  unico = criarEnviosGrandes({
    pasta: join(tmpdir(), "omni-envios-grandes"),
    conferir: conferirConversaParaArquivo,
    enviar: (personId, d) => enviarArquivoGrande(personId, d.chatId, d.legenda, d),
  });
  setInterval(() => void unico?.limparParados(), 5 * 60_000).unref();
  return unico;
}
