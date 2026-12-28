import { describe, expect, it } from "vitest";

import { comoSaiNoWhatsApp, mimetypeDoArquivo, saiComoVoz, TIPO_GENERICO } from "./whatsapp-arquivos.ts";

/** O mesmo CHECK de whatsapp_outbox.file_mime (0030) e o formato que a ponte de ações aceita. */
const NO_BANCO = /^[a-z]+\/[a-z0-9.+-]+$/;
const NA_PONTE = /^[\w.+-]+\/[\w.+-]+$/;

describe("tipo do arquivo enviado pelo WhatsApp", () => {
  it("o ZIP do Windows (x-zip-compressed) vira application/zip", () => {
    expect(mimetypeDoArquivo("application/x-zip-compressed", "Fotos da obra.zip")).toBe("application/zip");
    expect(mimetypeDoArquivo("application/zip", "a.zip")).toBe("application/zip");
  });

  it("sem tipo ou genérico, pela extensão do nome", () => {
    expect(mimetypeDoArquivo("", "Projeto.rar")).toBe("application/vnd.rar");
    expect(mimetypeDoArquivo(null, "backup.7z")).toBe("application/x-7z-compressed");
    expect(mimetypeDoArquivo(TIPO_GENERICO, "Planta baixa.DWG")).toBe("image/vnd.dwg");
    expect(mimetypeDoArquivo("", "relatório.PDF")).toBe("application/pdf");
    expect(mimetypeDoArquivo(undefined, "sem-extensao")).toBe(TIPO_GENERICO);
    expect(mimetypeDoArquivo("", "arquivo.desconhecida")).toBe(TIPO_GENERICO);
  });

  it("tira os parâmetros, põe em minúsculas e troca os nomes antigos", () => {
    expect(mimetypeDoArquivo("audio/webm;codecs=opus", "voz.webm")).toBe("audio/webm");
    expect(mimetypeDoArquivo("Image/JPG", "foto.jpg")).toBe("image/jpeg");
    expect(mimetypeDoArquivo("audio/x-m4a", "audio.m4a")).toBe("audio/mp4");
    expect(mimetypeDoArquivo("audio/mp3", "musica.mp3")).toBe("audio/mpeg");
  });

  it("tipo fora do formato do registro cai na extensão (ou no genérico)", () => {
    expect(mimetypeDoArquivo("application/x_estranho", "dados.json")).toBe("application/json");
    expect(mimetypeDoArquivo("text/plain; charset=utf-8", "notas.txt")).toBe("text/plain");
    expect(mimetypeDoArquivo("não é tipo", "x")).toBe(TIPO_GENERICO);
    expect(mimetypeDoArquivo(`application/${"a".repeat(200)}`, "x")).toBe(TIPO_GENERICO);
  });

  it("todo resultado passa no CHECK do banco e na ponte", () => {
    const casos: Array<[string, string]> = [
      ["application/x-zip-compressed", "a.zip"],
      ["", "a.rar"],
      ["", "a.xlsm"],
      ["", "a.kml"],
      ["video/quicktime", "a.mov"],
      ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "a.docx"],
      ["x", "a.qualquer"],
    ];
    for (const [tipo, nome] of casos) {
      const m = mimetypeDoArquivo(tipo, nome);
      expect(m).toMatch(NO_BANCO);
      expect(m).toMatch(NA_PONTE);
    }
  });
});

describe("como o arquivo aparece no WhatsApp", () => {
  it("foto, vídeo e áudio nos formatos do balão", () => {
    for (const m of ["image/jpeg", "image/png", "image/webp"]) expect(comoSaiNoWhatsApp(m)).toBe("imagem");
    for (const m of ["video/mp4", "video/3gpp"]) expect(comoSaiNoWhatsApp(m)).toBe("video");
    for (const m of ["audio/mpeg", "audio/ogg", "audio/mp4", "audio/aac", "audio/amr"]) expect(comoSaiNoWhatsApp(m)).toBe("audio");
  });

  it("OGG (a voz encaminhada) e AAC saem como mensagem de voz; os outros áudios, como arquivo", () => {
    expect(saiComoVoz(mimetypeDoArquivo("audio/ogg; codecs=opus", "3EB0F1.oga"))).toBe(true);
    expect(saiComoVoz(mimetypeDoArquivo("", "PTT-20261228-WA0001.opus"))).toBe(true);
    expect(saiComoVoz("audio/aac")).toBe(true);
    for (const m of ["audio/mpeg", "audio/mp4", "audio/amr", "audio/wav", "video/mp4", "application/pdf"]) expect(saiComoVoz(m)).toBe(false);
  });

  it("o resto vai como documento (ZIP, RAR, GIF, HEIC, MOV, WAV, PDF…)", () => {
    for (const m of ["application/zip", "application/vnd.rar", "image/gif", "image/heic", "video/quicktime", "video/webm", "audio/wav", "application/pdf", TIPO_GENERICO]) {
      expect(comoSaiNoWhatsApp(m)).toBe("documento");
    }
  });
});
