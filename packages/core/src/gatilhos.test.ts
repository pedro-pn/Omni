import { describe, expect, it } from "vitest";

import { avisoDoGatilho, chaveDoGatilho, enderecoDoGatilho, esperaDepoisDaFalha, roboDoGatilho, separarChaveDoEndereco } from "./gatilhos.ts";

describe("gatilhos de automação", () => {
  it("aceita só o webhook do Grok Bot, em https", () => {
    const certo = "https://api2.cursor.sh/automations/webhook/00000000-0000-4000-8000-000000000000";
    expect(enderecoDoGatilho(` ${certo} `)).toBe(certo);
    for (const ruim of [
      "http://api2.cursor.sh/x", "https://cursor.sh.exemplo.com/x", "https://falsocursor.sh/x", "https://127.0.0.1/x", "https://web:3000/x",
      "https://api2.cursor.sh:8443/x", "https://a:b@api2.cursor.sh/x", "javascript:alert(1)", "texto",
    ])
      expect(enderecoDoGatilho(ruim), ruim).toBeNull();
  });

  it("aceita a rotina do OpenBot e separa o token que vem no endereço", () => {
    const certo = "https://hooks.openbot.run/v1/webhooks/rota_de-teste";
    const token = "t".repeat(43);
    expect(enderecoDoGatilho(certo)).toBe(certo);
    expect(roboDoGatilho(certo)).toBe("OpenBot");
    expect(roboDoGatilho("https://api2.cursor.sh/x")).toBe("Grok");
    expect(separarChaveDoEndereco(` ${certo}/${token} `)).toEqual({ url: certo, chave: token });
    expect(separarChaveDoEndereco(certo)).toEqual({ url: certo, chave: null });
    // Com o token no endereço (ficaria à vista), outro caminho ou outro subdomínio: não.
    for (const ruim of [`${certo}/${token}`, `${certo}?t=1`, "https://hooks.openbot.run/", "https://openbot.run/v1/webhooks/x", "https://x.hooks.openbot.run/v1/webhooks/x"])
      expect(enderecoDoGatilho(ruim), ruim).toBeNull();
  });

  it("tira o cabeçalho colado junto com a chave", () => {
    expect(chaveDoGatilho("Authorization: Bearer chave-de-teste")).toBe("chave-de-teste");
    expect(chaveDoGatilho("bearer chave-de-teste")).toBe("chave-de-teste");
    expect(chaveDoGatilho(" chave-de-teste\n")).toBe("chave-de-teste");
    expect(chaveDoGatilho("chave\r\nX-Outro: 1")).toBeNull();
    expect(chaveDoGatilho("curta")).toBeNull();
  });

  it("o aviso leva só os ids, o link e a quantidade", () => {
    expect(avisoDoGatilho("aviso-1", "whatsapp.mensagem_nova", [{ id: "abc", mensagens: 2 }], "https://omni.exemplo.com", new Date("2026-12-23T12:00:00Z"))).toEqual({
      event_id: "aviso-1",
      evento: "whatsapp.mensagem_nova",
      enviado_em: "2026-12-23T12:00:00.000Z",
      conversas: [{ id: "abc", link: "https://omni.exemplo.com/?conversa=abc", mensagens_novas: 2 }],
    });
  });

  it("espera cada vez mais, até 30 min", () => {
    expect([1, 2, 3, 6, 50].map(esperaDepoisDaFalha)).toEqual([1, 2, 4, 30, 30]);
  });
});
