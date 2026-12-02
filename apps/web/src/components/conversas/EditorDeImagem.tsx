import { Check, Crop, Droplets, FlipHorizontal2, Pencil, RectangleHorizontal, RectangleVertical, Redo2, RotateCcwSquare, Send, Smile, Trash2, Type, Undo2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent as EventoDePonteiro, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";

import {
  ALTURA_DA_LINHA,
  aplicar,
  anguloNaImagem,
  anguloNaTela,
  alcaNoPonto,
  cantoDoObjeto,
  centroDoRetangulo,
  comRecente,
  concluirTexto,
  corDoTextoSobre,
  dentroDoRetangulo,
  desfazer,
  distancia,
  edicaoInicial,
  encaixarAngulo,
  espelharNaTela,
  gestoDePinca,
  girarEEscalar,
  girarParaEsquerda,
  imagemParaTela,
  limitarAoRetangulo,
  limitarTamanhoDoObjeto,
  longeDoUltimo,
  matrizDaOrientacao,
  matrizDaVista,
  meiaCaixaDoEmoji,
  meiaCaixaDoTexto,
  moverRecorte,
  multiplicar,
  nomeDeSaida,
  novoHistorico,
  novoId,
  ORIENTACAO_INICIAL,
  orientacaoIgual,
  pontoDaAlca,
  pontoNoObjeto,
  PROPORCOES,
  proporcaoInvertivel,
  QUALIDADE_JPEG,
  recorteComProporcao,
  redimensionarRecorte,
  refazer,
  registrar,
  retanguloDeOrientado,
  retanguloIgual,
  retanguloInteiro,
  retanguloNaTela,
  retanguloParaOrientado,
  retanguloPorMatriz,
  retratoDepoisDeGirar,
  rotuloDaProporcao,
  tamanhoDeSaida,
  tamanhoOrientado,
  telaParaImagem,
  telaParaOrientado,
  temTransparencia,
  tipoDeSaida,
  trocarObjeto,
  tirarObjeto,
  valorDaProporcao,
  vistaParaCaber,
  type Alca,
  type Edicao,
  type Historico,
  type Objeto,
  type ObjetoTexto,
  type Orientacao,
  type Ponto,
  type Proporcao,
  type Retangulo,
  type Tamanho,
  type TextoEmEdicao,
  type Traco,
  type Vista,
} from "../../lib/editor-imagem.ts";
import { orientacaoDoJpeg, tamanhoDoJpeg, transformacaoDoExif, trocaLados } from "../../lib/foto-em-pe.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Editor de imagem antes de mandar, como o do WhatsApp Web (02/12/2026): recortar e girar
 * (proporções, girar, espelhar), desenhar, texto, emoji e desfocar, com desfazer/refazer em tudo.
 * A imagem é desenhada num canvas a partir de um ImageBitmap (sem endereço blob: num <img>);
 * tudo o que a pessoa põe fica em coordenadas da imagem (contas em lib/editor-imagem.ts). No fim,
 * o arquivo é gerado no tamanho real (lado maior até 4096 px). Sem nenhuma mudança, devolve o
 * arquivo original, sem regravar.
 */

type Props = {
  arquivo: Blob;
  nome: string;
  aoCancelar: () => void;
  aoConcluir: (editado: File) => void | Promise<void>;
  rotuloConcluir?: string;
  legenda?: { valor: string; aoMudar: (v: string) => void };
};

const CORES: readonly { nome: string; valor: string }[] = [
  { nome: "Branco", valor: "#ffffff" },
  { nome: "Preto", valor: "#000000" },
  { nome: "Vermelho", valor: "#ff3b30" },
  { nome: "Laranja", valor: "#ff9500" },
  { nome: "Amarelo", valor: "#ffcc00" },
  { nome: "Verde", valor: "#34c759" },
  { nome: "Azul", valor: "#0a84ff" },
  { nome: "Roxo", valor: "#af52de" },
  { nome: "Rosa", valor: "#ff2d55" },
];
const ESPESSURAS_CANETA = [3, 6, 12] as const;
const ESPESSURAS_DESFOQUE = [16, 32, 56] as const;
const NOMES_ESPESSURA = ["Fino", "Médio", "Grosso"] as const;
/** Tamanho na tela de um texto ou emoji recém-criado (px CSS). */
const TEXTO_NA_TELA = 30;
const EMOJI_NA_TELA = 72;
const MARGEM = 8;
const MARGEM_RECORTE = 24;
const RECORTE_MINIMO_NA_TELA = 40;
const RAIO_DA_ALCA = 11;

const fonteDoTexto = (px: number) => `600 ${px}px Poppins, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
const FAMILIA_EMOJI = `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
const fonteDoEmoji = (px: number) => `${px}px ${FAMILIA_EMOJI}`;

// ——— Abrir a imagem ———

type Cena = {
  fonte: CanvasImageSource;
  tamanho: Tamanho;
  /** A imagem muito reduzida e ampliada de novo: o desfoque é ela, onde a pessoa passou o pincel. */
  borrada: HTMLCanvasElement;
  transparente: boolean;
  liberar: () => void;
};

function novaTela(largura: number, altura: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(largura));
  c.height = Math.max(1, Math.round(altura));
  return c;
}

/** Solta a memória do canvas na hora (o Safari do iPhone segura até a coleta de lixo). */
function esvaziar(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}

