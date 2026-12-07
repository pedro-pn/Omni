import { describe, expect, it } from "vitest";

import { assinaturasDaPasta, caminhoDaImagem, charsetDoHtml, imagensDoHtml, tamanhoReduzido, trocarSrcDasImagens } from "./assinatura-outlook.ts";

describe("importar a assinatura da pasta do Outlook (0117)", () => {
  it("acha só os .htm (não o .rtf, o .txt nem os arquivos da pasta de imagens)", () => {
    const caminhos = [
      "Signatures/Comercial (fulana@example.com).htm",
      "Signatures/Comercial (fulana@example.com).rtf",
      "Signatures/Comercial (fulana@example.com).txt",
      "Signatures/Comercial (fulana@example.com)_arquivos/image001.png",
      "Signatures/Comercial (fulana@example.com)_arquivos/filelist.xml",
      "Signatures/Antiga_files/sheet001.htm",
      "Signatures/Antiga.htm",
    ];
    expect(assinaturasDaPasta(caminhos)).toEqual([
      { nome: "Antiga", caminho: "Signatures/Antiga.htm" },
      { nome: "Comercial (fulana@example.com)", caminho: "Signatures/Comercial (fulana@example.com).htm" },
    ]);
  });

  it("acha a imagem pelo caminho relativo do .htm (com %20, barra invertida e outra caixa de letras)", () => {
    const htm = "Signatures/Comercial (fulana@example.com).htm";
    expect(caminhoDaImagem(htm, "Comercial%20(fulana@example.com)_arquivos/image001.png")).toBe("signatures/comercial (fulana@example.com)_arquivos/image001.png");
    expect(caminhoDaImagem(htm, "Outra_arquivos\\IMAGE002.PNG")).toBe("signatures/outra_arquivos/image002.png");
    expect(caminhoDaImagem(htm, "./x/../y.png")).toBe("signatures/y.png");
    for (const fora of ["https://example.com/a.png", "cid:a", "data:image/png;base64,AA", "//example.com/a.png", "javascript:alert(1)", ""]) expect(caminhoDaImagem(htm, fora)).toBeNull();
  });

  it("lê o charset do Word e as imagens com o tamanho em que aparecem; troca só o src", () => {
    expect(charsetDoHtml('<meta http-equiv=Content-Type content="text/html; charset=windows-1252">')).toBe("windows-1252");
    expect(charsetDoHtml('<meta charset="UTF-8">')).toBe("utf-8");
    expect(charsetDoHtml("<html>")).toBe("windows-1252");
    const html = `<img width=134 height=134\n src="a_arquivos/image001.png" v:shapes="x"><img src='b.png' alt=x><img border=0 src=c.png width="19">`;
    expect(imagensDoHtml(html)).toEqual([
      { src: "a_arquivos/image001.png", largura: 134, altura: 134 },
      { src: "b.png", largura: null, altura: null },
      { src: "c.png", largura: 19, altura: null },
    ]);
    expect(trocarSrcDasImagens(html, (src) => (src === "b.png" ? null : `cid:${src.length}`))).toBe(
      `<img width=134 height=134\n src="cid:23" v:shapes="x"><img src='b.png' alt=x><img border=0 src="cid:5" width="19">`,
    );
  });

  it("reduz ao dobro do tamanho em que aparece (no máximo 600 px) e nunca aumenta", () => {
    expect(tamanhoReduzido({ largura: 1000, altura: 1000 }, { largura: 134, altura: 134 })).toEqual({ largura: 268, altura: 268 });
    expect(tamanhoReduzido({ largura: 2000, altura: 500 }, { largura: null, altura: null })).toEqual({ largura: 600, altura: 150 });
    expect(tamanhoReduzido({ largura: 19, altura: 19 }, { largura: 19, altura: 19 })).toEqual({ largura: 19, altura: 19 });
    expect(tamanhoReduzido({ largura: 300, altura: 100 }, { largura: null, altura: 33 })).toEqual({ largura: 198, altura: 66 });
  });
});
