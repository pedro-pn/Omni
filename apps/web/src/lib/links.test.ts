import { describe, expect, it } from "vitest";

import { linksDoTexto, pedacosDeLinks, primeiroLink } from "./links.ts";

const links = (t: string) => linksDoTexto(t).map((l) => [l.texto, l.href]);

describe("links no texto das mensagens", () => {
  it("domínio sozinho vira link, com https:// (o caso relatado)", () => {
    expect(links("acesse app.filtrovali.com.br")).toEqual([["app.filtrovali.com.br", "https://app.filtrovali.com.br"]]);
    expect(links("APP.FILTROVALI.COM.BR")).toEqual([["APP.FILTROVALI.COM.BR", "https://APP.FILTROVALI.COM.BR"]]);
    expect(links("exemplo.com")).toEqual([["exemplo.com", "https://exemplo.com"]]);
  });

  it("com caminho, porta e a pontuação do fim da frase de fora", () => {
    expect(links("Veja app.filtrovali.com.br/rdo/12?x=1.")).toEqual([["app.filtrovali.com.br/rdo/12?x=1", "https://app.filtrovali.com.br/rdo/12?x=1"]]);
    expect(links("(em app.filtrovali.com.br)")).toEqual([["app.filtrovali.com.br", "https://app.filtrovali.com.br"]]);
    expect(links("site filtrovali.com.br, e só")).toEqual([["filtrovali.com.br", "https://filtrovali.com.br"]]);
    expect(links("teste.exemplo.com:8443/x")).toEqual([["teste.exemplo.com:8443/x", "https://teste.exemplo.com:8443/x"]]);
  });

  it("com https:// ou www. continua como antes", () => {
    expect(links("https://exemplo.com/a, ok")).toEqual([["https://exemplo.com/a", "https://exemplo.com/a"]]);
    expect(links("http://exemplo.org")).toEqual([["http://exemplo.org", "http://exemplo.org"]]);
    expect(links("www.exemplo.net.")).toEqual([["www.exemplo.net", "https://www.exemplo.net"]]);
  });

  it("e-mail, números, nomes de arquivo e terminação desconhecida não viram link", () => {
    expect(links("mande para joao@filtrovali.com.br")).toEqual([]);
    expect(links("joao.silva@app.filtrovali.com.br")).toEqual([]);
    expect(links("versão 1.5 e R$ 1.500,00")).toEqual([]);
    expect(links("relatorio.pdf arquivo.zip script.sh foto.png planilha.xlsx")).toEqual([]);
    expect(links("exemplo.com.zz")).toEqual([]);
    expect(links("Sr.João")).toEqual([]);
  });

  it("separa o texto e os links na ordem; sem repetir na lista", () => {
    expect(pedacosDeLinks("a exemplo.com b")).toEqual([{ texto: "a " }, { texto: "exemplo.com", href: "https://exemplo.com" }, { texto: " b" }]);
    expect(links("exemplo.com e de novo exemplo.com")).toEqual([["exemplo.com", "https://exemplo.com"]]);
    expect(primeiroLink("olha app.filtrovali.com.br/x")).toBe("https://app.filtrovali.com.br/x");
    expect(primeiroLink("sem link")).toBeNull();
    // Link maior que o limite da prévia (o servidor recusaria): fica sem prévia, mas continua link.
    const longo = `https://exemplo.com/${"a".repeat(2100)}`;
    expect(primeiroLink(`veja ${longo}`)).toBeNull();
    expect(links(`veja ${longo}`)).toHaveLength(1);
  });
});