async function decodificar(arquivo: Blob): Promise<{ fonte: CanvasImageSource; largura: number; altura: number; liberar: () => void }> {
  try {
    const bmp = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    return { fonte: bmp, largura: bmp.width, altura: bmp.height, liberar: () => bmp.close() };
  } catch {
    // Navegador sem createImageBitmap para este arquivo: o <img> (a CSP libera blob: em img-src).
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { fonte: img, largura: img.naturalWidth, altura: img.naturalHeight, liberar: () => {} };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function abrirCena(arquivo: Blob): Promise<Cena> {
  const cabeca = new Uint8Array(await arquivo.slice(0, 256 * 1024).arrayBuffer());
  const jpeg = cabeca[0] === 0xff && cabeca[1] === 0xd8;
  const exif = jpeg ? orientacaoDoJpeg(cabeca) : 1;
  const cru = jpeg ? tamanhoDoJpeg(cabeca) : null;
  const d = await decodificar(arquivo);
  // O navegador aplica o EXIF ao abrir. Se não aplicou (os lados não trocaram onde deviam), o giro é feito aqui.
  const girarAqui = trocaLados(exif) && !!cru && cru.largura !== cru.altura && d.largura === cru.largura && d.altura === cru.altura;
  const [l, a] = girarAqui ? [d.altura, d.largura] : [d.largura, d.altura];
  if (!l || !a) throw new Error("Imagem vazia.");
  const saida = tamanhoDeSaida({ largura: l, altura: a });
  let fonte = d.fonte;
  let liberar = d.liberar;
  if (girarAqui || saida.escala < 1) {
    const c = novaTela(saida.largura, saida.altura);
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Sem canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.scale(c.width / l, c.height / a);
    if (girarAqui) ctx.transform(...transformacaoDoExif(exif, d.largura, d.altura));
    ctx.drawImage(d.fonte, 0, 0, d.largura, d.altura);
    d.liberar();
    fonte = c;
    liberar = () => esvaziar(c);
  }
  const tamanho = { largura: saida.largura, altura: saida.altura };
  const borrada = criarBorrada(fonte, tamanho);
  const transparente = !jpeg && verTransparencia(fonte, tamanho);
  return {
    fonte,
    tamanho,
    borrada,
    transparente,
    liberar: () => {
      liberar();
      esvaziar(borrada);
    },
  };
}

/** Reduz pela metade a cada passo (média de verdade) e amplia um pouco: duas interpolações dão um desfoque liso. */
function criarBorrada(fonte: CanvasImageSource, t: Tamanho): HTMLCanvasElement {
  let atual: CanvasImageSource = fonte;
  let l = t.largura;
  let a = t.altura;
  const soltar: HTMLCanvasElement[] = [];
  while (Math.max(l, a) > 80) {
    l = Math.max(1, Math.round(l / 2));
    a = Math.max(1, Math.round(a / 2));
    const c = novaTela(l, a);
    const ctx = c.getContext("2d");
    if (!ctx) break;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(atual, 0, 0, l, a);
    soltar.push(c);
    atual = c;
  }
  const final = novaTela(l * 4, a * 4);
  const ctx = final.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(atual, 0, 0, final.width, final.height);
  }
  soltar.forEach(esvaziar);
  return final;
}

function verTransparencia(fonte: CanvasImageSource, t: Tamanho): boolean {
  try {
    const k = Math.min(1, 256 / Math.max(t.largura, t.altura));
    const c = novaTela(t.largura * k, t.altura * k);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(fonte, 0, 0, c.width, c.height);
    const sim = temTransparencia(ctx.getImageData(0, 0, c.width, c.height).data);
    esvaziar(c);
    return sim;
  } catch {
    return false;
  }
}

// ——— Medir e desenhar ———

let medidor: CanvasRenderingContext2D | null = null;
let caixas = new WeakMap<Objeto, Tamanho>();

/** Meia caixa do objeto, em pixels da imagem. */
function meiaCaixa(o: Objeto): Tamanho {
  const guardada = caixas.get(o);
  if (guardada) return guardada;
  let meia: Tamanho;
  if (o.tipo === "emoji") meia = meiaCaixaDoEmoji(o.tamanho);
  else {
    medidor ??= document.createElement("canvas").getContext("2d");
    if (medidor) medidor.font = fonteDoTexto(100);
    const larguras = o.texto.split("\n").map((linha) => (medidor ? medidor.measureText(linha).width / 100 : linha.length * 0.6));
    meia = meiaCaixaDoTexto(larguras, o.tamanho);
  }
  caixas.set(o, meia);
  return meia;
}

function caminhoArredondado(ctx: CanvasRenderingContext2D, x: number, y: number, l: number, a: number, raio: number) {
  const r = Math.min(raio, l / 2, a / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + l, y, x + l, y + a, r);
  ctx.arcTo(x + l, y + a, x, y + a, r);
  ctx.arcTo(x, y + a, x, y, r);
  ctx.arcTo(x, y, x + l, y, r);
  ctx.closePath();
}

function tracar(ctx: CanvasRenderingContext2D, t: Traco, cor: string) {
  const p = t.pontos;
  const n = p.length / 2;
  if (!n) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = t.espessura;
  ctx.strokeStyle = cor;
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  if (n === 1) ctx.lineTo(p[0]! + 0.01, p[1]!);
  else {
    // Curvas pelos pontos médios: a linha sai lisa mesmo com poucos pontos.
    for (let i = 1; i < n - 1; i++) {
      const x = p[2 * i]!;
      const y = p[2 * i + 1]!;
      ctx.quadraticCurveTo(x, y, (x + p[2 * i + 2]!) / 2, (y + p[2 * i + 3]!) / 2);
    }
    ctx.lineTo(p[2 * n - 2]!, p[2 * n - 1]!);
  }
  ctx.stroke();
}

/** O objeto centrado na origem, em pixels da imagem (quem chama já pôs a posição, o giro e a escala). */
function desenharObjeto(ctx: CanvasRenderingContext2D, o: Objeto) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (o.tipo === "emoji") {
    ctx.font = fonteDoEmoji(o.tamanho);
    ctx.fillStyle = "#000000";
    ctx.fillText(o.emoji, 0, o.tamanho * 0.04);
    return;
  }
  const linhas = o.texto.split("\n");
  if (o.fundo) {
    const meia = meiaCaixa(o);
    ctx.fillStyle = o.cor;
    caminhoArredondado(ctx, -meia.largura, -meia.altura, meia.largura * 2, meia.altura * 2, o.tamanho * 0.3);
    ctx.fill();
  }
  ctx.font = fonteDoTexto(o.tamanho);
  ctx.fillStyle = o.fundo ? corDoTextoSobre(o.cor) : o.cor;
  const passo = ALTURA_DA_LINHA * o.tamanho;
  linhas.forEach((linha, i) => ctx.fillText(linha, 0, (i - (linhas.length - 1) / 2) * passo));
}

type OpcoesDoDesenho = {
  dpr: number;
  /** Mostra só o recorte (fora do modo de recorte e no arquivo final). */
  recortar: boolean;
  fundo: string | null;
  esconder: string | null;
  mascara: () => HTMLCanvasElement | null;
  /** A imagem já desenhada nesta vista (na tela, para não redesenhar a imagem grande a cada toque). */
  camada: HTMLCanvasElement | null;
};

/** A mesma cena na tela e no arquivo final: imagem, desfoque, traços, textos e emojis. */
function desenharCena(ctx: CanvasRenderingContext2D, cena: Cena, e: Edicao, vista: Vista, op: OpcoesDoDesenho) {
  const { largura: W, altura: H } = cena.tamanho;
  const naTela = multiplicar([op.dpr, 0, 0, op.dpr, 0, 0], matrizDaVista(vista));
  const m = multiplicar(naTela, matrizDaOrientacao(cena.tamanho, e.orientacao));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  if (op.recortar) {
    const r = retanguloPorMatriz(retanguloParaOrientado(e.recorte, cena.tamanho, e.orientacao), naTela);
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.largura, r.altura);
    ctx.clip();
    if (op.fundo) {
      ctx.fillStyle = op.fundo;
      ctx.fillRect(r.x, r.y, r.largura, r.altura);
    }
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (op.camada) ctx.drawImage(op.camada, 0, 0);
  else {
    ctx.setTransform(...m);
    ctx.drawImage(cena.fonte, 0, 0, W, H);
  }
  const desfoques = e.tracos.filter((t) => t.tipo === "desfoque");
  const mascara = desfoques.length ? op.mascara() : null;
  const mx = mascara?.getContext("2d");
  if (mascara && mx) {
    mx.setTransform(1, 0, 0, 1, 0, 0);
    mx.globalCompositeOperation = "source-over";
    mx.clearRect(0, 0, mascara.width, mascara.height);
    mx.setTransform(...m);
    for (const t of desfoques) tracar(mx, t, "#000000");
    mx.globalCompositeOperation = "source-in";
    mx.imageSmoothingEnabled = true;
    mx.imageSmoothingQuality = "high";
    mx.drawImage(cena.borrada, 0, 0, W, H);
    mx.globalCompositeOperation = "source-over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(mascara, 0, 0);
  }
  ctx.setTransform(...m);
  for (const t of e.tracos) if (t.tipo === "caneta") tracar(ctx, t, t.cor);
  const k = vista.escala * op.dpr;
  for (const o of e.objetos) {
    if (o.id === op.esconder) continue;
    const c = aplicar(m, o.centro);
    const th = anguloNaTela(o.angulo, e.orientacao);
    ctx.setTransform(k * Math.cos(th), k * Math.sin(th), -k * Math.sin(th), k * Math.cos(th), c.x, c.y);
    desenharObjeto(ctx, o);
  }
  ctx.restore();
}

/** Posição, meia caixa e giro do objeto na tela (px CSS). */
function objetoNaTela(o: Objeto, vista: Vista, t: Tamanho, orientacao: Orientacao) {
  const meia = meiaCaixa(o);
  return {
    centro: imagemParaTela(o.centro, vista, t, orientacao),
    meia: { largura: meia.largura * vista.escala, altura: meia.altura * vista.escala },
    angulo: anguloNaTela(o.angulo, orientacao),
  };
}

