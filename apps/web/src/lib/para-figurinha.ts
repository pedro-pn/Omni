/** Bytes em base64 (em pedaços: `String.fromCharCode(...)` com tudo de uma vez estoura a pilha). */
export function paraBase64(dados: ArrayBuffer | Uint8Array): string {
  const bytes = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

export function deBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

/** Imagem → figurinha 512×512 (WebP onde o navegador gera; senão PNG), centralizada, sem cortar; em base64. */
export async function paraFigurinha(arquivo: Blob): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falhou) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falhou(new Error("Não foi possível abrir a imagem."));
      i.src = url;
    });
    const tela = document.createElement("canvas");
    tela.width = 512;
    tela.height = 512;
    const ctx = tela.getContext("2d")!;
    const escala = Math.min(512 / img.width, 512 / img.height);
    const l = Math.round(img.width * escala);
    const a = Math.round(img.height * escala);
    ctx.drawImage(img, Math.round((512 - l) / 2), Math.round((512 - a) / 2), l, a);
    const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/webp", 0.85));
    if (!blob) throw new Error("Não foi possível criar a figurinha.");
    if (blob.size > 1024 * 1024) throw new Error("A figurinha ficou grande demais. Use uma imagem mais simples.");
    return paraBase64(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
