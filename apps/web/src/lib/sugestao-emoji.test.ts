import { describe, expect, it } from "vitest";

import { GRUPOS_DE_EMOJIS } from "./emojis-dados.ts";
import { montarCategorias } from "./emojis.ts";
import { LIMITE_GENERICA, MAX_SUGESTOES, montarIndice, sugerirEmojis } from "./sugestao-emoji.ts";

const indice = montarIndice(montarCategorias(GRUPOS_DE_EMOJIS));
/** O texto com o cursor no fim (ou onde está o "|"). */
const sugerir = (t: string, recentes: string[] = []) => {
  const cursor = t.includes("|") ? t.indexOf("|") : t.length;
  return sugerirEmojis(indice, t.replace("|", ""), cursor, recentes);
};
const emojis = (t: string, recentes: string[] = []) => sugerir(t, recentes)?.emojis.map((e) => e.emoji) ?? [];

describe("palavra encostada no cursor", () => {
  it("pelas palavras-chave do CLDR, as mesmas dos teclados do Android e do iPhone", () => {
    expect(emojis("vamos comer pizza")).toEqual(["🍕"]);
    expect(emojis("que dia feliz")).toContain("😀");
    expect(emojis("sono")).toContain("😴");
    // A expressão mais longa que tem emoji vale ("com sono" é palavra-chave do bocejo).
    expect(emojis("estou com sono")[0]).toBe("🥱");
    expect(emojis("cuidado")[0]).toBe("⚠️");
  });
  it("pelos atalhos do WhatsApp no Brasil, antes das palavras-chave", () => {
    expect(emojis("kkk")[0]).toBe("😂");
    expect(emojis("kkk")).toEqual(expect.arrayContaining(["😆", "🤣"]));
    expect(emojis("joinha")).toEqual(["👍"]);
    expect(emojis("obrigado")[0]).toBe("🙏");
    expect(emojis("PARABÉNS")).toEqual(expect.arrayContaining(["🎉", "👏", "🥳"]));
    expect(emojis("parabens").slice(0, 2).sort()).toEqual(["👏", "🎉"].sort());
    expect(emojis("bjs")).toEqual(["😘"]);
    expect(emojis("rs")).toEqual(["😄", "😅"]);
    expect(emojis("urgente")).toEqual(["🚨"]);
    // O atalho vale mais que o nome do CLDR ("beijo" é o casal se beijando).
    expect(emojis("beijo")[0]).toBe("😘");
    expect(emojis("beijo")).toContain("💏");
  });
  it("a expressão inteira, até três palavras na mesma linha", () => {
    expect(emojis("Bom dia")).toEqual(["☀️"]);
    expect(emojis("boa noite")[0]).toBe("🌙");
    expect(emojis("estou chorando de rir")).toEqual(["😂"]);
    const s = sugerir("pessoal, bom dia");
    expect(s && "pessoal, bom dia".slice(s.inicio, s.fim)).toBe("bom dia");
    // Em linhas diferentes, só a última palavra.
    expect(sugerir("bom\ndia")).toBeNull();
    expect(sugerir("pizza\nsono")?.termo).toBe("sono");
  });
  it("o trecho a trocar é a palavra (ou a expressão) do cursor", () => {
    expect(sugerir("Vou levar café")).toMatchObject({ modo: "palavra", inicio: 10, fim: 14, termo: "cafe" });
    expect(sugerir("café| amanhã")).toMatchObject({ inicio: 0, fim: 4 });
  });
  it("só com o cursor no fim da palavra", () => {
    expect(sugerir("pizza ")).toBeNull();
    expect(sugerir("piz|za")).toBeNull();
    expect(sugerir("")).toBeNull();
  });
  it("só palavra inteira, sem pedaço", () => {
    expect(sugerir("pizz")).toBeNull();
    expect(sugerir("pizzaria")).toBeNull();
  });
  it("as genéricas sozinhas não sugerem; o nome igual sugere", () => {
    expect(indice.porChave.get("rosto")!.length).toBeGreaterThan(LIMITE_GENERICA);
    expect(sugerir("rosto")).toBeNull();
    expect(sugerir("bandeira")).toBeNull();
    expect(emojis("homem")).toEqual(["👨"]);
  });
  it("palavras curtas e de ligação ficam de fora, menos ok, oi, s2 e os atalhos", () => {
    expect(sugerir("de")).toBeNull();
    expect(sugerir("a")).toBeNull();
    expect(sugerir("para")).toBeNull();
    expect(sugerir("sem")).toBeNull();
    expect(sugerir("bom")).toBeNull();
    expect(sugerir("dia")).toBeNull();
    expect(emojis("ok")).toEqual(expect.arrayContaining(["👌", "👍", "🆗"]));
    expect(emojis("oi")[0]).toBe("👋");
    expect(emojis("s2").length).toBeGreaterThan(0);
    // "rs" é a Sérvia no CLDR: no Brasil é risada.
    expect(emojis("rs")).not.toContain("🇷🇸");
  });
  it("nada em link, @menção, /comando, formatação colada e código", () => {
    expect(sugerir("https://pizza")).toBeNull();
    expect(sugerir("www.pizza")).toBeNull();
    expect(sugerir("@pizza")).toBeNull();
    expect(sugerir("/tarefa")).toBeNull();
    expect(sugerir("*pizza")).toBeNull();
    expect(sugerir("`pizza")).toBeNull();
    expect(sugerir("```\nconst pizza")).toBeNull();
    expect(emojis("`x` pizza")).toEqual(["🍕"]);
  });
  it("os usados por último vêm antes, depois do nome e dos atalhos; até 8", () => {
    const semRecentes = emojis("triste");
    expect(semRecentes[0]).toBe("😢");
    const comRecentes = emojis("triste", ["😭"]);
    expect(comRecentes[0]).toBe("😢");
    expect(comRecentes[1]).toBe("😭");
    expect(emojis("festa").length).toBeLessThanOrEqual(MAX_SUGESTOES);
    // O tom de pele não atrapalha.
    expect(emojis("valeu", ["👍🏽"])[1]).toBe("👍");
  });
});

describe("dois-pontos, como no WhatsApp Web", () => {
  it("pesquisa pelo começo das palavras, com duas letras ou mais", () => {
    expect(sugerir(":pizz")).toMatchObject({ modo: "dois-pontos", inicio: 0, fim: 5 });
    expect(emojis(":pizz")).toEqual(["🍕"]);
    expect(emojis("olha :coracao_verm")[0]).toBe("❤️");
    expect(sugerir("olha :coracao_verm")?.inicio).toBe(5);
    expect(sugerir(":p")).toBeNull();
  });
  it("só no começo ou depois de um espaço (hora e link não)", () => {
    expect(sugerir("às 10:30")).toBeNull();
    expect(sugerir("https:pizza")).toBeNull();
    expect(sugerir(":xyzabc")).toBeNull();
  });
});
