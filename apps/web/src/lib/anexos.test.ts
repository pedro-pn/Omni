import { describe, expect, it } from "vitest";

import { colarAcrescenta, nomearColados, selecionadoDepoisDeTirar, tamanhoLegivel } from "./anexos.ts";

describe("arquivos para enviar (prévia como no WhatsApp)", () => {
  it("print colado ganha nome que não se repete; arquivo com nome fica como está", () => {
    const print = new File(["x"], "image.png", { type: "image/png" });
    const semNome = new File(["x"], "", { type: "image/jpeg" });
    const foto = new File(["x"], "obra.jpg", { type: "image/jpeg" });
    expect(nomearColados([print, semNome, foto], 2).map((f) => [f.name, f.type])).toEqual([
      ["imagem-colada-3.png", "image/png"],
      ["imagem-colada-4.jpg", "image/jpeg"],
      ["obra.jpg", "image/jpeg"],
    ]);
    expect(nomearColados([foto], 0)[0]).toBe(foto);
  });

  it("depois de tirar um, fica à vista o vizinho certo", () => {
    expect(selecionadoDepoisDeTirar(1, 0, 0)).toBe(0);
    // tirou o que estava à vista: o seguinte (ou o anterior, se era o último)
    expect(selecionadoDepoisDeTirar(3, 1, 1)).toBe(1);
    expect(selecionadoDepoisDeTirar(3, 2, 2)).toBe(1);
    // tirou um antes do que está à vista: ele continua à vista
    expect(selecionadoDepoisDeTirar(4, 0, 3)).toBe(2);
    // tirou um depois: nada muda
    expect(selecionadoDepoisDeTirar(4, 3, 1)).toBe(1);
  });

  it("colar acrescenta na prévia aberta e fora de campos; não rouba o colar de outro campo ou diálogo", () => {
    expect(colarAcrescenta({ previaAberta: true, naPrevia: true, emCampo: true, dialogoAberto: false })).toBe(true);
    expect(colarAcrescenta({ previaAberta: true, naPrevia: false, emCampo: false, dialogoAberto: false })).toBe(true);
    expect(colarAcrescenta({ previaAberta: false, naPrevia: false, emCampo: false, dialogoAberto: false })).toBe(true);
    expect(colarAcrescenta({ previaAberta: false, naPrevia: false, emCampo: true, dialogoAberto: false })).toBe(false);
    expect(colarAcrescenta({ previaAberta: true, naPrevia: false, emCampo: true, dialogoAberto: false })).toBe(false);
    expect(colarAcrescenta({ previaAberta: false, naPrevia: false, emCampo: false, dialogoAberto: true })).toBe(false);
  });

  it("tamanho legível", () => {
    expect([500, 2048, 5 * 1024 * 1024 + 300_000, 1.5 * 1024 ** 3, 2 * 1024 ** 3].map(tamanhoLegivel)).toEqual(["500 B", "2 KB", "5,3 MB", "1,5 GB", "2,0 GB"]);
  });
});