function desenharSelecao(ctx: CanvasRenderingContext2D, s: ReturnType<typeof objetoNaTela>, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cantos = (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const
  ).map(([sx, sy]) => cantoDoObjeto(s.centro, s.meia, s.angulo, sx, sy));
  ctx.beginPath();
  cantos.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.setLineDash([]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.stroke();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.setLineDash([]);
  const bolinha = (p: Ponto) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, RAIO_DA_ALCA, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.stroke();
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
  };
  // Apagar (em cima à esquerda): um ×.
  const apagar = cantos[0]!;
  bolinha(apagar);
  ctx.beginPath();
  ctx.moveTo(apagar.x - 4, apagar.y - 4);
  ctx.lineTo(apagar.x + 4, apagar.y + 4);
  ctx.moveTo(apagar.x + 4, apagar.y - 4);
  ctx.lineTo(apagar.x - 4, apagar.y + 4);
  ctx.stroke();
  // Girar e redimensionar (embaixo à direita): uma seta em volta.
  const girar = cantos[2]!;
  bolinha(girar);
  ctx.beginPath();
  ctx.arc(girar.x, girar.y, 5, -Math.PI * 0.9, Math.PI * 0.6);
  ctx.stroke();
  const ponta = { x: girar.x + 5 * Math.cos(Math.PI * 0.6), y: girar.y + 5 * Math.sin(Math.PI * 0.6) };
  ctx.beginPath();
  ctx.moveTo(ponta.x - 3.5, ponta.y - 0.5);
  ctx.lineTo(ponta.x, ponta.y);
  ctx.lineTo(ponta.x + 0.5, ponta.y - 3.5);
  ctx.stroke();
}

function desenharMoldura(ctx: CanvasRenderingContext2D, r: Retangulo, palco: Tamanho, dpr: number, arrastando: boolean) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.beginPath();
  ctx.rect(0, 0, palco.largura, palco.altura);
  ctx.rect(r.x, r.y, r.largura, r.altura);
  ctx.fill("evenodd");
  if (arrastando) {
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const f of [1 / 3, 2 / 3]) {
      ctx.moveTo(r.x + r.largura * f, r.y);
      ctx.lineTo(r.x + r.largura * f, r.y + r.altura);
      ctx.moveTo(r.x, r.y + r.altura * f);
      ctx.lineTo(r.x + r.largura, r.y + r.altura * f);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1;
  ctx.strokeRect(r.x, r.y, r.largura, r.altura);
  // Cantos em L e o meio de cada lado, mais grossos (onde se pega).
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.lineCap = "square";
  const c = Math.min(20, r.largura / 3, r.altura / 3);
  const x1 = r.x + r.largura;
  const y1 = r.y + r.altura;
  ctx.beginPath();
  for (const [x, y, sx, sy] of [
    [r.x, r.y, 1, 1],
    [x1, r.y, -1, 1],
    [x1, y1, -1, -1],
    [r.x, y1, 1, -1],
  ] as const) {
    ctx.moveTo(x + sx * c, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * c);
  }
  const mx = r.x + r.largura / 2;
  const my = r.y + r.altura / 2;
  const b = Math.min(10, r.largura / 6, r.altura / 6);
  ctx.moveTo(mx - b, r.y);
  ctx.lineTo(mx + b, r.y);
  ctx.moveTo(mx - b, y1);
  ctx.lineTo(mx + b, y1);
  ctx.moveTo(r.x, my - b);
  ctx.lineTo(r.x, my + b);
  ctx.moveTo(x1, my - b);
  ctx.lineTo(x1, my + b);
  ctx.stroke();
}

async function exportar(cena: Cena, e: Edicao, nome: string): Promise<File> {
  await document.fonts?.ready;
  const rO = retanguloParaOrientado(e.recorte, cena.tamanho, e.orientacao);
  const saida = tamanhoDeSaida(rO);
  const tipo = tipoDeSaida(cena.transparente);
  const tela = novaTela(saida.largura, saida.altura);
  let mascara: HTMLCanvasElement | null = null;
  try {
    const ctx = tela.getContext("2d");
    if (!ctx) throw new Error("Sem canvas.");
    const vista: Vista = { escala: saida.escala, origem: { x: rO.x, y: rO.y }, deslocamento: { x: 0, y: 0 } };
    desenharCena(ctx, cena, e, vista, {
      dpr: 1,
      recortar: true,
      fundo: tipo === "image/jpeg" ? "#ffffff" : null,
      esconder: null,
      mascara: () => (mascara ??= novaTela(tela.width, tela.height)),
      camada: null,
    });
    const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, tipo, QUALIDADE_JPEG));
    if (!blob) throw new Error("Sem arquivo.");
    return new File([blob], nomeDeSaida(nome, tipo), { type: tipo, lastModified: Date.now() });
  } finally {
    esvaziar(tela);
    if (mascara) esvaziar(mascara);
  }
}

// ——— Emojis ———

const EMOJIS: readonly { nome: string; icone: string; emojis: string }[] = [
  {
    nome: "Rostos",
    icone: "😀",
    emojis:
      "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤭 🤔 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😴 😷 🤒 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 😮 😲 😳 🥺 😢 😭 😱 😤 😡 🤬",
  },
  { nome: "Gestos", icone: "👍", emojis: "👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 👋 🤝 🙏 👏 🙌 💪 👀 🫡 🫶 ✍️ 👷 🧑‍🔧" },
  { nome: "Símbolos", icone: "❤️", emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ✨ ⭐ 🔥 💥 🎉 ✅ ❌ ⚠️ 🚫 ⛔ ❗ ❓ 💯 🔴 🟠 🟡 🟢 🔵 ➡️ ⬅️ ⬆️ ⬇️ 🔄 📍 📌 🎯" },
  { nome: "Trabalho", icone: "🛠️", emojis: "🛠️ 🔧 🔩 ⚙️ 🧰 🔨 🧪 🧯 🛢️ ⛽ 🚚 🚛 🏗️ 🏭 🚢 📦 📋 📄 📊 📈 📅 ⏰ 💼 💰 📞 📱 💻 📷 🔒 🔑 💡 🔋 🔌" },
];
// A mesma lista do painel de emojis da conversa (Emojis.tsx).
const CHAVE_RECENTES = "omni:emojis-recentes";

function lerRecentes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_RECENTES) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === "string").slice(0, 24) : [];
  } catch {
    return [];
  }
}

function guardarRecente(emoji: string) {
  try {
    localStorage.setItem(CHAVE_RECENTES, JSON.stringify(comRecente(lerRecentes(), emoji)));
  } catch {
    // Sem armazenamento: só não lembra.
  }
}

