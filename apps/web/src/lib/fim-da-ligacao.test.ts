import { describe, expect, it } from "vitest";

import {
  acompanharLigacaoFeita,
  avisarComoPerdida,
  ligacaoPerdida,
  resultadoDaLigacaoFeita,
  resultadoDaLigacaoRecebida,
  type LigacaoAcompanhada,
} from "./fim-da-ligacao.ts";

const criadaEm = "2026-12-04T18:30:00.000Z";
const fimEm = (s: number) => new Date(Date.parse(criadaEm) + s * 1000).toISOString();

describe("ligação feita que acabou sem conversa: na lista", () => {
  it("o contato não atendeu, recusou ou quem ligou desistiu: não atendida", () => {
    for (const motivo of ["tempo_sem_resposta", "encerrada_pelo_whatsapp", "encerrada_pelo_operador"])
      expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: null, fim: fimEm(45), motivo })).toBe("nao_atendida");
  });
  it("nem chegou a tocar: não completada", () => {
    for (const motivo of ["falha_ao_ligar", "conexao_interrompida", "navegador_desconectado", "sessao_omni_expirada"])
      expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: null, fim: fimEm(1), motivo })).toBe("falhou");
  });
  it("de antes do motivo (0114): pela duração", () => {
    expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: null, fim: fimEm(0.4), motivo: null })).toBe("falhou");
    expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: null, fim: fimEm(40), motivo: null })).toBe("nao_atendida");
  });
  it("conversada, em andamento ou recebida: sem resultado (a lista segue como antes)", () => {
    expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: fimEm(5), fim: fimEm(60), motivo: "encerrada_pelo_operador" })).toBeNull();
    expect(resultadoDaLigacaoFeita({ direcao: "saida", criadaEm, inicio: null, fim: null, motivo: null })).toBeNull();
    expect(resultadoDaLigacaoFeita({ direcao: "entrada", criadaEm, inicio: null, fim: fimEm(30), motivo: "encerrada_pelo_whatsapp" })).toBeNull();
  });
});

describe("ligação feita que acabou sem conversa: na barra, na hora", () => {
  const passar = (estados: Array<{ id: string; state: string; direction?: string } | null>, encerrar = false) => {
    let l: LigacaoAcompanhada | null = null;
    let fim: LigacaoAcompanhada | null = null;
    for (const e of estados) {
      if (encerrar && l && !e) l = { ...l, encerrei: true };
      const r = acompanharLigacaoFeita(l, e && { peer: "5547999990000", direction: "saida", ...e });
      l = r.agora;
      fim = r.naoAtendida ?? fim;
    }
    return fim;
  };

  it("chamou e acabou sem atender: não atendida", () => {
    expect(passar([{ id: "a", state: "ligando" }, { id: "a", state: "tocando" }, { id: "a", state: "tocando" }, null])).toMatchObject({ id: "a", peer: "5547999990000" });
  });
  it("atendida, encerrada pela própria pessoa ou que nem chegou a chamar: nada", () => {
    expect(passar([{ id: "a", state: "tocando" }, { id: "a", state: "conectando" }, null])).toBeNull();
    expect(passar([{ id: "a", state: "tocando" }, { id: "a", state: "ativa" }, null])).toBeNull();
    expect(passar([{ id: "a", state: "tocando" }, null], true)).toBeNull();
    expect(passar([{ id: "a", state: "ligando" }, null])).toBeNull();
  });
  it("chamada recebida não conta; outra ligação feita logo depois fecha a anterior", () => {
    expect(passar([{ id: "r", state: "recebendo", direction: "entrada" }, null])).toBeNull();
    expect(passar([{ id: "a", state: "tocando" }, { id: "b", state: "ligando" }])).toMatchObject({ id: "a" });
  });
});

describe("ligação recebida atendida no celular ou em outro aparelho da conta (18/12/2026)", () => {
  it("o motivo do serviço de voz vira o resultado na lista", () => {
    expect(resultadoDaLigacaoRecebida({ direcao: "entrada", inicio: null, motivo: "atendida_em_outro_aparelho" })).toBe("atendida_em_outro");
    expect(resultadoDaLigacaoRecebida({ direcao: "entrada", inicio: null, motivo: "encerrada_pelo_whatsapp" })).toBeNull();
    expect(resultadoDaLigacaoRecebida({ direcao: "entrada", inicio: null, motivo: null })).toBeNull();
    expect(resultadoDaLigacaoRecebida({ direcao: "saida", inicio: null, motivo: "atendida_em_outro_aparelho" })).toBeNull();
    expect(resultadoDaLigacaoRecebida({ direcao: "entrada", inicio: fimEm(5), motivo: "atendida_em_outro_aparelho" })).toBeNull();
  });
  it("não é perdida: nem aviso, nem vermelho, nem marcador", () => {
    expect(avisarComoPerdida({ direcao: "entrada", estado: "encerrada", inicio: null, motivo: "atendida_em_outro_aparelho" })).toBe(false);
    expect(ligacaoPerdida({ direcao: "entrada", estado: "encerrada", inicio: null, resultado: "atendida_em_outro" })).toBe(false);
  });
  it("tocou e ninguém atendeu, ou o contato desistiu: continua perdida", () => {
    for (const motivo of ["encerrada_pelo_whatsapp", "tempo_sem_resposta", "conexao_interrompida", null, undefined])
      expect(avisarComoPerdida({ direcao: "entrada", estado: "encerrada", inicio: null, motivo })).toBe(true);
    expect(ligacaoPerdida({ direcao: "entrada", estado: "encerrada", inicio: null, resultado: null })).toBe(true);
    // As do celular (0108) seguem pelo resultado que o WhatsApp registrou.
    expect(ligacaoPerdida({ direcao: "entrada", estado: "encerrada", inicio: null, resultado: "perdida" })).toBe(true);
  });
  it("atendida no Omni, feita ou ainda tocando: não é perdida", () => {
    expect(avisarComoPerdida({ direcao: "entrada", estado: "encerrada", inicio: fimEm(3), motivo: "encerrada_pelo_whatsapp" })).toBe(false);
    expect(avisarComoPerdida({ direcao: "saida", estado: "encerrada", inicio: null, motivo: "tempo_sem_resposta" })).toBe(false);
    expect(avisarComoPerdida({ direcao: "entrada", estado: "recebendo", inicio: null, motivo: null })).toBe(false);
  });
});
