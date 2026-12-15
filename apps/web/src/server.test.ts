import { beforeEach, describe, expect, it, vi } from "vitest";

import { MARCA_CAUSA, MARCA_PASSAGEIRA, respostaPassageira } from "./server/falhas-passageiras.ts";

/** Entrada do servidor: o que um 5xx de uma rota registra e o que chega ao navegador. */
const { rota, registrar } = vi.hoisted(() => ({ rota: vi.fn<() => Response>(), registrar: vi.fn(async (_erro: unknown, _local: string) => undefined) }));
vi.mock("@tanstack/react-start/server", () => ({ createServerEntry: (e: unknown) => e, createStartHandler: () => async () => rota(), defaultStreamHandler: null }));
vi.mock("./server/erros.ts", async (original) => ({ ...(await original<typeof import("./server/erros.ts")>()), registrarErroDoWeb: registrar, capturarErrosDoProcesso: () => undefined }));

const { default: servidor } = await import("./server.ts");
const pedir = () => servidor.fetch(new Request("http://localhost/api/whatsapp/postar-status"));

describe("entrada do servidor: erro de uma rota", () => {
  beforeEach(() => registrar.mockClear());

  it("a causa que a rota informa vai para o erro do sistema e não sai para o navegador", async () => {
    rota.mockReturnValue(Response.json({ erro: "Tente de novo." }, { status: 502, headers: { [MARCA_CAUSA]: "WhatsApp 504 indisponivel" } }));
    const r = await pedir();
    expect(r.status).toBe(502);
    expect(r.headers.has(MARCA_CAUSA)).toBe(false);
    expect(await r.json()).toEqual({ erro: "Tente de novo." });
    expect(registrar).toHaveBeenCalledOnce();
    expect(registrar.mock.calls[0]![0]).toMatchObject({ name: "HTTP 502", message: "Resposta 502 (WhatsApp 504 indisponivel)" });
    expect(registrar.mock.calls[0]![1]).toBe("GET /api/whatsapp/postar-status");
  });

  it("sem causa, só o status; falha passageira não registra nem leva a marca", async () => {
    rota.mockReturnValue(new Response(null, { status: 502 }));
    await pedir();
    expect(registrar.mock.calls[0]![0]).toMatchObject({ message: "Resposta 502" });
    registrar.mockClear();
    rota.mockReturnValue(respostaPassageira("O WhatsApp está reconectando.", "json"));
    const r = await pedir();
    expect(r.status).toBe(503);
    expect(r.headers.has(MARCA_PASSAGEIRA)).toBe(false);
    expect(registrar).not.toHaveBeenCalled();
  });
});
