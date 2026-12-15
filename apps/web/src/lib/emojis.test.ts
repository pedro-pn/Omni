import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GRUPOS_DE_EMOJIS } from "./emojis-dados.ts";
import { buscarEmojis, comRecente, comTom, fileiraDeReacoes, guardarReacao, lerReacoes, lerRecentes, montarCategorias, REACOES, semTom, TONS, TRABALHO } from "./emojis.ts";

const categorias = montarCategorias(GRUPOS_DE_EMOJIS);
const todos = categorias.filter((c) => c.nome !== "Trabalho").flatMap((c) => c.emojis);
const achar = (emoji: string) => todos.find((e) => e.emoji === emoji)!;
const busca = (termo: string) => buscarEmojis(categorias, termo).map((e) => e.emoji);

describe("lista de emojis", () => {
  it("tem todos, sem repetir, cada um com nome", () => {
    expect(todos.length).toBeGreaterThan(1900);
    expect(new Set(todos.map((e) => e.emoji)).size).toBe(todos.length);
    expect(todos.filter((e) => !e.emoji || !e.nome)).toEqual([]);
    expect(categorias).toHaveLength(10);
  });
  it("as reações do WhatsApp e os do trabalho estão na lista", () => {
    expect([...REACOES, ...TRABALHO].filter((e) => !achar(e))).toEqual([]);
  });
  it("todos cabem na reação (16 no envio e no banco), também com tom de pele", () => {
    for (const e of todos) for (const t of TONS) expect(comTom(e, t).length).toBeLessThanOrEqual(16);
  });
  it("o que o aparelho não desenha fica de fora", () => {
    const sem = montarCategorias(GRUPOS_DE_EMOJIS, (e) => !e.novo).flatMap((c) => c.emojis.map((e) => e.emoji));
    expect(sem).not.toContain("🫩");
    expect(sem).toContain("👍");
  });
});

describe("pesquisa", () => {
  it("em português, com ou sem acento e pelo começo das palavras", () => {
    expect(busca("coração vermelho")[0]).toBe("❤️");
    expect(busca("CORACAO verm")[0]).toBe("❤️");
    expect(busca("joinha")).toEqual(["👍"]);
    expect(busca("obrigado")).toContain("🙏");
    expect(busca("sim").indexOf("👍")).toBeLessThan(busca("sim").indexOf("🤬")); // "sim" antes de "símbolos"
    expect(busca("caminhão")).toContain("🚚");
    expect(busca("brasil")).toEqual(["🇧🇷"]);
  });
  it("sem repetir os que estão em duas categorias; sem termo ou sem resultado, vazia", () => {
    const r = busca("a");
    expect(new Set(r).size).toBe(r.length);
    expect(busca("  ")).toEqual([]);
    expect(busca("!")).toEqual([]);
    expect(busca("xyzabc")).toEqual([]);
  });
});

describe("tom de pele", () => {
  it("em cada pessoa do emoji, menos no aperto de mão entre duas pessoas", () => {
    expect(comTom(achar("👍"), "🏽")).toBe("👍🏽");
    expect(comTom(achar("☝️"), "🏿")).toBe("☝🏿");
    expect(comTom(achar("🧑‍🔧"), "🏻")).toBe("🧑🏻‍🔧");
    expect(comTom(achar("🤝"), "🏾")).toBe("🤝🏾");
    expect(comTom(achar("🧑‍🤝‍🧑"), "🏾")).toBe("🧑🏾‍🤝‍🧑🏾");
  });
  it("não muda quem não tem tom, e sai para achar o nome", () => {
    expect(comTom(achar("❤️"), "🏽")).toBe("❤️");
    expect(comTom(achar("👍"), "")).toBe("👍");
    expect(semTom("👍🏽")).toBe("👍");
  });
});

describe("usados por último", () => {
  beforeEach(() => {
    const guardado = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("o último na frente, sem repetir, até o limite", () => {
    expect(comRecente(["😀", "👍", "🔥"], "👍")).toEqual(["👍", "😀", "🔥"]);
    expect(comRecente(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });
  it("a fileira completa com as do WhatsApp e não passa do tamanho dela", () => {
    expect(fileiraDeReacoes([])).toEqual(REACOES);
    expect(fileiraDeReacoes(["🔥", "😂"])).toEqual(["🔥", "😂", "👍", "❤️", "😮", "😢"]);
    expect(fileiraDeReacoes(["👍🏽"])).toEqual(["👍🏽", "❤️", "😂", "😮", "😢", "🙏"]);
  });
  it("reagir põe o emoji na frente da fileira e dos recentes do painel", () => {
    expect(lerReacoes()).toEqual(REACOES);
    guardarReacao("🎉");
    guardarReacao("🚀");
    guardarReacao("🎉");
    expect(lerReacoes()).toEqual(["🎉", "🚀", "👍", "❤️", "😂", "😮"]);
    expect(lerRecentes()).toEqual(["🎉", "🚀"]);
  });
  it("armazenamento com lixo: a fileira padrão", () => {
    localStorage.setItem("omni:reacoes-recentes", "{");
    expect(lerReacoes()).toEqual(REACOES);
  });
});
