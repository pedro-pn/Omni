import { describe, expect, it } from "vitest";

import { linksDoTexto, pedacosDeLinks, pedacosDoTexto, primeiroLink } from "./links.ts";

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

describe("telefones no texto das mensagens", () => {
  it("vira pedaço com o número completo; o resto do texto fica como veio", () => {
    expect(pedacosDoTexto("Liga no (47) 99999-0000, por favor")).toEqual([
      { texto: "Liga no " },
      { texto: "(47) 99999-0000", telefone: "5547999990000" },
      { texto: ", por favor" },
    ]);
    expect(pedacosDoTexto("sem número")).toEqual([{ texto: "sem número" }]);
  });

  it("número dentro de link fica no link", () => {
    expect(pedacosDoTexto("https://wa.me/5547999990000 ou 47 98888-7777")).toEqual([
      { texto: "https://wa.me/5547999990000", href: "https://wa.me/5547999990000" },
      { texto: " ou " },
      { texto: "47 98888-7777", telefone: "5547988887777" },
    ]);
  });

  it("sem DDD, com o DDD de quem escreveu", () => {
    expect(pedacosDoTexto("cel 99999-0000", { dddPadrao: "11" })).toEqual([{ texto: "cel " }, { texto: "99999-0000", telefone: "5511999990000" }]);
    expect(pedacosDoTexto("cel 99999-0000")).toEqual([{ texto: "cel 99999-0000" }]);
  });
});
