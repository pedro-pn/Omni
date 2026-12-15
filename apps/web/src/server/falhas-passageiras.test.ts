import { WhatsAppError } from "@omni/integrations/whatsapp";
import { describe, expect, it } from "vitest";

import { causaDoWhatsApp, falhasPassageiras, foraDoArAgora, linhaReconectando, MARCA_PASSAGEIRA, respostaPassageira, TOLERANCIA_MS } from "./falhas-passageiras.ts";

describe("falha passageira de outro sistema numa rota", () => {
  it("a Evolution reiniciando no deploy (segundos) não vira erro", () => {
    let t = 0;
    const f = falhasPassageiras(() => t);
    const rota = "GET /api/whatsapp/midia/:id";
    // Rajada das telas abertas enquanto a Evolution sobe.
    for (let i = 0; i < 20; i += 1) expect(f.falhou(rota)).toBe(false);
    t += 15_000;
    expect(f.falhou(rota)).toBe(false);
    f.ok(rota);
    expect(f.pendentes()).toBe(false);
  });

  it("fora do ar de verdade: vira erro passada a tolerância sem resposta boa", () => {
    let t = 0;
    const f = falhasPassageiras(() => t);
    const rota = "GET /api/whatsapp/midia/:id";
    expect(f.falhou(rota)).toBe(false);
    t += TOLERANCIA_MS;
    expect(f.falhou(rota)).toBe(false);
    t += 1;
    expect(f.falhou(rota)).toBe(true);
    // Uma resposta boa recomeça a contagem.
    f.ok(rota);
    expect(f.falhou(rota)).toBe(false);
  });

  it("cada rota conta à parte", () => {
    let t = 0;
    const f = falhasPassageiras(() => t);
    f.falhou("GET /api/whatsapp/midia/:id");
    t += TOLERANCIA_MS + 1;
    expect(f.falhou("GET /api/whatsapp/historico/:id/:id")).toBe(false);
    expect(f.falhou("GET /api/whatsapp/midia/:id")).toBe(true);
  });

  it("só a conexão recusada é passageira; sem resposta no prazo ou erro da Evolution é defeito", () => {
    expect(foraDoArAgora(new WhatsAppError("Evolution fora do ar", 503, "indisponivel"))).toBe(true);
    expect(foraDoArAgora(new WhatsAppError("Evolution sem resposta no prazo", 504, "indisponivel"))).toBe(false);
    expect(foraDoArAgora(new WhatsAppError("Evolution respondeu 500 em chat/getBase64FromMediaMessage", 500))).toBe(false);
    expect(foraDoArAgora(new WhatsAppError("Resposta inesperada da Evolution", 502))).toBe(false);
    expect(foraDoArAgora(new Error("fetch failed"))).toBe(false);
  });

  it("resposta: 503 com Retry-After e a marca interna", async () => {
    const r = respostaPassageira("Não foi possível buscar o arquivo agora.");
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("10");
    expect(r.headers.get(MARCA_PASSAGEIRA)).toBe("1");
    expect(await r.text()).toBe("Não foi possível buscar o arquivo agora.");
    expect(respostaPassageira("", "vazio").body).toBeNull();
  });

  it("número reconectando: só o 409 da ponte que diz que a linha caiu", () => {
    expect(linhaReconectando(new WhatsAppError("Ponte de ações respondeu 409", 409, "linha_indisponivel"))).toBe(true);
    expect(linhaReconectando(new WhatsAppError("Ponte de ações respondeu 409", 409, "colecao_fora_de_sincronia"))).toBe(false);
    expect(linhaReconectando(new WhatsAppError("Ponte de ações respondeu 502", 502, "falhou"))).toBe(false);
  });

  it("resposta em JSON, para a tela que lê o erro do corpo", async () => {
    const r = respostaPassageira("O WhatsApp está reconectando.", "json");
    expect(r.status).toBe(503);
    expect(r.headers.get(MARCA_PASSAGEIRA)).toBe("1");
    expect(await r.json()).toEqual({ erro: "O WhatsApp está reconectando." });
  });

  it("causa do 5xx: só o status e o código, em texto que cabe num cabeçalho", () => {
    expect(causaDoWhatsApp(new WhatsAppError("Ponte de ações sem resposta no prazo", 504, "indisponivel"))).toBe("WhatsApp 504 indisponivel");
    expect(causaDoWhatsApp(new WhatsAppError("Resposta inesperada da ponte", 502))).toBe("WhatsApp 502");
    const r = new Headers({ x: causaDoWhatsApp(new WhatsAppError("x", 502, `fal\r\nhou ✓ ${"a".repeat(200)}`)) });
    expect(r.get("x")!.length).toBeLessThanOrEqual(80);
  });
});
