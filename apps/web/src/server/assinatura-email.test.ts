import { describe, expect, it } from "vitest";

import { assinaturaParaPrevia, limparAssinatura, montarCorpo, textoDaAssinatura, textoParaHtml, tipoDaImagem } from "./assinatura-email.ts";

// Assinatura fictícia no formato que o Word grava (pasta Signatures do Outlook).
const WORD = `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta http-equiv=Content-Type content="text/html; charset=windows-1252">
<link href='https://fonts.googleapis.com/css?family=Poppins' rel='stylesheet'>
<style><!-- p.MsoNormal {margin:0cm; font-size:11.0pt;} --></style>
<script>alert(1)</script>
</head>
<body lang=PT-BR link=blue vlink="#96607D" style='tab-interval:35.4pt;word-wrap:break-word'>
<div class=WordSection1>
<p class=MsoNormal><span style='color:black'>--</span><o:p></o:p></p>
<table class=MsoNormalTable border=0 cellspacing=0 cellpadding=0 style='border-collapse:collapse;mso-yfti-tbllook:1184;mso-padding-alt:0cm 0cm 0cm 0cm'>
 <tr style='mso-yfti-irow:0;height:105.7pt'>
  <td width=136 style='width:101.95pt;padding:.75pt'>
  <p class=MsoNormal><span style='color:black'><!--[if gte vml 1]><v:shape id="_x0000_i1041" type="#_x0000_t75" style='width:99.75pt;height:99.75pt'>
   <v:imagedata src="Assinatura_arquivos/image001.png" o:title="foto"/>
  </v:shape><![endif]--><![if !vml]><img width=134 height=134
  src="cid:assinatura-1.png" v:shapes="_x0000_i1041"><![endif]></span><o:p></o:p></p>
  </td>
  <td valign=top style='border-left:solid #30503a 1.5pt;padding:0cm 0cm 0cm 11.25pt;background:url(https://rastreio.example/x.png)'>
  <p style='margin:0cm'><span style='font-size:16.0pt;font-family:"Poppins";color:#30503a;mso-fareast-font-family:Calibri'>Fulana de Tal</span></p>
  <p class=MsoNormal><span style='font-size:9.0pt;color:black'>Qu&iacute;mica</span></p>
  <p class=MsoNormal><span style='font-size:10.0pt'>&nbsp;</span><o:p></o:p></p>
  <p class=MsoNormal><span style='font-size:10.0pt'>Contato: <a href="https://wa.me/5547900000000" onclick="roubar()">(47)
  90000-0000</a></span></p>
  <p class=MsoNormal><a href="javascript:alert(1)">perigo</a> <a href="https://www.example.com/">www.example.com</a></p>
  <p class=MsoNormal><a href="https://www.example.com/rede"><img border=0 width=19 height=19 src="cid:assinatura-2.png" alt=Rede></a>
  <img src="https://rastreio.example/pixel.gif" width=1 height=1><img src="Assinatura_arquivos/sumiu.png"></p>
  </td>
 </tr>
</table>
</div>
<iframe src="https://example.com"></iframe>
</body>
</html>`;

