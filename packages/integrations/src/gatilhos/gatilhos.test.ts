import { describe, expect, it, vi } from "vitest";

import { chamarGatilho, cifrarChaveDoGatilho, decifrarChaveDoGatilho } from "./index.ts";

const MESTRA = "ab".repeat(32);

describe("gatilhos de automação", () => {
  it("a chave abre só com o mesmo gatilho e a mesma chave mestra", () => {
    const c = cifrarChaveDoGatilho("chave-de-teste", MESTRA, "a");
    expect(c.includes("chave-de-teste")).toBe(false);
    expect(decifrarChaveDoGatilho(c, MESTRA, "a")).toBe("chave-de-teste");
    expect(() => decifrarChaveDoGatilho(c, MESTRA, "b")).toThrow();
    expect(() => decifrarChaveDoGatilho(c, "cd".repeat(32), "a")).toThrow();
  });

  it("manda o POST com a chave, sem seguir redirecionamento, e traduz a resposta", async () => {
    const buscar = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    expect(await chamarGatilho("https://api2.cursor.sh/x", "k", { a: 1 }, buscar)).toEqual({ ok: true });
    expect(buscar.mock.calls[0]![1]).toMatchObject({ method: "POST", redirect: "manual", body: '{"a":1}', headers: { Authorization: "Bearer k" } });
    expect(await chamarGatilho("https://api2.cursor.sh/x", "k", {}, async () => new Response("segredo", { status: 401 }))).toMatchObject({ ok: false, erro: expect.stringContaining("chave") });
    expect(await chamarGatilho("https://api2.cursor.sh/x", "k", {}, async () => new Response(null, { status: 302 }))).toMatchObject({ ok: false });
    expect(await chamarGatilho("https://api2.cursor.sh/x", "k", {}, async () => Promise.reject(new Error("rede")))).toEqual({ ok: false, erro: "O Grok não respondeu." });
    const openbot = "https://hooks.openbot.run/v1/webhooks/x";
    expect(await chamarGatilho(openbot, "k", {}, async () => new Response(null, { status: 503 }))).toMatchObject({ ok: false, erro: expect.stringContaining("OpenBot está desligado") });
    expect(await chamarGatilho(openbot, "k", {}, async () => new Response(null, { status: 401 }))).toMatchObject({ ok: false, erro: expect.stringContaining("O OpenBot recusou a chave") });
  });
});
