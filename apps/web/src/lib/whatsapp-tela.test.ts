import { afterEach, describe, expect, it, vi } from "vitest";

import { anexarDepoisDeAbrir, anexosEsperando, anexosPendentes, avisarEnvioNaConversa, ouvirEnvioNaConversa, VALIDADE_ANEXOS_MS } from "./whatsapp-tela.ts";

const arquivo = (nome: string) => new File(["x"], nome, { type: "image/jpeg" });

describe("arquivos soltos sobre uma conversa da lista", () => {
  it("só a caixa da conversa onde soltou recebe, e uma vez só", () => {
    const foto = arquivo("obra.jpg");
    anexarDepoisDeAbrir("a", [foto], 1_000);
    expect(anexosEsperando("b", 1_000)).toBe(false);
    expect(anexosPendentes("b", 1_000)).toEqual([]);
    expect(anexosEsperando("a", 1_000)).toBe(true);
    expect(anexosPendentes("a", 2_000)).toEqual([foto]);
    expect(anexosPendentes("a", 2_000)).toEqual([]);
  });

  it("vale só o último pedido", () => {
    anexarDepoisDeAbrir("a", [arquivo("1.jpg")], 1_000);
    const segunda = arquivo("2.jpg");
    anexarDepoisDeAbrir("b", [segunda], 1_500);
    expect(anexosPendentes("a", 2_000)).toEqual([]);
    expect(anexosPendentes("b", 2_000)).toEqual([segunda]);
  });

  it("a conversa que não abriu em um minuto não recebe depois", () => {
    anexarDepoisDeAbrir("a", [arquivo("1.jpg")], 1_000);
    expect(anexosEsperando("a", 1_000 + VALIDADE_ANEXOS_MS)).toBe(true);
    expect(anexosPendentes("a", 1_001 + VALIDADE_ANEXOS_MS)).toEqual([]);
  });

  it("soltar sem arquivo (pasta, texto) não faz nada", () => {
    anexarDepoisDeAbrir("a", [], 1_000);
    expect(anexosEsperando("a", 1_000)).toBe(false);
  });
});

describe("mensagem enviada desta aba (a busca da lista se limpa)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("quem ouve recebe a conversa, e para de receber ao sair", () => {
    vi.stubGlobal("window", new EventTarget());
    const recebidas: string[] = [];
    const sair = ouvirEnvioNaConversa((id) => recebidas.push(id));
    avisarEnvioNaConversa("a");
    sair();
    avisarEnvioNaConversa("b");
    expect(recebidas).toEqual(["a"]);
  });
});
