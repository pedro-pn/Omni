import { describe, expect, it } from "vitest";

import { ErroParaTela } from "../lib/erros.ts";
import { limparCorpo, lerMensagem, prepararEmail } from "./corpo-email.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString("base64");
const limpar = (html: string, cids: string[] = []) => limparCorpo(html, new Set(cids)).html;

describe("corpo formatado do e-mail", () => {
  it("mantém a formatação escolhida, com o estilo padrão antes dela", () => {
    expect(limpar('<p style="text-align: center; line-height: 1.5; margin-bottom: 12pt"><strong>Oi</strong> <span style="color: #c81519; font-size: 14pt; font-family: Georgia">x</span></p>')).toBe(
      '<p style="margin:0;text-align:center;line-height:1.5;margin-bottom:12pt"><strong>Oi</strong> <span style="color:#c81519;font-size:14pt;font-family:Georgia,sans-serif">x</span></p>',
    );
    expect(limpar("<h2>T</h2>")).toContain("font-size:16pt");
    // Linha em branco continua sendo uma linha.
    expect(limpar("<p>a</p><p></p><p>b</p>")).toBe('<p style="margin:0">a</p><p style="margin:0">&nbsp;</p><p style="margin:0">b</p>');
  });

  it("tira script, eventos, javascript:, url(), posição e imagem que não veio junto", () => {
    const h = limpar(
      '<p onclick="x()" style="position:fixed;top:0;display:none;background:url(https://r.example/x)">a<script>alert(1)</script></p><a href="javascript:x()">b</a><iframe src="https://x"></iframe><form><input></form><img src="https://r.example/p.gif"><img src="data:image/png;base64,AA"><img src="cid:imagem-9.png">',
      ["imagem-1.png"],
    );
    for (const p of ["onclick", "position", "display", "url(", "script", "alert", "javascript", "iframe", "form", "input", "<img", "r.example"]) expect(h).not.toContain(p);
  });

  it("tabela: borda em cada célula, largura da coluna na célula; sem bordas, nenhuma (a de dentro segue a dela)", () => {
    const h = limpar('<table style="width: 300px"><colgroup><col style="width: 100px"><col style="width: 200px"></colgroup><tbody><tr><th colwidth="100"><p>A</p></th><td colspan="2" colwidth="80,120" style="background-color: #fff2cc"><p>B</p></td></tr></tbody></table>');
    expect(h.match(/border:1px solid/g)).toHaveLength(2);
    expect(h).toContain('width="100"');
    expect(h).toContain('width="200"');
    expect(h).toMatch(/<td [^>]*background-color:#fff2cc/);
    expect(h).toMatch(/<table [^>]*border-collapse:collapse;width:300px/);
    const sem = limpar('<table data-sem-bordas="sim"><tr><td>a<table><tr><td>b</td></tr></table></td><td>c</td></tr></table>');
    expect(sem.match(/border:1px solid/g)).toHaveLength(1);
    expect(sem).toMatch(/border:1px solid[^>]*>b</);
    expect(sem).not.toContain("data-sem-bordas");
  });

  it("texto do registro e imagens conferidas pelo conteúdo", () => {
    const m = lerMensagem({ texto: "", html: '<p>Olá</p><p></p><ul><li><p>um</p></li><li><p>dois</p></li></ul><p><img src="cid:imagem-1.png" width="320.4"></p>', imagens: [{ cid: "imagem-1.png", base64: PNG }, { cid: "imagem-2.png", base64: PNG }] });
    expect(m.texto).toBe("Olá\n\n- um\n- dois");
    expect(m.imagens.map((i) => i.cid)).toEqual(["imagem-1.png"]);
    expect(m.html).toContain('width="320"');
    expect(() => lerMensagem({ texto: "", html: "<p>x</p>", imagens: [{ cid: "imagem-1.png", base64: Buffer.from("<svg>").toString("base64") }] })).toThrow(ErroParaTela);
  });

  it("prepara o envio: imagens da mensagem embutidas e no registro; vazia só ao encaminhar; 25 MB no total", () => {
    const vazio = { texto: "", html: "<p></p>", imagens: [], anexos: [] };
    expect(() => prepararEmail(vazio, null)).toThrow("Escreva a mensagem.");
    expect(prepararEmail(vazio, null, true).corpo.texto).toBe("");
    const r = prepararEmail({ texto: "", html: '<p><img src="cid:imagem-1.png"></p>', imagens: [{ cid: "imagem-1.png", base64: PNG }], anexos: [{ nome: "a.pdf", tipo: "application/pdf", base64: PNG }] }, null);
    expect(r.registro.map((x) => x.nome)).toEqual(["a.pdf", "imagem-1.png"]);
    expect(r.anexos).toHaveLength(2);
    expect(r.corpo.html).toContain(`cid:${r.anexos[1]!.contentId}"`);
    const grande = Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(13 * 1024 * 1024)]).toString("base64");
    expect(() =>
      prepararEmail({ texto: "", html: '<img src="cid:imagem-1.png">', imagens: [{ cid: "imagem-1.png", base64: grande }], anexos: [{ nome: "a.pdf", tipo: "application/pdf", base64: grande }] }, null),
    ).toThrow(/25 MB/);
    // Tela de antes do editor (aba aberta durante a atualização): só o texto.
    expect(prepararEmail({ texto: "a <b>\nc", imagens: [], anexos: [] }, null).corpo.html).toContain("a &lt;b&gt;<br>c");
  });
});
