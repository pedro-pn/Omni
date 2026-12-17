import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Foto da conversa: o endereço guardado falta ou vence, e o grupo parado também tem foto. */
const perguntas: string[] = [];
let atual: () => Promise<string | null>;
vi.mock("./whatsapp.ts", () => ({
  getWhatsApp: () => ({
    whatsapp: {
      fotoDoPerfil: (_instancia: string, jid: string) => {
        perguntas.push(jid);
        return atual();
      },
    },
  }),
}));
const { fotoDoWhatsApp, servirFotoDaConversa } = await import("./foto-perfil.ts");

const NOVA = "https://pps.whatsapp.net/v/nova.jpg?oe=1";
const VENCIDA = "https://pps.whatsapp.net/v/vencida.jpg?oe=0";
const baixados: string[] = [];
let n = 0;
const grupo = () => `12036300000000${String(++n).padStart(4, "0")}@g.us`;
const pedir = (jid: string, guardado: string | null, conectado = true) => servirFotoDaConversa({ guardado, jid, instancia: "omni-x", conectado });

beforeEach(() => {
  perguntas.length = 0;
  baixados.length = 0;
  atual = async () => NOVA;
  vi.stubGlobal("fetch", async (u: URL) => {
    baixados.push(String(u));
    return String(u) === VENCIDA ? new Response("URL signature expired", { status: 403 }) : new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("foto da conversa", () => {
  it("usa o endereço guardado enquanto ele vale, sem perguntar ao WhatsApp", async () => {
    expect((await pedir(grupo(), "https://pps.whatsapp.net/v/ok.jpg")).status).toBe(200);
    expect(perguntas).toEqual([]);
  });

  it("sem endereço (grupo parado desde a conexão) ou com ele vencido: pergunta o atual, uma vez só", async () => {
    const parado = grupo();
    expect((await pedir(parado, null)).headers.get("content-type")).toBe("image/jpeg");
    const quieto = grupo();
    const juntas = await Promise.all([pedir(quieto, VENCIDA), pedir(quieto, VENCIDA)]);
    expect(juntas.map((r) => r.status)).toEqual([200, 200]);
    expect((await pedir(quieto, VENCIDA)).status).toBe(200);
    expect(perguntas).toEqual([parado, quieto]);
    expect(baixados.at(-1)).toBe(NOVA);
  });

  it("sem foto no WhatsApp: 404, e só pergunta de novo depois de 1 hora", async () => {
    vi.useFakeTimers();
    const semFoto = grupo();
    atual = async () => null;
    expect((await pedir(semFoto, null)).status).toBe(404);
    expect((await pedir(semFoto, null)).status).toBe(404);
    expect(perguntas).toHaveLength(1);
    vi.advanceTimersByTime(3600_001);
    atual = async () => NOVA;
    expect((await pedir(semFoto, null)).status).toBe(200);
  });

  it("número desconectado não é consultado; falha da Evolution é só falta de foto", async () => {
    const g = grupo();
    expect((await pedir(g, null, false)).status).toBe(404);
    expect(perguntas).toEqual([]);
    atual = async () => {
      throw new Error("fora do ar");
    };
    expect((await pedir(g, null)).status).toBe(404);
  });

  it("só baixa de endereços do WhatsApp", () => {
    expect(fotoDoWhatsApp(NOVA)?.hostname).toBe("pps.whatsapp.net");
    for (const u of ["http://pps.whatsapp.net/a", "https://whatsapp.net.exemplo.invalid/a", "https://x@pps.whatsapp.net/a", "https://localhost/a", null]) expect(fotoDoWhatsApp(u)).toBeNull();
  });
});
