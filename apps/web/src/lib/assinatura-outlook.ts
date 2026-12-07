/**
 * Importar a assinatura do Outlook (0117), no navegador. O Outlook do Windows guarda cada
 * assinatura na pasta %APPDATA%\Microsoft\Signatures: um "Nome.htm" (feito pelo Word) e as imagens
 * numa pasta ao lado ("Nome_arquivos" ou "Nome_files"), citadas no HTML por caminho relativo. A
 * pessoa escolhe a pasta; aqui o Omni acha as assinaturas, lê só o .htm escolhido e as imagens que
 * ele cita, reduz cada imagem ao tamanho em que aparece (o Word guarda fotos grandes) e troca o
 * endereço por "cid:assinatura-N.ext". O servidor limpa o HTML de novo antes de guardar.
 */

export type ArquivoDaPasta = { caminho: string; arquivo: File };
export type AssinaturaNaPasta = { nome: string; caminho: string };
export type ImagemImportada = { cid: string; tipo: "image/png" | "image/jpeg" | "image/gif"; base64: string; bytes: number };
export type AssinaturaLida = { html: string; imagens: ImagemImportada[]; faltando: number };

export const PASTA_DO_OUTLOOK = "%APPDATA%\\Microsoft\\Signatures";
/** Por imagem e no total (o servidor confere de novo). */
export const MAX_IMAGEM = 300 * 1024;
export const MAX_IMAGENS = 600 * 1024;
/** A imagem fica com até o dobro do tamanho em que aparece (tela de alta densidade), no máximo 600 px. */
const ESCALA = 2;
const LADO_MAXIMO = 600;

const normalizar = (caminho: string) => caminho.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();