describe("assinatura do Outlook (0117)", () => {
  it("limpa o HTML do Word: tira VML, scripts, eventos, mso-*, url() e imagens que não são da assinatura", () => {
    const { html, usadas } = limparAssinatura(WORD, new Set(["assinatura-1.png", "assinatura-2.png", "assinatura-3.png"]));
    expect(usadas.sort()).toEqual(["assinatura-1.png", "assinatura-2.png"]);
    for (const proibido of ["<script", "alert", "roubar", "onclick", "v:shape", "v:imagedata", "<iframe", "<link", "<style", "mso-", "url(", "rastreio", "sumiu", "javascript:", "<![", "<o:p", "WordSection", "class="])
      expect(html).not.toContain(proibido);
    expect(html).toContain('<img width="134" height="134" src="cid:assinatura-1.png" />');
    expect(html).toContain('<a href="https://www.example.com/rede"><img border="0" width="19" height="19" src="cid:assinatura-2.png" alt="Rede" /></a>');
    expect(html).toContain('href="https://wa.me/5547900000000"');
    // Sem o <style> do Word, o parágrafo leva a margem zero do MsoNormal; o que já tem margem fica.
    expect(html).toContain('<p style="margin:0"><span style="color:black">--</span></p>');
    // Fonte sem alternativa ganha sans-serif.
    expect(html).toContain('<p style="margin:0cm"><span style="font-size:16.0pt;font-family:&quot;Poppins&quot;,sans-serif;color:#30503a">Fulana de Tal</span></p>');
    expect(limparAssinatura(`<span style='font-family:"Calibri",sans-serif'>x</span>`, new Set()).html).toBe('<span style="font-family:&quot;Calibri&quot;,sans-serif">x</span>');
    expect(html).toContain("Química");
    expect(html).toContain('style="border-left:solid #30503a 1.5pt;padding:0cm 0cm 0cm 11.25pt"');
  });

  it("texto da assinatura: uma linha por parágrafo, sem linhas vazias nem quebras do arquivo", () => {
    const { html } = limparAssinatura(WORD, new Set(["assinatura-1.png"]));
    expect(textoDaAssinatura(html)).toBe("--\nFulana de Tal\nQuímica\nContato: (47) 90000-0000\nperigo www.example.com");
    expect(textoDaAssinatura("<p>A &amp; B&nbsp;&lt;c&gt; &#233; &#x41;</p>")).toBe("A & B <c> é A");
  });

  it("corpo do e-mail: texto escapado com links e quebras; imagens embutidas com contentId próprio do envio", () => {
    expect(textoParaHtml('Olá <b>"x"</b>\nveja https://exemplo.com/a?b=1&c=2.')).toBe(
      'Olá &lt;b&gt;&quot;x&quot;&lt;/b&gt;<br>veja <a href="https://exemplo.com/a?b=1&amp;c=2">https://exemplo.com/a?b=1&amp;c=2</a>.',
    );
    const png = Buffer.from("png");
    const assinatura = { texto: "Fulana", html: '<p>Fulana</p><img src="cid:assinatura-1.png"><img src="cid:assinatura-1.png">', imagens: [{ cid: "assinatura-1.png", tipo: "image/png" as const, dados: png }, { cid: "assinatura-2.png", tipo: "image/png" as const, dados: png }] };
    const c = montarCorpo("Oi\ntudo bem?", assinatura);
    expect(c.embutidas).toHaveLength(1);
    const [img] = c.embutidas;
    expect(img).toMatchObject({ nome: "assinatura-1.png", tipo: "image/png", conteudo: png });
    expect(img!.contentId).toMatch(/^assinatura-1\.png@[0-9a-f]{12}$/);
    expect(c.html.split(`cid:${img!.contentId}"`)).toHaveLength(3);
    expect(c.html).toContain("Oi<br>tudo bem?");
    expect(c.documento).toMatch(/^<html><head><meta charset="utf-8"><\/head><body>.*<\/body><\/html>$/s);
    expect(c.texto).toBe("Oi\ntudo bem?\n\nFulana");
    // Outro envio, outro contentId.
    expect(montarCorpo("x", assinatura).embutidas[0]!.contentId).not.toBe(img!.contentId);
    // Só texto: o "-- " de sempre.
    const texto = montarCorpo("Oi", { texto: "Fulana\nQuímica", html: null, imagens: [] });
    expect(texto.texto).toBe("Oi\n\n-- \nFulana\nQuímica");
    expect(texto.html).toContain("-- <br>Fulana<br>Química");
    expect(texto.embutidas).toEqual([]);
    expect(montarCorpo("Oi", null).texto).toBe("Oi");
  });

  it("prévia com as imagens em data:; tipo da imagem pelo conteúdo", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    expect(assinaturaParaPrevia({ texto: "", html: '<img src="cid:assinatura-1.png">', imagens: [{ cid: "assinatura-1.png", tipo: "image/png", dados: png }] })).toBe(
      `<img src="data:image/png;base64,${png.toString("base64")}">`,
    );
    expect(tipoDaImagem(png)).toBe("image/png");
    expect(tipoDaImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(tipoDaImagem(Buffer.from("GIF89a..."))).toBe("image/gif");
    expect(tipoDaImagem(Buffer.from("<svg onload=x>"))).toBeNull();
  });
});
