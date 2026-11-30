import { describe, expect, it } from "vitest";

import { quandoFoiVisto, textoDaPresenca, type Presenca } from "./presenca.ts";

const agora = new Date("2026-11-30T17:00:00Z").getTime(); // 14:00 em Brasília
const p = (quem: string, estado: Presenca["estado"], segundosAtras: number, visto: string | null = null): Presenca => ({ quem, estado, visto, em: agora - segundosAtras * 1000 });
const nomes: Record<string, string> = { "a@s.whatsapp.net": "Ana", "b@s.whatsapp.net": "Bruno", "c@lid": "Carla" };
const nomeDe = (j: string) => nomes[j] ?? null;

describe("presença na conversa", () => {
  it("conversa com pessoa: digitando, gravando, online e visto por último", () => {
    expect(textoDaPresenca([p("a@s.whatsapp.net", "digitando", 3)], false, nomeDe, agora)).toEqual({ texto: "digitando…", escrevendo: true });
    expect(textoDaPresenca([p("a@s.whatsapp.net", "gravando", 3)], false, nomeDe, agora)).toEqual({ texto: "gravando áudio…", escrevendo: true });
    // "digitando" vence em 25 s: fica online.
    expect(textoDaPresenca([p("a@s.whatsapp.net", "digitando", 30)], false, nomeDe, agora)).toEqual({ texto: "online", escrevendo: false });
    expect(textoDaPresenca([p("a@s.whatsapp.net", "pausado", 3)], false, nomeDe, agora)?.texto).toBe("online");
    expect(textoDaPresenca([p("a@s.whatsapp.net", "offline", 3, "2026-11-30T16:32:00Z")], false, nomeDe, agora)?.texto).toBe("visto por último hoje às 13:32");
    expect(textoDaPresenca([p("a@s.whatsapp.net", "offline", 3)], false, nomeDe, agora)).toBeNull();
    // Online antigo (aviso de saída perdido) não fica para sempre.
    expect(textoDaPresenca([p("a@s.whatsapp.net", "online", 31 * 60)], false, nomeDe, agora)).toBeNull();
    // Vale a mais recente (o mesmo contato pelo telefone e pelo @lid).
    expect(textoDaPresenca([p("a@s.whatsapp.net", "online", 60), p("c@lid", "offline", 5, "2026-11-29T20:10:00Z")], false, nomeDe, agora)?.texto).toBe("visto por último ontem às 17:10");
  });

  it("grupo: quem está escrevendo, pelo nome; sem online nem visto por último", () => {
    expect(textoDaPresenca([p("a@s.whatsapp.net", "digitando", 2)], true, nomeDe, agora)?.texto).toBe("Ana está digitando…");
    expect(textoDaPresenca([p("a@s.whatsapp.net", "digitando", 5), p("x@lid", "digitando", 2)], true, nomeDe, agora)?.texto).toBe("Ana e Alguém estão digitando…");
    expect(textoDaPresenca([p("a@s.whatsapp.net", "digitando", 5), p("b@s.whatsapp.net", "gravando", 4), p("c@lid", "digitando", 2)], true, nomeDe, agora)?.texto).toBe("3 pessoas estão digitando…");
    expect(textoDaPresenca([p("b@s.whatsapp.net", "gravando", 4)], true, nomeDe, agora)?.texto).toBe("Bruno está gravando áudio…");
    expect(textoDaPresenca([p("a@s.whatsapp.net", "online", 2)], true, nomeDe, agora)).toBeNull();
  });

  it("visto por último em outro dia", () => {
    expect(quandoFoiVisto(new Date("2026-11-27T12:05:00Z"), new Date(agora))).toBe("em 27/11 às 09:05");
  });
});
