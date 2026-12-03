/**
 * Imagem própria do fundo das conversas (0113): reduzida no navegador antes de subir, para caber
 * nos 3 MB do servidor e não pesar na tela. Em pé (o EXIF do celular é aplicado), lado maior até
 * 2048 px, em JPEG.
 */
export const LADO_MAXIMO = 2048;
export const BYTES_MAXIMOS = 3 * 1024 * 1024;

/** Medidas reduzidas para caber em `max` no lado maior, sem aumentar. */
export function medidasReduzidas(largura: number, altura: number, max = LADO_MAXIMO): { largura: number; altura: number } {
  const escala = Math.min(1, max / Math.max(largura, altura, 1));
  return { largura: Math.max(1, Math.round(largura * escala)), altura: Math.max(1, Math.round(altura * escala)) };
}

async function desenhar(origem: ImageBitmap, max: number, qualidade: number): Promise<Blob> {
  const m = medidasReduzidas(origem.width, origem.height, max);
  const tela = document.createElement("canvas");
  tela.width = m.largura;
  tela.height = m.altura;
  const ctx = tela.getContext("2d");
  if (!ctx) throw new Error("Este navegador não consegue preparar a imagem.");
  // Fundo do JPEG (PNG com transparência ficaria preto).
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, m.largura, m.altura);
  ctx.drawImage(origem, 0, 0, m.largura, m.altura);
  const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", qualidade));
  if (!blob) throw new Error("Não foi possível preparar a imagem.");
  return blob;
}

/** A imagem pronta para subir; erro com mensagem para a tela se não for possível. */
export async function prepararImagemDeFundo(arquivo: File): Promise<Blob> {
  if (!arquivo.type.startsWith("image/")) throw new Error("Escolha um arquivo de imagem.");
  let origem: ImageBitmap;
  try {
    origem = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Não foi possível abrir esta imagem. Tente uma foto JPEG ou PNG.");
  }
  try {
    for (const [max, qualidade] of [[LADO_MAXIMO, 0.85], [1600, 0.75], [1280, 0.7]] as const) {
      const blob = await desenhar(origem, max, qualidade);
      if (blob.size <= BYTES_MAXIMOS) return blob;
    }
    throw new Error("Imagem grande demais. Tente outra.");
  } finally {
    origem.close();
  }
}
