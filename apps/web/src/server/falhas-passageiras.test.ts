import { WhatsAppError } from "@omni/integrations/whatsapp";
import { describe, expect, it } from "vitest";

import { falhasPassageiras, foraDoArAgora, MARCA_PASSAGEIRA, respostaPassageira, TOLERANCIA_MS } from "./falhas-passageiras.ts";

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
});
