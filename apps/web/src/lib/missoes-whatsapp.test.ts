import { describe, expect, it } from "vitest";

import type { ConversaResumo } from "./conversas-fns.ts";
import { eConversaPrivada, grupoDeCadaMissao, porAtividade } from "./missoes-whatsapp.ts";

const grupo = (id: string, missoes: string[], ultimaEm: string | null, podeResponder = true): ConversaResumo =>
  ({ id, jid: `${id}@g.us`, grupo: true, missoes: missoes.map((m) => ({ id: m, titulo: m })), ultimaEm, podeResponder }) as unknown as ConversaResumo;

describe("missões dentro do WhatsApp", () => {
  it("o grupo de cada missão: o meu antes do de outro número; entre os meus, o mais recente", () => {
    const deOutro = grupo("g-outro", ["m1"], "2026-11-30T12:00:00Z", false);
    const meuVelho = grupo("g-velho", ["m1"], "2026-11-29T12:00:00Z");
    const meuNovo = grupo("g-novo", ["m1"], "2026-11-30T09:00:00Z");
    const g = grupoDeCadaMissao([deOutro, meuVelho, meuNovo, grupo("g2", ["m2"], null)]);
    expect(g.get("m1")?.id).toBe("g-novo");
    expect(g.get("m2")?.id).toBe("g2");
    expect(grupoDeCadaMissao([deOutro]).get("m1")?.id).toBe("g-outro");
  });

  it("conversa ligada a missão sai de Conversas; a ordem das missões é a da última mensagem do grupo", () => {
    expect(eConversaPrivada(grupo("g", ["m1"], null))).toBe(false);
    expect(eConversaPrivada(grupo("p", [], null))).toBe(true);
    const grupos = grupoDeCadaMissao([grupo("a", ["m1"], "2026-11-28T10:00:00Z"), grupo("b", ["m3"], "2026-11-30T10:00:00Z")]);
    const ordem = porAtividade([{ id: "m0" }, { id: "m1" }, { id: "m2" }, { id: "m3" }], grupos).map((m) => m.id);
    expect(ordem).toEqual(["m3", "m1", "m0", "m2"]);
  });
});