function PainelDeEmojis({ aoEscolher }: { aoEscolher: (emoji: string) => void }) {
  const [recentes] = useState(lerRecentes);
  const [aba, setAba] = useState(recentes.length ? -1 : 0);
  const lista = aba === -1 ? recentes : EMOJIS[aba]!.emojis.split(" ");
  const tab = (ativo: boolean) => `flex-1 rounded py-1 text-lg ${ativo ? "bg-white/15" : "hover:bg-white/10"}`;
  return (
    <div
      role="dialog"
      aria-label="Emojis"
      className="absolute left-1/2 top-2 z-20 w-[min(22rem,calc(100%-1rem))] -translate-x-1/2 rounded-lg border border-white/10 bg-[#1d221e] text-white shadow-xl"
      style={{ fontFamily: FAMILIA_EMOJI }}
    >
      <div role="tablist" aria-label="Categorias" className="flex gap-0.5 border-b border-white/10 p-1">
        {recentes.length > 0 && (
          <button type="button" role="tab" aria-selected={aba === -1} aria-label="Recentes" title="Recentes" onClick={() => setAba(-1)} className={tab(aba === -1)}>
            🕘
          </button>
        )}
        {EMOJIS.map((c, i) => (
          <button key={c.nome} type="button" role="tab" aria-selected={aba === i} aria-label={c.nome} title={c.nome} onClick={() => setAba(i)} className={tab(aba === i)}>
            {c.icone}
          </button>
        ))}
      </div>
      <div className="grid max-h-60 grid-cols-8 gap-0.5 overflow-y-auto p-1.5">
        {lista.map((e) => (
          <button key={e} type="button" onClick={() => aoEscolher(e)} aria-label={e} className="flex aspect-square items-center justify-center rounded text-2xl hover:bg-white/10">
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

// ——— Peças da barra ———

const BOTAO = "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-35";
const ETIQUETA = "rounded-full px-3 py-1.5 text-sm font-medium transition-colors";
/** Cor e fundo do botão (ligado: branco com ícone preto, como a ferramenta ativa do WhatsApp). */
const estado = (ativo?: boolean) => (ativo ? "bg-white text-black" : "text-white hover:bg-white/15 disabled:hover:bg-transparent");

function BotaoFerramenta({ rotulo, dica, ativo, disabled, onClick, children }: { rotulo: string; dica?: string; ativo?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={rotulo} title={dica ?? rotulo} aria-pressed={ativo} className={`${BOTAO} ${estado(ativo)}`}>
      {children}
    </button>
  );
}

function Paleta({ cor, aoEscolher }: { cor: string; aoEscolher: (cor: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Cor" className="flex flex-wrap items-center justify-center gap-1.5">
      {CORES.map((c) => (
        <button
          key={c.valor}
          type="button"
          role="radio"
          aria-checked={cor === c.valor}
          aria-label={c.nome}
          title={c.nome}
          onClick={() => aoEscolher(c.valor)}
          className={`size-7 shrink-0 rounded-full border-2 transition-transform ${cor === c.valor ? "scale-110 border-white" : "border-white/30 hover:border-white/70"}`}
          style={{ backgroundColor: c.valor }}
        />
      ))}
    </div>
  );
}

function Espessuras({ valores, atual, aoEscolher, rotulo }: { valores: readonly number[]; atual: number; aoEscolher: (i: number) => void; rotulo: string }) {
  const maior = Math.max(...valores);
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex items-center gap-1">
      {valores.map((v, i) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={atual === i}
          aria-label={NOMES_ESPESSURA[i] ?? String(v)}
          title={NOMES_ESPESSURA[i]}
          onClick={() => aoEscolher(i)}
          className={`flex size-9 items-center justify-center rounded-full ${atual === i ? "bg-white/25" : "hover:bg-white/10"}`}
        >
          <span className="rounded-full bg-white" style={{ width: 4 + (14 * v) / maior, height: 4 + (14 * v) / maior }} />
        </button>
      ))}
    </div>
  );
}

function BotaoFundo({ ativo, onClick }: { ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={ativo} aria-label="Fundo do texto" title="Fundo do texto" className={`${BOTAO} ${estado()}`}>
      <span className={`flex size-6 items-center justify-center rounded text-sm font-bold ${ativo ? "bg-white text-black" : "border-2 border-white"}`}>A</span>
    </button>
  );
}

// Eventos do React sobem pela árvore dos componentes mesmo saindo do portal: o editor não deixa
// cliques, teclas, envio de formulário e arrastar chegarem à conversa por trás.
const parar = (e: SyntheticEvent) => e.stopPropagation();
const ISOLAR = {
  onClick: parar,
  onDoubleClick: parar,
  onPointerDown: parar,
  onPointerUp: parar,
  onMouseDown: parar,
  onKeyDown: parar,
  onKeyUp: parar,
  onContextMenu: parar,
  onPaste: parar,
  onFocus: parar,
  onBlur: parar,
  onChange: parar,
  onInput: parar,
  onWheel: parar,
  onDragEnter: (e: SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  },
  onDragOver: (e: SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  },
  onDrop: (e: SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  },
};

const MOLDURA = "fixed inset-0 z-[60] flex flex-col bg-[#0b0d0c] text-white outline-none";

// ——— O editor ———

export function EditorDeImagem(props: Props) {
  const [cena, setCena] = useState<Cena | null>(null);
  const [falhou, setFalhou] = useState(false);
  const { arquivo, aoCancelar } = props;
  useEffect(() => {
    let vivo = true;
    let aberta: Cena | null = null;
    setCena(null);
    setFalhou(false);
    abrirCena(arquivo).then(
      (c) => {
        if (vivo) {
          aberta = c;
          setCena(c);
        } else c.liberar();
      },
      () => vivo && setFalhou(true),
    );
    return () => {
      vivo = false;
      aberta?.liberar();
    };
  }, [arquivo]);
  // Esc fecha enquanto abre (depois, quem cuida é o editor).
  const pronto = !!cena;
  useEffect(() => {
    if (pronto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      aoCancelar();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [pronto, aoCancelar]);
  if (typeof document === "undefined") return null;
  return createPortal(
    cena ? (
      <Editor cena={cena} {...props} />
    ) : (
      <div role="dialog" aria-modal="true" aria-label="Editar imagem" className={MOLDURA} {...ISOLAR}>
        <div className="flex shrink-0 items-center px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button type="button" onClick={aoCancelar} aria-label="Fechar" title="Fechar" className={`${BOTAO} ${estado()}`}>
            <X size={22} aria-hidden />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          {falhou ? (
            <>
              <p role="alert">Não foi possível abrir a imagem.</p>
              <button type="button" onClick={aoCancelar} className={`${ETIQUETA} ${estado()} border border-white/30`}>
                Fechar
              </button>
            </>
          ) : (
            <Carregando rotulo="Abrindo a imagem" tamanho="lg" />
          )}
        </div>
      </div>
    ),
    document.body,
  );
}

type Ferramenta = "recortar" | "desenhar" | "desfocar" | null;
type Rascunho = { recorte: Retangulo; orientacao: Orientacao; proporcao: Proporcao; retrato: boolean };
type Gesto =
  | { tipo: "traco"; ponteiro: number; traco: Traco; previa: Edicao }
  | { tipo: "mover"; ponteiro: number; id: string; inicio: Ponto; centroTela: Ponto; objeto: Objeto; movido: boolean; jaSelecionado: boolean; previa: Edicao | null }
  | { tipo: "girar"; ponteiro: number; id: string; inicio: Ponto; centroTela: Ponto; objeto: Objeto; previa: Edicao | null }
  | { tipo: "pinca"; ponteiros: [number, number]; id: string; a0: Ponto; b0: Ponto; centroTela: Ponto; objeto: Objeto; previa: Edicao | null }
  | { tipo: "recorte"; ponteiro: number; alca: Alca | "mover"; inicio: Ponto; retangulo: Retangulo; previa: Retangulo | null };

const CURSORES: Record<Alca | "mover", string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize", mover: "move" };

function Editor({ cena, arquivo, nome, aoCancelar, aoConcluir, rotuloConcluir = "Concluir", legenda }: Props & { cena: Cena }) {
  const [inicial] = useState(() => edicaoInicial(cena.tamanho));
  const [historico, setHistorico] = useState<Historico<Edicao>>(() => novoHistorico(inicial));
  const [ferramenta, setFerramenta] = useState<Ferramenta>(null);
  const [corCaneta, setCorCaneta] = useState(CORES[2]!.valor);
  const [espCaneta, setEspCaneta] = useState(1);
  const [espDesfoque, setEspDesfoque] = useState(1);
  const [corTexto, setCorTexto] = useState(CORES[0]!.valor);
  const [fundoTexto, setFundoTexto] = useState(false);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [editando, setEditando] = useState<TextoEmEdicao | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [emojis, setEmojis] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [palco, setPalco] = useState<Tamanho>({ largura: 0, altura: 0 });

  const raiz = useRef<HTMLDivElement>(null);
  const palcoRef = useRef<HTMLDivElement>(null);
  const telaRef = useRef<HTMLCanvasElement>(null);
  const gesto = useRef<Gesto | null>(null);
  const ponteiros = useRef(new Map<number, Ponto>());
  const quadro = useRef(0);
  const camada = useRef<{ tela: HTMLCanvasElement; chave: string } | null>(null);
  const mascara = useRef<HTMLCanvasElement | null>(null);
  const perguntando = useRef(false);
  const ocupado = useRef(false);
  const montado = useRef(true);

  const edicao = historico.presente;
  const t = cena.tamanho;
  // Recortando: a imagem inteira (com folga para as alças); fora dele, só o recorte.
  const vista = rascunho
    ? vistaParaCaber({ x: 0, y: 0, ...tamanhoOrientado(t, rascunho.orientacao) }, palco, MARGEM_RECORTE)
    : vistaParaCaber(retanguloParaOrientado(edicao.recorte, t, edicao.orientacao), palco, MARGEM);
  const objSelecionado = rascunho || ferramenta ? null : (edicao.objetos.find((o) => o.id === selecionado) ?? null);
  const alterado = edicao !== inicial || !!editando?.texto.trim() || (!!rascunho && (!orientacaoIgual(rascunho.orientacao, edicao.orientacao) || !retanguloIgual(rascunho.recorte, edicao.recorte)));

  // O desenho lê o que está valendo por aqui (os toques pedem um quadro sem renderizar o React).
  const atual = useRef({ cena, edicao, rascunho, vista, palco, selecionado: objSelecionado?.id ?? null, escondido: editando?.id ?? null });

  const desenhar = () => {
    const tela = telaRef.current;
    const r = atual.current;
    if (!tela || !r.palco.largura || !r.palco.altura) return;
    try {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const l = Math.round(r.palco.largura * dpr);
      const a = Math.round(r.palco.altura * dpr);
      if (tela.width !== l) tela.width = l;
      if (tela.height !== a) tela.height = a;
      const ctx = tela.getContext("2d");
      if (!ctx) return;
      const g = gesto.current;
      let e = g && g.tipo !== "recorte" && g.previa ? g.previa : r.edicao;
      if (r.rascunho) e = { ...e, recorte: g?.tipo === "recorte" && g.previa ? g.previa : r.rascunho.recorte, orientacao: r.rascunho.orientacao };
      // A imagem grande vai para uma camada do tamanho da tela, refeita só quando a vista muda.
      const m = multiplicar([dpr, 0, 0, dpr, 0, 0], multiplicar(matrizDaVista(r.vista), matrizDaOrientacao(r.cena.tamanho, e.orientacao)));
      const chave = `${l}x${a}:${m.join(",")}`;
      if (camada.current?.chave !== chave) {
        const c = camada.current?.tela ?? document.createElement("canvas");
        c.width = l;
        c.height = a;
        const cx = c.getContext("2d");
        if (cx) {
          cx.setTransform(...m);
          cx.imageSmoothingEnabled = true;
          cx.imageSmoothingQuality = "high";
          cx.drawImage(r.cena.fonte, 0, 0, r.cena.tamanho.largura, r.cena.tamanho.altura);
        }
        camada.current = { tela: c, chave };
      }
      desenharCena(ctx, r.cena, e, r.vista, {
        dpr,
        recortar: !r.rascunho,
        fundo: null,
        esconder: r.escondido,
        camada: camada.current.tela,
        mascara: () => {
          const c = (mascara.current ??= document.createElement("canvas"));
          if (c.width !== l) c.width = l;
          if (c.height !== a) c.height = a;
          return c;
        },
      });
      if (r.rascunho) {
        const rTela = retanguloNaTela(retanguloParaOrientado(e.recorte, r.cena.tamanho, e.orientacao), r.vista);
        desenharMoldura(ctx, rTela, r.palco, dpr, g?.tipo === "recorte");
      } else if (r.selecionado && !r.escondido) {
        const o = e.objetos.find((x) => x.id === r.selecionado);
        if (o) desenharSelecao(ctx, objetoNaTela(o, r.vista, r.cena.tamanho, e.orientacao), dpr);
      }
    } catch {
      // Imagem já liberada (o editor está fechando): nada a desenhar.
    }
  };
  const pedirDesenho = () => {
    if (quadro.current) return;
    quadro.current = requestAnimationFrame(() => {
      quadro.current = 0;
      desenhar();
    });
  };

  useLayoutEffect(() => {
    atual.current = { cena, edicao, rascunho, vista, palco, selecionado: objSelecionado?.id ?? null, escondido: editando?.id ?? null };
    pedirDesenho();
  });

  // Tamanho do palco.
  useLayoutEffect(() => {
    const el = palcoRef.current;
    if (!el) return;
    const medir = () => setPalco((p) => (p.largura === el.clientWidth && p.altura === el.clientHeight ? p : { largura: el.clientWidth, altura: el.clientHeight }));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    const dpr = () => pedirDesenho();
    window.addEventListener("resize", dpr);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", dpr);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A letra do texto (Poppins) pode chegar depois do primeiro desenho: mede e desenha de novo.
  useEffect(() => {
    let vivo = true;
    void document.fonts
      ?.load(fonteDoTexto(32))
      .then(() => {
        if (!vivo) return;
        caixas = new WeakMap();
        pedirDesenho();
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Foco no editor ao abrir; volta para onde estava ao fechar. Solta a memória dos canvas.
  useEffect(() => {
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    raiz.current?.focus();
    montado.current = true;
    return () => {
      montado.current = false;
      cancelAnimationFrame(quadro.current);
      quadro.current = 0;
      if (camada.current) esvaziar(camada.current.tela);
      if (mascara.current) esvaziar(mascara.current);
      antes?.focus();
    };
  }, []);

  const registrarEdicao = (nova: Edicao) => setHistorico((h) => registrar(h, nova));

  const fechar = async () => {
    if (perguntando.current || ocupado.current) return;
    if (!alterado) return aoCancelar();
    perguntando.current = true;
    const ok = await confirmar("Descartar as alterações?", { confirmar: "Descartar", perigo: true });
    perguntando.current = false;
    if (ok) aoCancelar();
    else raiz.current?.focus();
  };

  const voltar = () => {
    if (gesto.current || editando || rascunho || ocupado.current) return;
    setHistorico(desfazer);
  };
  const avancar = () => {
    if (gesto.current || editando || rascunho || ocupado.current) return;
    setHistorico(refazer);
  };

  const apagarObjeto = (id: string) => {
    registrarEdicao(tirarObjeto(edicao, id));
    setSelecionado(null);
  };

  const escolherFerramenta = (f: "desenhar" | "desfocar") => {
    setEmojis(false);
    setSelecionado(null);
    setFerramenta((x) => (x === f ? null : f));
  };

  // ——— Texto ———
  const novoTexto = () => {
    setEmojis(false);
    setFerramenta(null);
    setEditando({ id: null, texto: "", cor: corTexto, fundo: fundoTexto });
  };
  const abrirEdicao = (o: ObjetoTexto) => {
    setEmojis(false);
    setSelecionado(o.id);
    setEditando({ id: o.id, texto: o.texto, cor: o.cor, fundo: o.fundo });
  };
  /** Fecha a edição do texto e devolve a edição que fica (para concluir na hora, sem esperar o React). */
  const concluirEdicao = (): Edicao => {
    if (!editando) return edicao;
    const r = concluirTexto(edicao, editando, (texto) => ({
      id: novoId(),
      tipo: "texto",
      texto,
      cor: editando.cor,
      fundo: editando.fundo,
      centro: centroDoRetangulo(edicao.recorte),
      tamanho: limitarTamanhoDoObjeto(TEXTO_NA_TELA / vista.escala, vista.escala, t),
      angulo: anguloNaImagem(0, edicao.orientacao),
    }));
    if (r.edicao !== edicao) registrarEdicao(r.edicao);
    setCorTexto(editando.cor);
    setFundoTexto(editando.fundo);
    setEditando(null);
    setSelecionado(r.id);
    raiz.current?.focus();
    return r.edicao;
  };
  const mudarTextoSelecionado = (mudanca: Partial<Pick<ObjetoTexto, "cor" | "fundo">>) => {
    if (objSelecionado?.tipo !== "texto") return;
    registrarEdicao(trocarObjeto(edicao, { ...objSelecionado, ...mudanca }));
    if (mudanca.cor) setCorTexto(mudanca.cor);
    if (mudanca.fundo !== undefined) setFundoTexto(mudanca.fundo);
  };

  // ——— Emoji ———
  const porEmoji = (emoji: string) => {
    guardarRecente(emoji);
    const o: Objeto = {
      id: novoId(),
      tipo: "emoji",
      emoji,
      centro: centroDoRetangulo(edicao.recorte),
      tamanho: limitarTamanhoDoObjeto(EMOJI_NA_TELA / vista.escala, vista.escala, t),
      angulo: anguloNaImagem(0, edicao.orientacao),
    };
    registrarEdicao({ ...edicao, objetos: [...edicao.objetos, o] });
    setSelecionado(o.id);
    setEmojis(false);
  };

  // ——— Recortar e girar ———
  const entrarNoRecorte = () => {
    setEmojis(false);
    setSelecionado(null);
    setFerramenta("recortar");
    setRascunho({ recorte: edicao.recorte, orientacao: edicao.orientacao, proporcao: "livre", retrato: false });
  };
  const sairDoRecorte = () => {
    gesto.current = null;
    setRascunho(null);
    setFerramenta(null);
  };
  const aplicarRecorte = () => {
    if (!rascunho) return;
    const recorte = retanguloInteiro(rascunho.recorte, t);
    if (!orientacaoIgual(rascunho.orientacao, edicao.orientacao) || !retanguloIgual(recorte, edicao.recorte)) registrarEdicao({ ...edicao, recorte, orientacao: rascunho.orientacao });
    sairDoRecorte();
  };
  const escolherProporcao = (proporcao: Proporcao, retrato: boolean) => {
    if (!rascunho) return;
    const tO = tamanhoOrientado(t, rascunho.orientacao);
    const rO = retanguloParaOrientado(rascunho.recorte, t, rascunho.orientacao);
    const novo = recorteComProporcao(rO, valorDaProporcao(proporcao, retrato, tO), tO);
    setRascunho({ ...rascunho, proporcao, retrato, recorte: retanguloDeOrientado(novo, t, rascunho.orientacao) });
  };
  const girarRascunho = () =>
    rascunho && setRascunho({ ...rascunho, orientacao: girarParaEsquerda(rascunho.orientacao), retrato: retratoDepoisDeGirar(rascunho.proporcao, rascunho.retrato) });
  const espelharRascunho = () => rascunho && setRascunho({ ...rascunho, orientacao: espelharNaTela(rascunho.orientacao) });
  const redefinirRascunho = () => setRascunho({ recorte: { x: 0, y: 0, ...t }, orientacao: ORIENTACAO_INICIAL, proporcao: "livre", retrato: false });

  // ——— Concluir ———
  const concluir = async (ev?: FormEvent) => {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (ocupado.current || rascunho) return;
    ocupado.current = true;
    setErro(null);
    const final = editando ? concluirEdicao() : edicao;
    setExportando(true);
    let pronto: File;
    try {
      pronto = final === inicial ? (arquivo instanceof File && arquivo.name === nome ? arquivo : new File([arquivo], nome, { type: arquivo.type || "image/jpeg" })) : await exportar(cena, final, nome);
    } catch {
      ocupado.current = false;
      if (montado.current) {
        setExportando(false);
        setErro("Não foi possível preparar a imagem. Tente de novo.");
      }
      return;
    }
    try {
      await aoConcluir(pronto);
    } catch (e) {
      if (montado.current) setErro(e instanceof Error && e.message ? e.message : "Não foi possível concluir. Tente de novo.");
    } finally {
      ocupado.current = false;
      if (montado.current) setExportando(false);
    }
  };

  // ——— Teclado ———
  const aoEsc = () => {
    if (ocupado.current) return;
    if (emojis) return setEmojis(false);
    if (editando) return void concluirEdicao();
    if (rascunho) return sairDoRecorte();
    if (gesto.current) return;
    void fechar();
  };
  const apagarSelecionado = () => {
    if (!objSelecionado || editando || gesto.current) return false;
    apagarObjeto(objSelecionado.id);
    return true;
  };
  const teclado = useRef({ aoEsc, voltar, avancar, apagarSelecionado, concluirEdicao, editando: !!editando });
  teclado.current = { aoEsc, voltar, avancar, apagarSelecionado, concluirEdicao, editando: !!editando };
  useEffect(() => {
    // Na captura da janela: o editor responde antes de tudo, e os atalhos da conversa por trás não valem.
    const tecla = (e: KeyboardEvent) => {
      if (perguntando.current) return;
      const a = teclado.current;
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      const emCampo = !!alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      const tratar = (f: () => unknown) => {
        e.preventDefault();
        e.stopPropagation();
        f();
      };
      if (e.key === "Escape") return tratar(a.aoEsc);
      if (mod && e.key === "Enter" && a.editando) return tratar(a.concluirEdicao);
      if (mod && !e.altKey && !emCampo) {
        const k = e.key.toLowerCase();
        if (k === "z") return tratar(e.shiftKey ? a.avancar : a.voltar);
        if (k === "y") return tratar(a.avancar);
      }
      if (!emCampo && !mod && (e.key === "Delete" || e.key === "Backspace")) {
        if (a.apagarSelecionado()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) e.stopPropagation();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);

  // ——— Toque e mouse ———
  const pontoNoPalco = (ev: { clientX: number; clientY: number }): Ponto => {
    const r = palcoRef.current!.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const visivel = (o: Objeto) => dentroDoRetangulo(o.centro, edicao.recorte);

  const atualizarCursor = (p: Ponto) => {
    const el = palcoRef.current;
    if (!el) return;
    let cursor = "default";
    if (rascunho) {
      const alca = alcaNoPonto(p, retanguloNaTela(retanguloParaOrientado(rascunho.recorte, t, rascunho.orientacao), vista), 12);
      if (alca) cursor = CURSORES[alca];
    } else if (ferramenta === "desenhar" || ferramenta === "desfocar") cursor = "crosshair";
    else {
      if (objSelecionado) {
        const s = objetoNaTela(objSelecionado, vista, t, edicao.orientacao);
        if (distancia(p, cantoDoObjeto(s.centro, s.meia, s.angulo, -1, -1)) <= RAIO_DA_ALCA + 4) cursor = "pointer";
        else if (distancia(p, cantoDoObjeto(s.centro, s.meia, s.angulo, 1, 1)) <= RAIO_DA_ALCA + 4) cursor = "nwse-resize";
      }
      const sobre = (o: Objeto) => {
        const s = objetoNaTela(o, vista, t, edicao.orientacao);
        return visivel(o) && pontoNoObjeto(p, s.centro, s.meia, s.angulo);
      };
      if (cursor === "default" && edicao.objetos.some(sobre)) cursor = "move";
    }
    el.style.cursor = cursor;
  };

  /** Os movimentos continuam chegando mesmo fora do palco (o ponteiro pode já ter saído: não é erro). */
  const capturar = (ev: EventoDePonteiro<HTMLDivElement>) => {
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      // Sem captura: o gesto segue enquanto o ponteiro estiver no palco.
    }
  };

  const aoApertar = (ev: EventoDePonteiro<HTMLDivElement>) => {
    if (ocupado.current || editando) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    setEmojis(false);
    const p = pontoNoPalco(ev);
    ponteiros.current.set(ev.pointerId, p);
    const toque = ev.pointerType !== "mouse";
    const g = gesto.current;
    if (g) {
      // Segundo dedo num texto ou emoji: pinça (tamanho e giro).
      if ((g.tipo === "mover" || g.tipo === "girar") && toque) {
        const a0 = ponteiros.current.get(g.ponteiro);
        if (!a0) return;
        const objeto = (g.previa?.objetos.find((o) => o.id === g.id) ?? g.objeto) as Objeto;
        capturar(ev);
        gesto.current = {
          tipo: "pinca",
          ponteiros: [g.ponteiro, ev.pointerId],
          id: g.id,
          a0,
          b0: p,
          centroTela: imagemParaTela(objeto.centro, vista, t, edicao.orientacao),
          objeto,
          previa: g.previa,
        };
      }
      return;
    }
    capturar(ev);
    if (rascunho) {
      const rO = retanguloParaOrientado(rascunho.recorte, t, rascunho.orientacao);
      const alca = alcaNoPonto(p, retanguloNaTela(rO, vista), toque ? 24 : 12);
      if (alca) gesto.current = { tipo: "recorte", ponteiro: ev.pointerId, alca, inicio: telaParaOrientado(p, vista), retangulo: rO, previa: null };
      pedirDesenho();
      return;
    }
    if (ferramenta === "desenhar" || ferramenta === "desfocar") {
      const q = telaParaImagem(p, vista, t, edicao.orientacao);
      const caneta = ferramenta === "desenhar";
      const traco: Traco = {
        id: novoId(),
        tipo: caneta ? "caneta" : "desfoque",
        cor: corCaneta,
        espessura: (caneta ? ESPESSURAS_CANETA[espCaneta]! : ESPESSURAS_DESFOQUE[espDesfoque]!) / vista.escala,
        pontos: [q.x, q.y],
      };
      gesto.current = { tipo: "traco", ponteiro: ev.pointerId, traco, previa: { ...edicao, tracos: [...edicao.tracos, traco] } };
      pedirDesenho();
      return;
    }
    // Sem ferramenta: as alças do selecionado, depois os objetos (o de cima primeiro).
    const raio = RAIO_DA_ALCA + (toque ? 14 : 5);
    if (objSelecionado) {
      const s = objetoNaTela(objSelecionado, vista, t, edicao.orientacao);
      if (distancia(p, cantoDoObjeto(s.centro, s.meia, s.angulo, -1, -1)) <= raio) {
        apagarObjeto(objSelecionado.id);
        return;
      }
      if (distancia(p, cantoDoObjeto(s.centro, s.meia, s.angulo, 1, 1)) <= raio) {
        gesto.current = { tipo: "girar", ponteiro: ev.pointerId, id: objSelecionado.id, inicio: p, centroTela: s.centro, objeto: objSelecionado, previa: null };
        return;
      }
    }
    for (let i = edicao.objetos.length - 1; i >= 0; i--) {
      const o = edicao.objetos[i]!;
      if (!visivel(o)) continue;
      const s = objetoNaTela(o, vista, t, edicao.orientacao);
      if (pontoNoObjeto(p, s.centro, s.meia, s.angulo)) {
        gesto.current = { tipo: "mover", ponteiro: ev.pointerId, id: o.id, inicio: p, centroTela: s.centro, objeto: o, movido: false, jaSelecionado: o.id === selecionado, previa: null };
        setSelecionado(o.id);
        return;
      }
    }
    setSelecionado(null);
  };

  const aoMover = (ev: EventoDePonteiro<HTMLDivElement>) => {
    const p = pontoNoPalco(ev);
    if (ponteiros.current.has(ev.pointerId)) ponteiros.current.set(ev.pointerId, p);
    const g = gesto.current;
    if (!g) {
      if (ev.pointerType === "mouse") atualizarCursor(p);
      return;
    }
    const o = edicao.orientacao;
    switch (g.tipo) {
      case "traco": {
        if (ev.pointerId !== g.ponteiro) return;
        const eventos = typeof ev.nativeEvent.getCoalescedEvents === "function" ? ev.nativeEvent.getCoalescedEvents() : [];
        const minimo = 1.5 / vista.escala;
        for (const c of eventos.length ? eventos : [ev.nativeEvent]) {
          const q = telaParaImagem(pontoNoPalco(c), vista, t, o);
          if (longeDoUltimo(g.traco.pontos, q, minimo)) g.traco.pontos.push(q.x, q.y);
        }
        break;
      }
      case "recorte": {
        if (ev.pointerId !== g.ponteiro || !rascunho) return;
        const q = telaParaOrientado(p, vista);
        const dx = q.x - g.inicio.x;
        const dy = q.y - g.inicio.y;
        const tO = tamanhoOrientado(t, rascunho.orientacao);
        let rO: Retangulo;
        if (g.alca === "mover") rO = moverRecorte(g.retangulo, dx, dy, tO);
        else {
          const alvo = pontoDaAlca(g.retangulo, g.alca);
          const proporcao = valorDaProporcao(rascunho.proporcao, rascunho.retrato, tO);
          rO = redimensionarRecorte(g.retangulo, g.alca, { x: alvo.x + dx, y: alvo.y + dy }, tO, proporcao, RECORTE_MINIMO_NA_TELA / vista.escala);
        }
        g.previa = retanguloDeOrientado(rO, t, rascunho.orientacao);
        break;
      }
      case "mover": {
        if (ev.pointerId !== g.ponteiro) return;
        const dx = p.x - g.inicio.x;
        const dy = p.y - g.inicio.y;
        if (!g.movido && Math.hypot(dx, dy) < 4) return;
        g.movido = true;
        const centro = limitarAoRetangulo(telaParaImagem({ x: g.centroTela.x + dx, y: g.centroTela.y + dy }, vista, t, o), edicao.recorte);
        g.previa = trocarObjeto(edicao, { ...g.objeto, centro });
        break;
      }
      case "girar": {
        if (ev.pointerId !== g.ponteiro) return;
        const { fator, giro } = girarEEscalar(g.centroTela, g.inicio, p);
        const angulo = anguloNaImagem(encaixarAngulo(anguloNaTela(g.objeto.angulo, o) + giro), o);
        g.previa = trocarObjeto(edicao, { ...g.objeto, tamanho: limitarTamanhoDoObjeto(g.objeto.tamanho * fator, vista.escala, t), angulo });
        break;
      }
      case "pinca": {
        const a1 = ponteiros.current.get(g.ponteiros[0]);
        const b1 = ponteiros.current.get(g.ponteiros[1]);
        if (!a1 || !b1) return;
        const { fator, giro, deslocamento } = gestoDePinca(g.a0, g.b0, a1, b1);
        const centro = limitarAoRetangulo(telaParaImagem({ x: g.centroTela.x + deslocamento.x, y: g.centroTela.y + deslocamento.y }, vista, t, o), edicao.recorte);
        const angulo = anguloNaImagem(encaixarAngulo(anguloNaTela(g.objeto.angulo, o) + giro), o);
        g.previa = trocarObjeto(edicao, { ...g.objeto, centro, tamanho: limitarTamanhoDoObjeto(g.objeto.tamanho * fator, vista.escala, t), angulo });
        break;
      }
    }
    pedirDesenho();
  };

  const aoSoltar = (ev: EventoDePonteiro<HTMLDivElement>) => {
    ponteiros.current.delete(ev.pointerId);
    const g = gesto.current;
    if (!g) return;
    if (g.tipo === "pinca") {
      if (!g.ponteiros.includes(ev.pointerId)) return;
      gesto.current = null;
      if (g.previa) registrarEdicao(g.previa);
      pedirDesenho();
      return;
    }
    if (ev.pointerId !== g.ponteiro) return;
    gesto.current = null;
    if (g.tipo === "traco") registrarEdicao(g.previa);
    else if (g.tipo === "recorte") {
      if (g.previa && rascunho) setRascunho({ ...rascunho, recorte: g.previa });
    } else if (g.tipo === "mover") {
      if (g.movido && g.previa) registrarEdicao(g.previa);
      // Tocar de novo no texto já selecionado abre a edição (o duplo clique também).
      else if (!g.movido && g.jaSelecionado && g.objeto.tipo === "texto" && ev.type === "pointerup") abrirEdicao(g.objeto);
    } else if (g.previa) registrarEdicao(g.previa);
    pedirDesenho();
  };

  // ——— Barras ———
  const subBarra: ReactNode = rascunho ? (
    <>
      <div role="group" aria-label="Proporção" className="flex flex-wrap items-center justify-center gap-1">
        {PROPORCOES.map((p) => (
          <button key={p} type="button" aria-pressed={rascunho.proporcao === p} onClick={() => escolherProporcao(p, rascunho.retrato)} className={`${ETIQUETA} ${estado(rascunho.proporcao === p)}`}>
            {rotuloDaProporcao(p, rascunho.retrato)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => escolherProporcao(rascunho.proporcao, !rascunho.retrato)}
          disabled={!proporcaoInvertivel(rascunho.proporcao)}
          aria-label="Inverter a proporção"
          title="Inverter a proporção"
          className={`${BOTAO} ${estado()}`}
        >
          {rascunho.retrato ? <RectangleVertical size={20} aria-hidden /> : <RectangleHorizontal size={20} aria-hidden />}
        </button>
      </div>
      <div className="flex items-center gap-1">
        <BotaoFerramenta rotulo="Girar para a esquerda" onClick={girarRascunho}>
          <RotateCcwSquare size={20} aria-hidden />
        </BotaoFerramenta>
        <BotaoFerramenta rotulo="Espelhar" onClick={espelharRascunho}>
          <FlipHorizontal2 size={20} aria-hidden />
        </BotaoFerramenta>
        <button type="button" onClick={redefinirRascunho} className={`${ETIQUETA} ${estado()}`}>
          Redefinir
        </button>
      </div>
    </>
  ) : ferramenta === "desenhar" ? (
    <>
      <Paleta cor={corCaneta} aoEscolher={setCorCaneta} />
      <Espessuras valores={ESPESSURAS_CANETA} atual={espCaneta} aoEscolher={setEspCaneta} rotulo="Espessura do traço" />
    </>
  ) : ferramenta === "desfocar" ? (
    <>
      <span className="text-sm text-white/75">Passe sobre o que quer esconder</span>
      <Espessuras valores={ESPESSURAS_DESFOQUE} atual={espDesfoque} aoEscolher={setEspDesfoque} rotulo="Tamanho do pincel" />
    </>
  ) : objSelecionado?.tipo === "texto" && !editando ? (
    <>
      <Paleta cor={objSelecionado.cor} aoEscolher={(cor) => mudarTextoSelecionado({ cor })} />
      <div className="flex items-center gap-1">
        <BotaoFundo ativo={objSelecionado.fundo} onClick={() => mudarTextoSelecionado({ fundo: !objSelecionado.fundo })} />
        <button type="button" onClick={() => abrirEdicao(objSelecionado)} className={`${ETIQUETA} ${estado()}`}>
          Editar
        </button>
        <BotaoFerramenta rotulo="Apagar" onClick={() => apagarObjeto(objSelecionado.id)}>
          <Trash2 size={20} aria-hidden />
        </BotaoFerramenta>
      </div>
    </>
  ) : objSelecionado && !editando ? (
    <BotaoFerramenta rotulo="Apagar" onClick={() => apagarObjeto(objSelecionado.id)}>
      <Trash2 size={20} aria-hidden />
    </BotaoFerramenta>
  ) : null;

  const IconeConcluir = /^enviar/i.test(rotuloConcluir) ? Send : Check;
  const podeVoltar = historico.passado.length > 0 && !editando;
  const podeAvancar = historico.futuro.length > 0 && !editando;

  return (
    <div ref={raiz} role="dialog" aria-modal="true" aria-label="Editar imagem" tabIndex={-1} className={MOLDURA} {...ISOLAR}>
      <div className="flex shrink-0 items-center gap-1 px-2 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {rascunho ? (
          <p className="flex-1 py-2 text-center font-medium">Recortar e girar</p>
        ) : (
          <>
            <BotaoFerramenta rotulo="Fechar" dica="Fechar (Esc)" onClick={() => void fechar()} disabled={exportando}>
              <X size={22} aria-hidden />
            </BotaoFerramenta>
            <div className="min-w-0 flex-1" />
            <div role="toolbar" aria-label="Ferramentas" className="flex items-center gap-0.5">
              <BotaoFerramenta rotulo="Recortar e girar" onClick={entrarNoRecorte} disabled={exportando}>
                <Crop size={20} aria-hidden />
              </BotaoFerramenta>
              <BotaoFerramenta rotulo="Desenhar" ativo={ferramenta === "desenhar"} onClick={() => escolherFerramenta("desenhar")} disabled={exportando}>
                <Pencil size={20} aria-hidden />
              </BotaoFerramenta>
              <BotaoFerramenta rotulo="Texto" onClick={novoTexto} disabled={exportando}>
                <Type size={20} aria-hidden />
              </BotaoFerramenta>
              <BotaoFerramenta
                rotulo="Emoji"
                ativo={emojis}
                onClick={() => {
                  setFerramenta(null);
                  setEmojis((x) => !x);
                }}
                disabled={exportando}
              >
                <Smile size={20} aria-hidden />
              </BotaoFerramenta>
              <BotaoFerramenta rotulo="Desfocar" ativo={ferramenta === "desfocar"} onClick={() => escolherFerramenta("desfocar")} disabled={exportando}>
                <Droplets size={20} aria-hidden />
              </BotaoFerramenta>
              <span className="mx-1 h-6 w-px bg-white/20" aria-hidden />
              <BotaoFerramenta rotulo="Desfazer" dica="Desfazer (Ctrl+Z)" onClick={voltar} disabled={!podeVoltar || exportando}>
                <Undo2 size={20} aria-hidden />
              </BotaoFerramenta>
              <BotaoFerramenta rotulo="Refazer" dica="Refazer (Ctrl+Shift+Z)" onClick={avancar} disabled={!podeAvancar || exportando}>
                <Redo2 size={20} aria-hidden />
              </BotaoFerramenta>
            </div>
          </>
        )}
      </div>
      {/* Altura fixa (até duas linhas no celular): escolher uma ferramenta ou um texto não mexe na imagem. */}
      <div className="flex min-h-[5.75rem] shrink-0 flex-wrap content-center items-center justify-center gap-x-3 gap-y-1.5 px-3 pb-2 sm:min-h-[3.25rem]">{subBarra}</div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={palcoRef}
          className="absolute inset-0 touch-none select-none"
          style={{ WebkitTouchCallout: "none" }}
          onPointerDown={aoApertar}
          onPointerMove={aoMover}
          onPointerUp={aoSoltar}
          onPointerCancel={aoSoltar}
          onContextMenu={(e) => e.preventDefault()}
        >
          <canvas ref={telaRef} role="img" aria-label="Imagem em edição" className="absolute inset-0 block size-full" />
        </div>
        {emojis && <PainelDeEmojis aoEscolher={porEmoji} />}
        {editando && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center gap-4 bg-black/65 px-3 pt-3"
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) concluirEdicao();
            }}
          >
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
              <Paleta cor={editando.cor} aoEscolher={(cor) => setEditando({ ...editando, cor })} />
              <div className="flex items-center gap-1">
                <BotaoFundo ativo={editando.fundo} onClick={() => setEditando({ ...editando, fundo: !editando.fundo })} />
                <button type="button" onClick={() => concluirEdicao()} aria-label="Concluir o texto" title="Concluir o texto (Ctrl+Enter)" className={`${ETIQUETA} flex items-center gap-1.5 bg-white/15 text-white hover:bg-white/25`}>
                  <Check size={16} aria-hidden /> Concluir
                </button>
              </div>
            </div>
            <textarea
              autoFocus
              value={editando.texto}
              onChange={(e) => setEditando({ ...editando, texto: e.target.value })}
              rows={Math.min(6, Math.max(1, editando.texto.split("\n").length))}
              aria-label="Texto"
              placeholder="Digite o texto"
              className="w-full max-w-xl resize-none rounded-xl px-4 py-2 text-center text-3xl font-semibold leading-tight outline-none [field-sizing:content] placeholder:text-white/50 supports-[field-sizing:content]:w-auto supports-[field-sizing:content]:min-w-48 supports-[field-sizing:content]:max-w-full"
              style={{ color: editando.fundo ? corDoTextoSobre(editando.cor) : editando.cor, backgroundColor: editando.fundo ? editando.cor : "transparent" }}
            />
          </div>
        )}
        {exportando && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40">
            <Carregando rotulo="Preparando a imagem" tamanho="lg" />
          </div>
        )}
      </div>

      {rascunho ? (
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <button type="button" onClick={sairDoRecorte} className={`${ETIQUETA} ${estado()} px-4 py-2`}>
            Cancelar
          </button>
          <button type="button" onClick={aplicarRecorte} className="flex items-center gap-1.5 rounded-full bg-floresta px-5 py-2 font-medium text-white hover:bg-floresta-escura">
            <Check size={18} aria-hidden /> Aplicar
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void concluir(e)} className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          {erro && (
            <p role="alert" className="mb-2 text-center text-sm text-[#ff6b6e]">
              {erro}
            </p>
          )}
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            {legenda ? (
              <input
                type="text"
                value={legenda.valor}
                onChange={(e) => legenda.aoMudar(e.target.value)}
                placeholder="Legenda"
                aria-label="Legenda"
                className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2.5 text-white outline-none placeholder:text-white/50 focus:border-white/40"
              />
            ) : (
              <div className="flex-1" />
            )}
            <button type="submit" disabled={exportando} className="flex shrink-0 items-center gap-2 rounded-full bg-floresta px-5 py-2.5 font-medium text-white hover:bg-floresta-escura disabled:opacity-60">
              <IconeConcluir size={18} aria-hidden />
              {rotuloConcluir}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
