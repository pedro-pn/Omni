import { afterEach, describe, expect, it, vi } from "vitest";

import { ErroForaDoAr } from "./erro-de-rota.ts";
import { pedirAoOmni } from "./pedir-ao-omni.ts";

const responder = (f: () => Response) => vi.stubGlobal("fetch", async () => f());
const falha = () => pedirAoOmni("/api/x", { method: "POST" }, "Não deu.").then(() => null, (e: Error) => e);
afterEach(() => vi.unstubAllGlobals());

describe("pedido da tela a uma rota do Omni", () => {
  it("devolve o JSON; resposta vazia (204) é um objeto vazio", async () => {
    responder(() => Response.json({ fundo: "a" }));
    expect(await pedirAoOmni<{ fundo: string }>("/api/x", {}, "Não deu.")).toEqual({ fundo: "a" });
    responder(() => new Response(null, { status: 204 }));
    expect(await pedirAoOmni("/api/x", {}, "Não deu.")).toEqual({});
  });

  it("mostra a mensagem da rota: `erro`, `mensagem` (limite de pedidos) ou o texto puro", async () => {
    responder(() => Response.json({ erro: "Arquivo vazio." }, { status: 400 }));
    expect((await falha())?.message).toBe("Arquivo vazio.");
    responder(() => Response.json({ error: "muitas_requisicoes", mensagem: "Muitas requisições seguidas." }, { status: 429 }));
    expect((await falha())?.message).toBe("Muitas requisições seguidas.");
    responder(() => new Response("Só quem anexou pode apagar este arquivo.", { status: 403 }));
    expect((await falha())?.message).toBe("Só quem anexou pode apagar este arquivo.");
  });

  it("manutenção e sem conexão viram uma frase, nunca o código nem o HTML", async () => {
    responder(() => new Response('{"erro":"manutencao","mensagem":"O Omni está em manutenção."}', { status: 503 }));
    expect(await falha()).toMatchObject({ tipo: "manutencao", message: "O Omni está sendo atualizado. Tente de novo em instantes." });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const e = await falha();
    expect(e).toBeInstanceOf(ErroForaDoAr);
    expect(e?.message).toBe("Sem conexão com o Omni. Confira a internet e tente de novo.");
    responder(() => new Response("<html><body>413</body></html>", { status: 413 }));
    expect((await falha())?.message).toBe("Não deu.");
  });
});