/** As assinaturas da pasta: cada .htm (o .rtf e o .txt do Outlook ficam de fora). */
export function assinaturasDaPasta(caminhos: string[]): AssinaturaNaPasta[] {
  return caminhos
    .filter((c) => /\.html?$/i.test(c) && !/(_arquivos|_files)\//i.test(c.replace(/\\/g, "/")))
    .map((caminho) => ({ caminho, nome: caminho.replace(/\\/g, "/").split("/").pop()!.replace(/\.html?$/i, "") }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** O caminho (na pasta escolhida) da imagem citada por `src` no .htm em `caminhoDoHtm`; null se não é um arquivo local. */
export function caminhoDaImagem(caminhoDoHtm: string, src: string): string | null {
  const alvo = src.trim();
  if (!alvo || /^(https?|data|cid|mailto|javascript):/i.test(alvo) || alvo.startsWith("//")) return null;
  let relativo = alvo.replace(/^file:\/\/\/?/i, "").split(/[?#]/)[0]!;
  try {
    relativo = decodeURIComponent(relativo);
  } catch {
    // %… solto: vale como está
  }
  const partes = normalizar(caminhoDoHtm).split("/").slice(0, -1);
  for (const p of relativo.replace(/\\/g, "/").split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") partes.pop();
    else partes.push(p.toLowerCase());
  }
  return partes.join("/");
}

/** O charset do .htm (o Word escreve windows-1252 no <meta>); sem ele, windows-1252. */
export function charsetDoHtml(inicio: string): string {
  return /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(inicio)?.[1]?.toLowerCase() ?? "windows-1252";
}

/** Os <img src> do HTML, na ordem, com a largura e a altura de cada um. */
export function imagensDoHtml(html: string): { src: string; largura: number | null; altura: number | null }[] {
  const lista: { src: string; largura: number | null; altura: number | null }[] = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = (nome: string) => new RegExp(`\\s${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const src = attr("src");
    if (!src) continue;
    const num = (nome: string) => {
      const v = attr(nome);
      const n = Number.parseFloat(v?.[1] ?? v?.[2] ?? v?.[3] ?? "");
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    lista.push({ src: src[1] ?? src[2] ?? src[3] ?? "", largura: num("width"), altura: num("height") });
  }
  return lista;
}

/** Troca o src de cada <img> pelo que `trocar` devolver (null: deixa como está). */
export function trocarSrcDasImagens(html: string, trocar: (src: string) => string | null): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) =>
    tag.replace(/(\ssrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i, (tudo, antes: string, a?: string, b?: string, c?: string) => {
      const novo = trocar(a ?? b ?? c ?? "");
      return novo === null ? tudo : `${antes}"${novo}"`;
    }),
  );
}

/** Tamanho final: cabe no dobro do tamanho em que aparece e em 600 px; nunca aumenta. */
export function tamanhoReduzido(natural: { largura: number; altura: number }, exibida: { largura: number | null; altura: number | null }): { largura: number; altura: number } {
  const limites = [1, LADO_MAXIMO / natural.largura, LADO_MAXIMO / natural.altura];
  if (exibida.largura) limites.push((exibida.largura * ESCALA) / natural.largura);
  if (exibida.altura) limites.push((exibida.altura * ESCALA) / natural.altura);
  const f = Math.min(...limites);
  return { largura: Math.max(1, Math.round(natural.largura * f)), altura: Math.max(1, Math.round(natural.altura * f)) };
}

const paraBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
};

const comoBlob = (canvas: HTMLCanvasElement, tipo: string, qualidade?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, tipo, qualidade));

/** Reduz a imagem ao tamanho em que aparece. PNG (mantém a transparência); foto sem transparência, JPEG se ficar menor. */
async function reduzir(arquivo: File, exibida: { largura: number | null; altura: number | null }): Promise<{ blob: Blob; tipo: ImagemImportada["tipo"] }> {
  const tipoOriginal = arquivo.type === "image/jpeg" || arquivo.type === "image/png" || arquivo.type === "image/gif" ? arquivo.type : null;
  const bitmap = await createImageBitmap(arquivo);
  try {
    const alvo = tamanhoReduzido({ largura: bitmap.width, altura: bitmap.height }, exibida);
    const jaServe = alvo.largura === bitmap.width && alvo.altura === bitmap.height;
    // GIF (pode ser animado) e imagem que já está no tamanho: vão como estão, se couberem.
    if (tipoOriginal && (jaServe || tipoOriginal === "image/gif") && arquivo.size <= MAX_IMAGEM) return { blob: arquivo, tipo: tipoOriginal };
    const canvas = document.createElement("canvas");
    canvas.width = alvo.largura;
    canvas.height = alvo.altura;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, alvo.largura, alvo.altura);
    const png = await comoBlob(canvas, "image/png");
    if (!png) throw new Error("Não foi possível ler uma das imagens da assinatura.");
    const opaca = ctx.getImageData(0, 0, alvo.largura, alvo.altura).data.every((v, i) => i % 4 !== 3 || v === 255);
    if (opaca && png.size > 60 * 1024) {
      const jpeg = await comoBlob(canvas, "image/jpeg", 0.9);
      if (jpeg && jpeg.size < png.size) return { blob: jpeg, tipo: "image/jpeg" };
    }
    return { blob: png, tipo: "image/png" };
  } finally {
    bitmap.close();
  }
}

const EXTENSAO = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" } as const;

/** Lê a assinatura escolhida e as imagens dela (só os arquivos que o .htm cita). */
export async function lerAssinaturaDaPasta(assinatura: AssinaturaNaPasta, arquivos: ArquivoDaPasta[]): Promise<AssinaturaLida> {
  const porCaminho = new Map(arquivos.map((a) => [normalizar(a.caminho), a.arquivo]));
  const htm = porCaminho.get(normalizar(assinatura.caminho));
  if (!htm) throw new Error("O arquivo da assinatura não está na pasta escolhida.");
  if (htm.size > 2 * 1024 * 1024) throw new Error("O arquivo da assinatura é grande demais.");
  const bruto = await htm.arrayBuffer();
  const charset = charsetDoHtml(new TextDecoder("latin1").decode(bruto.slice(0, 4096)));
  let html: string;
  try {
    html = new TextDecoder(charset).decode(bruto);
  } catch {
    html = new TextDecoder("windows-1252").decode(bruto);
  }

  const cids = new Map<string, string>();
  const imagens: ImagemImportada[] = [];
  let faltando = 0;
  let total = 0;
  for (const img of imagensDoHtml(html)) {
    const caminho = caminhoDaImagem(assinatura.caminho, img.src);
    if (!caminho || cids.has(caminho)) continue;
    const arquivo = porCaminho.get(caminho);
    if (!arquivo) {
      faltando += 1;
      continue;
    }
    const { blob, tipo } = await reduzir(arquivo, img);
    if (blob.size > MAX_IMAGEM) throw new Error(`A imagem "${arquivo.name}" da assinatura é grande demais, mesmo reduzida.`);
    total += blob.size;
    if (total > MAX_IMAGENS) throw new Error("As imagens da assinatura passam de 600 KB, mesmo reduzidas.");
    const cid = `assinatura-${imagens.length + 1}.${EXTENSAO[tipo]}`;
    cids.set(caminho, cid);
    imagens.push({ cid, tipo, base64: await paraBase64(blob), bytes: blob.size });
    if (imagens.length >= 20) break;
  }
  const comCids = trocarSrcDasImagens(html, (src) => {
    const caminho = caminhoDaImagem(assinatura.caminho, src);
    const cid = caminho ? cids.get(caminho) : undefined;
    return cid ? `cid:${cid}` : null;
  });
  return { html: comCids, imagens, faltando };
}

/** HTML para a prévia antes de guardar: as imagens como data: (o quadro não roda script nem carrega nada de fora). */
export function previaLocal(lida: AssinaturaLida): string {
  // Os <style> do Word (margens do MsoNormal, fontes) e o corpo, sem script.
  const estilos = [...lida.html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]).join("");
  let html = estilos + (/<body\b[^>]*>([\s\S]*)<\/body>/i.exec(lida.html)?.[1] ?? lida.html);
  html = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  for (const img of lida.imagens) html = html.split(`cid:${img.cid}"`).join(`data:${img.tipo};base64,${img.base64}"`);
  return html;
}
