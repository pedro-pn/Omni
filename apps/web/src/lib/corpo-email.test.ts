import { describe, expect, it } from "vitest";

import { bytesDoDataUrl, enderecoDoLink, larguraNaMensagem, separarImagens, textoComoParagrafos } from "./corpo-email.ts";

describe("corpo do e-mail no editor", () => {
  it("separa as imagens data:, sem repetir a mesma", () => {
    const r = separarImagens('<p><img src="data:image/png;base64,AAAA" width="10"><img src="data:image/jpeg;base64,BBBB"><img src="data:image/png;base64,AAAA"></p>');
    expect(r.html).toBe('<p><img src="cid:imagem-1.png" width="10"><img src="cid:imagem-2.jpg"><img src="cid:imagem-1.png"></p>');
    expect(r.imagens).toEqual([{ cid: "imagem-1.png", base64: "AAAA" }, { cid: "imagem-2.jpg", base64: "BBBB" }]);
    expect(bytesDoDataUrl("data:image/png;base64,AAAA")).toBe(3);
  });

  it("texto → parágrafos escapados", () => {
    expect(textoComoParagrafos("a <b>\n\nc")).toBe("<p>a &lt;b&gt;</p><p></p><p>c</p>");
  });

  it("endereço do link: completa o site e o e-mail, recusa o resto", () => {
    expect(enderecoDoLink("exemplo.com.br/a?b=1")).toBe("https://exemplo.com.br/a?b=1");
    expect(enderecoDoLink(" https://x.com ")).toBe("https://x.com");
    expect(enderecoDoLink("fulana@exemplo.com")).toBe("mailto:fulana@exemplo.com");
    for (const ruim of ["", "javascript:alert(1)", "duas palavras", "nada"]) expect(enderecoDoLink(ruim)).toBeNull();
  });

  it("largura da imagem: cabe no e-mail e não aumenta", () => {
    expect(larguraNaMensagem(2000)).toBe(640);
    expect(larguraNaMensagem(300)).toBe(300);
    expect(larguraNaMensagem(2000, 0.5)).toBe(320);
    expect(larguraNaMensagem(100, 0.5)).toBe(100);
  });
});
