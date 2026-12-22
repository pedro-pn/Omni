import { describe, expect, it } from "vitest";

import type { ConversaResumo } from "./conversas-fns.ts";
import { copiaMelhor, eConversaPrivada, grupoDeCadaMissao, porAtividade } from "./missoes-whatsapp.ts";

const grupo = (id: string, missoes: string[], ultimaEm: string | null, podeResponder = true, numeroRemovido: ConversaResumo["numeroRemovido"] = null): ConversaResumo =>
  ({ id, jid: `${id}@g.us`, grupo: true, missoes: missoes.map((m) => ({ id: m, titulo: m })), ultimaEm, podeResponder, numeroRemovido }) as unknown as ConversaResumo;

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
    const ativas = new Set(["m1", "m2"]);
    expect(eConversaPrivada(grupo("g", ["m1"], null), ativas)).toBe(false);
    expect(eConversaPrivada(grupo("p", [], null), ativas)).toBe(true);
    const grupos = grupoDeCadaMissao([grupo("a", ["m1"], "2026-11-28T10:00:00Z"), grupo("b", ["m3"], "2026-11-30T10:00:00Z")]);
    const ordem = porAtividade([{ id: "m0" }, { id: "m1" }, { id: "m2" }, { id: "m3" }], grupos).map((m) => m.id);
    expect(ordem).toEqual(["m3", "m1", "m0", "m2"]);
  });

  it("grupo de missão encerrada (fora da lista) fica como conversa; enquanto a lista carrega, espera pela missão", () => {
    const ativas = new Set(["m1"]);
    // Só a missão encerrada: sem isso, o grupo sumia de "Tudo" (nem conversa, nem missão).
    expect(eConversaPrivada(grupo("g", ["m9"], null), ativas)).toBe(true);
    // Ligado também a uma ativa: aparece como ela.
    expect(eConversaPrivada(grupo("g", ["m9", "m1"], null), ativas)).toBe(false);
    // Lista ainda carregando: não aparece como conversa para pular para a missão em seguida.
    expect(eConversaPrivada(grupo("g", ["m9"], null), null)).toBe(false);
    expect(eConversaPrivada(grupo("p", [], null), null)).toBe(true);
  });

  it("quem pareou de novo: o grupo do número conectado, não o do número removido (mesma última mensagem)", () => {
    const hora = "2026-11-13T20:58:04Z";
    const doRemovido = grupo("g-removido", ["m1"], hora, false, "meu");
    const doConectado = grupo("g-conectado", ["m1"], hora);
    expect(grupoDeCadaMissao([doRemovido, doConectado]).get("m1")?.id).toBe("g-conectado");
    expect(grupoDeCadaMissao([doConectado, doRemovido]).get("m1")?.id).toBe("g-conectado");
  });

  it("para quem vê o grupo pela missão, a cópia de um número que segue vale mais que a de um removido", () => {
    const hora = "2026-12-07T13:36:07Z";
    const removido = grupo("g-removido", ["m1"], hora, false, "de-outra-pessoa");
    const segue = grupo("g-segue", ["m1"], hora, false);
    expect(copiaMelhor(segue, removido)).toBe(true);
    expect(copiaMelhor(removido, segue)).toBe(false);
    // Mesmo mais recente, a do número removido não passa a frente.
    expect(copiaMelhor(grupo("g-r2", ["m1"], "2026-12-08T10:00:00Z", false, "de-outra-pessoa"), segue)).toBe(false);
    expect(copiaMelhor(removido, undefined)).toBe(true);
  });
});
