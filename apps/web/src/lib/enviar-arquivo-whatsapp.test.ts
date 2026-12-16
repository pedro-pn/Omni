import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MB } from "./arquivo-grande.ts";
import { enviarArquivo } from "./enviar-arquivo-whatsapp.ts";

/** Envio em partes: a internet cai, o servidor pede calma e o WhatsApp demora — e o arquivo sai uma vez só. */
type Pedido = { metodo: string; endereco: string };
const json = (status: number, corpo: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(corpo), { status, headers });
const rede = () => {
  throw new TypeError("Failed to fetch");
};

function servidor(o: { partes?: Array<() => Response>; fim: Array<() => Response> }) {
  const pedidos: Pedido[] = [];
  const partes = [...(o.partes ?? [])];
  const fim = [...o.fim];
  let recebidos = 0;
  vi.stubGlobal("fetch", async (endereco: string, init: RequestInit) => {
    pedidos.push({ metodo: init.method!, endereco });
    if (init.method === "DELETE") return json(200, { ok: true });
    if (endereco === "/api/whatsapp/arquivo-grande") return json(200, { id: "e1", parte: 8 * MB });
    if (init.method === "POST") return fim.shift()!();
    const falha = partes.shift();
    if (falha) return falha();
    expect(endereco).toBe(`/api/whatsapp/arquivo-grande/e1?inicio=${recebidos}`);
    recebidos += (init.body as Blob).size;
    return json(200, { recebidos });
  });
  return pedidos;
}
const arquivo = new File([new Uint8Array(17 * MB)], "obra.zip");
async function mandar(aoProgredir?: (pct: number) => void) {
  const r = enviarArquivo("c1", arquivo, "", aoProgredir).then(
    () => "saiu",
    (e: Error) => e.message,
  );
  await vi.runAllTimersAsync();
  return r;
}
const quantos = (pedidos: Pedido[], metodo: string) => pedidos.filter((p) => p.metodo === metodo).length;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("arquivo em partes", () => {
  it("sobe as partes, mostra a porcentagem e pergunta até o WhatsApp receber", async () => {
    const pct: number[] = [];
    const pedidos = servidor({ fim: [() => json(200, { enviando: true }), () => json(200, { enviando: true }), () => json(200, { modo: "real" })] });
    expect(await mandar((p) => pct.push(p))).toBe("saiu");
    expect(pct).toEqual([0, 47, 94, 100]);
    expect(quantos(pedidos, "PUT")).toBe(3);
    expect(quantos(pedidos, "POST")).toBe(4);
    expect(quantos(pedidos, "DELETE")).toBe(0);
  });

  it("queda da internet, limite de pedidos e servidor reiniciando não perdem o que já subiu", async () => {
    const pedidos = servidor({
      partes: [rede, () => json(429, { error: "muitas_requisicoes" }, { "retry-after": "7" }), () => json(503, { erro: "manutencao" })],
      fim: [rede, () => json(200, { modo: "real" })],
    });
    expect(await mandar()).toBe("saiu");
    expect(quantos(pedidos, "PUT")).toBe(6);
  });

  it("parte recusada de vez: diz o motivo e apaga o que subiu", async () => {
    const pedidos = servidor({ partes: [() => json(404, { erro: "Envio não encontrado. Mande o arquivo de novo." })], fim: [] });
    expect(await mandar()).toBe("Envio não encontrado. Mande o arquivo de novo.");
    expect(quantos(pedidos, "DELETE")).toBe(1);
  });

  it("o WhatsApp recusou: diz o motivo; sem confirmação, pede para conferir antes de mandar de novo", async () => {
    servidor({ fim: [() => json(200, { enviando: true }), () => json(400, { erro: "O arquivo não saiu." })] });
    expect(await mandar()).toBe("O arquivo não saiu.");
    servidor({ fim: [() => json(200, { enviando: true }), () => json(404, { erro: "Envio não encontrado." })] });
    expect(await mandar()).toMatch(/Confira na conversa se ele saiu/);
    servidor({ fim: Array(9).fill(rede) });
    expect(await mandar()).toMatch(/Confira na conversa se ele saiu/);
  });
});
