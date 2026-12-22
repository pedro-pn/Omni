import { orientacaoDoJpeg } from "./foto-em-pe.ts";
import { larguraNaMensagem } from "./corpo-email.ts";

/**
 * Imagens do e-mail, no navegador: quais dão miniatura e a preparação das que entram no meio da
 * mensagem (reduzidas a 1600 px, em pé, em PNG/JPEG/GIF, os formatos que todo leitor de e-mail abre).
 */

const COM_MINIATURA = /^image\/(png|jpe?g|gif|webp|bmp|avif)$/i;
export const temMiniatura = (f: File) => COM_MINIATURA.test(f.type);

const LADO_MAXIMO = 1600;
/** PNG acima disto e sem transparência vira JPEG se ficar menor (captura de tela costuma ficar PNG). */
const PNG_GRANDE = 300 * 1024;
const JPEG_GRANDE = 600 * 1024;

const comoDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result));
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(b);
  });
const comoBlob = (c: HTMLCanvasElement, tipo: string, qualidade?: number) => new Promise<Blob | null>((r) => c.toBlob(r, tipo, qualidade));

/** A imagem pronta para o meio da mensagem; erro se o navegador não abre o arquivo. */
export async function prepararImagem(arquivo: File): Promise<{ src: string; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`Não foi possível abrir a imagem "${arquivo.name}". Anexe-a como arquivo.`);
  }
  try {
    const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
    const largura = Math.max(1, Math.round(bitmap.width * escala));
    const altura = Math.max(1, Math.round(bitmap.height * escala));
    const width = larguraNaMensagem(bitmap.width);
    const medidas = { width, height: Math.max(1, Math.round((width * bitmap.height) / bitmap.width)) };
    // GIF pode ser animado: vai como está.
    if (arquivo.type === "image/gif") return { src: await comoDataUrl(arquivo), ...medidas };
    const emPe = arquivo.type !== "image/jpeg" || orientacaoDoJpeg(new Uint8Array(await arquivo.arrayBuffer())) === 1;
    const jaServe = (arquivo.type === "image/png" && arquivo.size <= PNG_GRANDE) || (arquivo.type === "image/jpeg" && arquivo.size <= JPEG_GRANDE);
    if (escala === 1 && emPe && jaServe) return { src: await comoDataUrl(arquivo), ...medidas };
    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, largura, altura);
    const opaca = arquivo.type === "image/jpeg" || ctx.getImageData(0, 0, largura, altura).data.every((v, i) => i % 4 !== 3 || v === 255);
    const jpeg = opaca ? await comoBlob(canvas, "image/jpeg", 0.88) : null;
    const png = arquivo.type === "image/jpeg" ? null : await comoBlob(canvas, "image/png");
    const melhor = !png ? jpeg : jpeg && png.size > PNG_GRANDE && jpeg.size < png.size ? jpeg : png;
    if (!melhor) throw new Error(`Não foi possível preparar a imagem "${arquivo.name}".`);
    return { src: await comoDataUrl(melhor), ...medidas };
  } finally {
    bitmap.close();
  }
}

/** data: → blob: (o navegador não abre data: numa aba nova). Quem chama libera. */
export function blobDoDataUrl(src: string): string {
  const [cabeca, dados = ""] = src.split(",");
  const binario = atob(dados);
  return URL.createObjectURL(new Blob([Uint8Array.from(binario, (c) => c.charCodeAt(0))], { type: /^data:([^;]+)/.exec(cabeca!)?.[1] ?? "image/png" }));
}
