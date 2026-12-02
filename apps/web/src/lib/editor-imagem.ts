/**
 * Editor de imagem como o do WhatsApp Web (02/12/2026): as contas que não dependem da tela.
 * O componente (components/conversas/EditorDeImagem.tsx) só desenha e trata o toque e o mouse.
 *
 * Três espaços:
 * - imagem: os pixels da imagem aberta (EXIF já aplicado), (0,0) no canto de cima à esquerda.
 *   Tudo o que a pessoa põe (traços, desfoque, textos, emojis) e o recorte ficam aqui, então
 *   sobrevivem a girar, espelhar, recortar e a tela mudar de tamanho.
 * - orientado: a imagem depois de espelhar e girar (como a pessoa vê).
 * - tela: pixels CSS do palco do editor (ou do arquivo final, na exportação).
 */

export type Ponto = { x: number; y: number };
export type Tamanho = { largura: number; altura: number };
export type Retangulo = Ponto & Tamanho;
export type Giro = 0 | 90 | 180 | 270;
/** Espelha (na horizontal, no espaço da imagem) e depois gira no sentido do relógio. */
export type Orientacao = { giro: Giro; espelhado: boolean };
/** Matriz afim no formato do canvas (a, b, c, d, e, f): x' = a·x + c·y + e; y' = b·x + d·y + f. */
export type Matriz = readonly [number, number, number, number, number, number];

export const IDENTIDADE: Matriz = [1, 0, 0, 1, 0, 0];
export const ORIENTACAO_INICIAL: Orientacao = { giro: 0, espelhado: false };
const RAD = Math.PI / 180;

export const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const distancia = (a: Ponto, b: Ponto) => Math.hypot(a.x - b.x, a.y - b.y);

// ——— Matrizes ———

/** m1 ∘ m2: aplica m2 e depois m1 (como `ctx.transform`, que multiplica à direita). */
export function multiplicar(m1: Matriz, m2: Matriz): Matriz {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

export function inverter(m: Matriz): Matriz {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (!det) throw new Error("Matriz sem inversa.");
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function aplicar(m: Matriz, p: Ponto): Ponto {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** Retângulo alinhado aos eixos por uma matriz de giros de 90° e espelhos (continua alinhado). */
export function retanguloPorMatriz(r: Retangulo, m: Matriz): Retangulo {
  const p = aplicar(m, r);
  const q = aplicar(m, { x: r.x + r.largura, y: r.y + r.altura });
  return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), largura: Math.abs(q.x - p.x), altura: Math.abs(q.y - p.y) };
}

// ——— Orientação (girar e espelhar) ———

export function tamanhoOrientado(t: Tamanho, o: Orientacao): Tamanho {
  return o.giro === 90 || o.giro === 270 ? { largura: t.altura, altura: t.largura } : { largura: t.largura, altura: t.altura };
}

/** Da imagem para o espaço orientado: a imagem inteira vai para [0, L'] × [0, A']. */
export function matrizDaOrientacao(t: Tamanho, o: Orientacao): Matriz {
  const { largura: l, altura: a } = t;
  const espelho: Matriz = o.espelhado ? [-1, 0, 0, 1, l, 0] : IDENTIDADE;
  const giro: Matriz = o.giro === 90 ? [0, 1, -1, 0, a, 0] : o.giro === 180 ? [-1, 0, 0, -1, l, a] : o.giro === 270 ? [0, -1, 1, 0, 0, l] : IDENTIDADE;
  return multiplicar(giro, espelho);
}

export const paraOrientado = (p: Ponto, t: Tamanho, o: Orientacao) => aplicar(matrizDaOrientacao(t, o), p);
export const deOrientado = (p: Ponto, t: Tamanho, o: Orientacao) => aplicar(inverter(matrizDaOrientacao(t, o)), p);
export const retanguloParaOrientado = (r: Retangulo, t: Tamanho, o: Orientacao) => retanguloPorMatriz(r, matrizDaOrientacao(t, o));
export const retanguloDeOrientado = (r: Retangulo, t: Tamanho, o: Orientacao) => retanguloPorMatriz(r, inverter(matrizDaOrientacao(t, o)));

/** Girar 90° para a esquerda o que se vê. */
export const girarParaEsquerda = (o: Orientacao): Orientacao => ({ giro: ((o.giro + 270) % 360) as Giro, espelhado: o.espelhado });

/** Espelhar na horizontal o que se vê (com a imagem girada, isso muda o giro: F·R(g) = R(−g)·F). */
export const espelharNaTela = (o: Orientacao): Orientacao => ({ giro: ((360 - o.giro) % 360) as Giro, espelhado: !o.espelhado });

export const orientacaoIgual = (a: Orientacao, b: Orientacao) => a.giro === b.giro && a.espelhado === b.espelhado;

/** Ângulo em (−π, π]. */
export function normalizarAngulo(a: number): number {
  let x = a % (2 * Math.PI);
  if (x <= -Math.PI) x += 2 * Math.PI;
  if (x > Math.PI) x -= 2 * Math.PI;
  return x;
}

/**
 * Textos e emojis acompanham a imagem (posição e giro), mas nunca saem espelhados: com a imagem
 * espelhada, a letra continua legível e o ângulo dela vira o simétrico (F·R(a) = R(−a)·F).
 */
export const anguloNaTela = (a: number, o: Orientacao) => normalizarAngulo(o.espelhado ? o.giro * RAD - a : o.giro * RAD + a);
export const anguloNaImagem = (t: number, o: Orientacao) => normalizarAngulo(o.espelhado ? o.giro * RAD - t : t - o.giro * RAD);

// ——— Vista (a imagem cabendo no palco) ———

/** `origem` (no espaço orientado) vai para `deslocamento` (na tela), multiplicado por `escala`. */
export type Vista = { escala: number; origem: Ponto; deslocamento: Ponto };

/** A região (no espaço orientado) inteira no palco, centralizada, com a margem em volta. */
export function vistaParaCaber(regiao: Retangulo, palco: Tamanho, margem = 0): Vista {
  const livreL = Math.max(1, palco.largura - 2 * margem);
  const livreA = Math.max(1, palco.altura - 2 * margem);
  const escala = Math.min(livreL / Math.max(regiao.largura, 1e-9), livreA / Math.max(regiao.altura, 1e-9));
  return {
    escala,
    origem: { x: regiao.x, y: regiao.y },
    deslocamento: { x: (palco.largura - regiao.largura * escala) / 2, y: (palco.altura - regiao.altura * escala) / 2 },
  };
}

/** Do espaço orientado para a tela. */
export const matrizDaVista = (v: Vista): Matriz => [v.escala, 0, 0, v.escala, v.deslocamento.x - v.origem.x * v.escala, v.deslocamento.y - v.origem.y * v.escala];
export const matrizImagemParaTela = (v: Vista, t: Tamanho, o: Orientacao) => multiplicar(matrizDaVista(v), matrizDaOrientacao(t, o));
export const imagemParaTela = (p: Ponto, v: Vista, t: Tamanho, o: Orientacao) => aplicar(matrizImagemParaTela(v, t, o), p);
export const telaParaImagem = (p: Ponto, v: Vista, t: Tamanho, o: Orientacao) => aplicar(inverter(matrizImagemParaTela(v, t, o)), p);
export const telaParaOrientado = (p: Ponto, v: Vista) => aplicar(inverter(matrizDaVista(v)), p);
export const retanguloNaTela = (r: Retangulo, v: Vista) => retanguloPorMatriz(r, matrizDaVista(v));

// ——— Recorte (no espaço orientado, onde a proporção é a que se vê) ———

export type Alca = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * Qual alça do recorte está no ponto (tudo na tela). A tolerância vale por fora; por dentro ela
 * diminui num recorte pequeno, para sobrar o meio para arrastar.
 */
export function alcaNoPonto(p: Ponto, r: Retangulo, tolerancia: number): Alca | "mover" | null {
  const x0 = r.x;
  const x1 = r.x + r.largura;
  const y0 = r.y;
  const y1 = r.y + r.altura;
  if (p.x < x0 - tolerancia || p.x > x1 + tolerancia || p.y < y0 - tolerancia || p.y > y1 + tolerancia) return null;
  const dentroX = Math.min(tolerancia, r.largura / 4);
  const dentroY = Math.min(tolerancia, r.altura / 4);
  const v = p.y <= y0 + dentroY ? "n" : p.y >= y1 - dentroY ? "s" : "";
  const h = p.x <= x0 + dentroX ? "w" : p.x >= x1 - dentroX ? "e" : "";
  if (v || h) return (v + h) as Alca;
  return "mover";
}

/** O ponto que a alça arrasta: o canto, ou o meio do lado. */
export function pontoDaAlca(r: Retangulo, alca: Alca): Ponto {
  const x = alca.includes("w") ? r.x : alca.includes("e") ? r.x + r.largura : r.x + r.largura / 2;
  const y = alca.includes("n") ? r.y : alca.includes("s") ? r.y + r.altura : r.y + r.altura / 2;
  return { x, y };
}

export function moverRecorte(r: Retangulo, dx: number, dy: number, limites: Tamanho): Retangulo {
  return { ...r, x: limitar(r.x + dx, 0, limites.largura - r.largura), y: limitar(r.y + dy, 0, limites.altura - r.altura) };
}

/**
 * A alça levada até `p`, sem sair da imagem e sem ficar menor que `minimo`. Com proporção fixa
 * (largura/altura), o canto oposto fica parado; num lado, o recorte cresce centrado no outro eixo.
 */
export function redimensionarRecorte(r: Retangulo, alca: Alca, p: Ponto, limites: Tamanho, proporcao: number | null, minimo: number): Retangulo {
  const min = Math.max(0, Math.min(minimo, limites.largura, limites.altura));
  const x0 = r.x;
  const y0 = r.y;
  const x1 = r.x + r.largura;
  const y1 = r.y + r.altura;
  const n = alca.includes("n");
  const s = alca.includes("s");
  const w = alca.includes("w");
  const e = alca.includes("e");
  if (!proporcao) {
    const nx0 = w ? limitar(p.x, 0, x1 - min) : x0;
    const nx1 = e ? limitar(p.x, x0 + min, limites.largura) : x1;
    const ny0 = n ? limitar(p.y, 0, y1 - min) : y0;
    const ny1 = s ? limitar(p.y, y0 + min, limites.altura) : y1;
    return { x: nx0, y: ny0, largura: nx1 - nx0, altura: ny1 - ny0 };
  }
  const k = proporcao;
  // A menor largura que deixa os dois lados com pelo menos `min`.
  const minL = Math.max(min, min * k);
  if ((n || s) && (w || e)) {
    const ax = w ? x1 : x0;
    const ay = n ? y1 : y0;
    const sx = w ? -1 : 1;
    const sy = n ? -1 : 1;
    const maxL = Math.min(sx > 0 ? limites.largura - ax : ax, (sy > 0 ? limites.altura - ay : ay) * k);
    const l = Math.min(maxL, Math.max(minL, sx * (p.x - ax), sy * (p.y - ay) * k));
    const a = l / k;
    return { x: sx > 0 ? ax : ax - l, y: sy > 0 ? ay : ay - a, largura: l, altura: a };
  }
  if (w || e) {
    const ax = w ? x1 : x0;
    const sx = w ? -1 : 1;
    const maxL = Math.min(sx > 0 ? limites.largura - ax : ax, limites.altura * k);
    const l = Math.min(maxL, Math.max(minL, sx * (p.x - ax)));
    const a = l / k;
    return { x: sx > 0 ? ax : ax - l, y: limitar(y0 + r.altura / 2 - a / 2, 0, limites.altura - a), largura: l, altura: a };
  }
  const ay = n ? y1 : y0;
  const sy = n ? -1 : 1;
  const maxA = Math.min(sy > 0 ? limites.altura - ay : ay, limites.largura / k);
  const a = Math.min(maxA, Math.max(minL / k, sy * (p.y - ay)));
  const l = a * k;
  return { x: limitar(x0 + r.largura / 2 - l / 2, 0, limites.largura - l), y: sy > 0 ? ay : ay - a, largura: l, altura: a };
}

/** O maior recorte com a proporção que cabe na imagem, centrado onde o recorte estava. */
export function recorteComProporcao(r: Retangulo, proporcao: number | null, limites: Tamanho): Retangulo {
  if (!proporcao) return r;
  const l = Math.min(limites.largura, limites.altura * proporcao);
  const a = l / proporcao;
  return {
    x: limitar(r.x + r.largura / 2 - l / 2, 0, limites.largura - l),
    y: limitar(r.y + r.altura / 2 - a / 2, 0, limites.altura - a),
    largura: l,
    altura: a,
  };
}

/** Em pixels inteiros, dentro da imagem e com pelo menos 1 px. */
export function retanguloInteiro(r: Retangulo, limites: Tamanho): Retangulo {
  const x = limitar(Math.round(r.x), 0, limites.largura - 1);
  const y = limitar(Math.round(r.y), 0, limites.altura - 1);
  const x1 = limitar(Math.round(r.x + r.largura), x + 1, limites.largura);
  const y1 = limitar(Math.round(r.y + r.altura), y + 1, limites.altura);
  return { x, y, largura: x1 - x, altura: y1 - y };
}

export const retanguloIgual = (a: Retangulo, b: Retangulo, tolerancia = 1e-6) =>
  Math.abs(a.x - b.x) <= tolerancia && Math.abs(a.y - b.y) <= tolerancia && Math.abs(a.largura - b.largura) <= tolerancia && Math.abs(a.altura - b.altura) <= tolerancia;

export type Proporcao = "livre" | "original" | "1:1" | "4:3" | "16:9";
export const PROPORCOES: readonly Proporcao[] = ["livre", "original", "1:1", "4:3", "16:9"];

/** Largura/altura do recorte (null: livre). `retrato` inverte; "Original" é a da imagem como se vê. */
export function valorDaProporcao(p: Proporcao, retrato: boolean, original: Tamanho): number | null {
  const base = p === "livre" ? null : p === "original" ? original.largura / original.altura : p === "1:1" ? 1 : p === "4:3" ? 4 / 3 : 16 / 9;
  return base === null ? null : retrato ? 1 / base : base;
}

export function rotuloDaProporcao(p: Proporcao, retrato: boolean): string {
  if (p === "livre") return "Livre";
  if (p === "original") return "Original";
  if (p === "1:1") return "1:1";
  if (p === "4:3") return retrato ? "3:4" : "4:3";
  return retrato ? "9:16" : "16:9";
}

/** Só as proporções que mudam de deitada para em pé têm o botão de inverter. */
export const proporcaoInvertivel = (p: Proporcao) => p === "original" || p === "4:3" || p === "16:9";

/**
 * Ao girar 90°, o recorte gira junto e a proporção fixa passa a ser a outra (4:3 vira 3:4).
 * "Original" acompanha sozinha (é calculada da imagem já girada).
 */
export const retratoDepoisDeGirar = (p: Proporcao, retrato: boolean) => (p === "4:3" || p === "16:9" ? !retrato : retrato);

// ——— Textos e emojis ———

/** O ponto no sistema do objeto (centro na origem, sem o giro). */
export function paraLocal(p: Ponto, centro: Ponto, angulo: number): Ponto {
  const dx = p.x - centro.x;
  const dy = p.y - centro.y;
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}

export function pontoNoObjeto(p: Ponto, centro: Ponto, meia: Tamanho, angulo: number): boolean {
  const l = paraLocal(p, centro, angulo);
  return Math.abs(l.x) <= meia.largura && Math.abs(l.y) <= meia.altura;
}

/** Canto da caixa girada (sx, sy = ±1: −1,−1 em cima à esquerda). */
export function cantoDoObjeto(centro: Ponto, meia: Tamanho, angulo: number, sx: 1 | -1, sy: 1 | -1): Ponto {
  const x = sx * meia.largura;
  const y = sy * meia.altura;
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  return { x: centro.x + c * x - s * y, y: centro.y + s * x + c * y };
}

/** A alça de girar e redimensionar: quanto o objeto cresce e gira quando a alça vai de `inicio` a `atual`. */
export function girarEEscalar(centro: Ponto, inicio: Ponto, atual: Ponto): { fator: number; giro: number } {
  const d0 = Math.max(distancia(centro, inicio), 1e-6);
  return {
    fator: distancia(centro, atual) / d0,
    giro: normalizarAngulo(Math.atan2(atual.y - centro.y, atual.x - centro.x) - Math.atan2(inicio.y - centro.y, inicio.x - centro.x)),
  };
}

/** Pinça com dois dedos: de (a0, b0) para (a1, b1). */
export function gestoDePinca(a0: Ponto, b0: Ponto, a1: Ponto, b1: Ponto): { fator: number; giro: number; deslocamento: Ponto } {
  const d0 = Math.max(distancia(a0, b0), 1e-6);
  return {
    fator: distancia(a1, b1) / d0,
    giro: normalizarAngulo(Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x)),
    deslocamento: { x: (a1.x + b1.x - a0.x - b0.x) / 2, y: (a1.y + b1.y - a0.y - b0.y) / 2 },
  };
}

/** Perto de um múltiplo de 90°, fica reto. */
export function encaixarAngulo(a: number, tolerancia = 4 * RAD): number {
  const reto = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(a - reto) <= tolerancia ? normalizarAngulo(reto) : a;
}

/** Tamanho do objeto: nem menor que 8 px na tela, nem maior que 3× a imagem. */
export const limitarTamanhoDoObjeto = (tamanho: number, escala: number, imagem: Tamanho) =>
  limitar(tamanho, 8 / Math.max(escala, 1e-9), 3 * Math.max(imagem.largura, imagem.altura));

export const dentroDoRetangulo = (p: Ponto, r: Retangulo) => p.x >= r.x && p.x <= r.x + r.largura && p.y >= r.y && p.y <= r.y + r.altura;
export const limitarAoRetangulo = (p: Ponto, r: Retangulo): Ponto => ({ x: limitar(p.x, r.x, r.x + r.largura), y: limitar(p.y, r.y, r.y + r.altura) });
export const centroDoRetangulo = (r: Retangulo): Ponto => ({ x: r.x + r.largura / 2, y: r.y + r.altura / 2 });

/** Altura de cada linha do texto e folga da caixa, em proporção do tamanho da letra. */
export const ALTURA_DA_LINHA = 1.3;
export const FOLGA_DO_TEXTO = { largura: 0.45, altura: 0.2 };

/** Meia caixa do texto, a partir da largura de cada linha em "em" (largura ÷ tamanho da letra). */
export function meiaCaixaDoTexto(larguras: readonly number[], tamanho: number): Tamanho {
  const maior = larguras.reduce((m, l) => Math.max(m, l), 0);
  const linhas = Math.max(1, larguras.length);
  return {
    largura: (maior * tamanho) / 2 + FOLGA_DO_TEXTO.largura * tamanho,
    altura: (linhas * ALTURA_DA_LINHA * tamanho) / 2 + FOLGA_DO_TEXTO.altura * tamanho,
  };
}

export const meiaCaixaDoEmoji = (tamanho: number): Tamanho => ({ largura: tamanho * 0.62, altura: tamanho * 0.62 });

/** Letra preta sobre fundo claro, branca sobre escuro (o modo "com fundo" do texto). */
export function corDoTextoSobre(fundo: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(fundo.trim());
  if (!m) return "#ffffff";
  const n = Number.parseInt(m[1]!, 16);
  const canal = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * canal((n >> 16) & 0xff) + 0.7152 * canal((n >> 8) & 0xff) + 0.0722 * canal(n & 0xff);
  return lum > 0.4 ? "#000000" : "#ffffff";
}

// ——— O que foi feito na imagem ———

export type Traco = { id: string; tipo: "caneta" | "desfoque"; cor: string; espessura: number; pontos: number[] };
type ObjetoBase = { id: string; centro: Ponto; tamanho: number; angulo: number };
export type ObjetoTexto = ObjetoBase & { tipo: "texto"; texto: string; cor: string; fundo: boolean };
export type ObjetoEmoji = ObjetoBase & { tipo: "emoji"; emoji: string };
export type Objeto = ObjetoTexto | ObjetoEmoji;

/** Tudo em coordenadas da imagem; cada mudança gera um objeto novo (para desfazer). */
export type Edicao = { recorte: Retangulo; orientacao: Orientacao; tracos: Traco[]; objetos: Objeto[] };

export const edicaoInicial = (t: Tamanho): Edicao => ({ recorte: { x: 0, y: 0, largura: t.largura, altura: t.altura }, orientacao: ORIENTACAO_INICIAL, tracos: [], objetos: [] });
export const trocarObjeto = (e: Edicao, o: Objeto): Edicao => ({ ...e, objetos: e.objetos.map((x) => (x.id === o.id ? o : x)) });
export const tirarObjeto = (e: Edicao, id: string): Edicao => ({ ...e, objetos: e.objetos.filter((x) => x.id !== id) });

let contador = 0;
export const novoId = () => `${Date.now().toString(36)}-${(contador++).toString(36)}`;

/** Só guarda o ponto do traço se ele andou (menos pontos, mesma linha). */
export function longeDoUltimo(pontos: readonly number[], p: Ponto, minimo: number): boolean {
  if (pontos.length < 2) return true;
  return Math.hypot(p.x - pontos[pontos.length - 2]!, p.y - pontos[pontos.length - 1]!) >= minimo;
}

export type TextoEmEdicao = { id: string | null; texto: string; cor: string; fundo: boolean };

/**
 * Fim da edição do texto: o novo entra, o vazio sai, o igual não muda nada (a mesma `Edicao`,
 * para não criar um passo de desfazer à toa). Devolve também o objeto que fica selecionado.
 */
export function concluirTexto(e: Edicao, t: TextoEmEdicao, criar: (texto: string) => ObjetoTexto): { edicao: Edicao; id: string | null } {
  const texto = t.texto.trim();
  if (t.id === null) {
    if (!texto) return { edicao: e, id: null };
    const o = criar(texto);
    return { edicao: { ...e, objetos: [...e.objetos, o] }, id: o.id };
  }
  const atual = e.objetos.find((o) => o.id === t.id);
  if (!atual || atual.tipo !== "texto") return { edicao: e, id: null };
  if (!texto) return { edicao: tirarObjeto(e, t.id), id: null };
  if (atual.texto === texto && atual.cor === t.cor && atual.fundo === t.fundo) return { edicao: e, id: t.id };
  return { edicao: trocarObjeto(e, { ...atual, texto, cor: t.cor, fundo: t.fundo }), id: t.id };
}

// ——— Desfazer e refazer ———

export const LIMITE_DO_HISTORICO = 100;
export type Historico<T> = { readonly passado: readonly T[]; readonly presente: T; readonly futuro: readonly T[] };

export const novoHistorico = <T>(inicial: T): Historico<T> => ({ passado: [], presente: inicial, futuro: [] });

/** Um passo novo: o que estava vira passado e o refazer some. O mesmo objeto não conta. */
export function registrar<T>(h: Historico<T>, novo: T, limite = LIMITE_DO_HISTORICO): Historico<T> {
  if (Object.is(novo, h.presente)) return h;
  const passado = [...h.passado, h.presente];
  return { passado: passado.length > limite ? passado.slice(passado.length - limite) : passado, presente: novo, futuro: [] };
}

export function desfazer<T>(h: Historico<T>): Historico<T> {
  if (!h.passado.length) return h;
  return { passado: h.passado.slice(0, -1), presente: h.passado[h.passado.length - 1]!, futuro: [h.presente, ...h.futuro] };
}

export function refazer<T>(h: Historico<T>): Historico<T> {
  const [proximo, ...resto] = h.futuro;
  if (proximo === undefined) return h;
  return { passado: [...h.passado, h.presente], presente: proximo, futuro: resto };
}

// ——— Arquivo final ———

/** Lado maior e área do arquivo final (o canvas do iPhone para em 16,7 milhões de pixels). */
export const LADO_MAXIMO = 4096;
export const AREA_MAXIMA = 16_000_000;
export const QUALIDADE_JPEG = 0.92;

/** Tamanho final sem passar dos limites e sem ampliar; `escala` é quanto a imagem diminuiu. */
export function tamanhoDeSaida(t: Tamanho, ladoMaximo = LADO_MAXIMO, areaMaxima = AREA_MAXIMA): Tamanho & { escala: number } {
  const escala = Math.min(1, ladoMaximo / Math.max(t.largura, t.altura, 1), Math.sqrt(areaMaxima / Math.max(t.largura * t.altura, 1)));
  return {
    largura: Math.max(1, Math.min(ladoMaximo, Math.round(t.largura * escala))),
    altura: Math.max(1, Math.min(ladoMaximo, Math.round(t.altura * escala))),
    escala,
  };
}

/** PNG só quando a imagem tem transparência (para não virar fundo preto); o resto, JPEG. */
export const tipoDeSaida = (transparente: boolean): "image/png" | "image/jpeg" => (transparente ? "image/png" : "image/jpeg");

/** O mesmo nome; a extensão só muda se o tipo mudou ("foto.png" sem transparência vira "foto.jpg"). */
export function nomeDeSaida(nome: string, tipo: "image/png" | "image/jpeg"): string {
  const m = /^(.*?)(\.[^./\\]+)?$/.exec(nome.trim());
  const base = m?.[1] || "imagem";
  const ext = m?.[2] ?? "";
  if (tipo === "image/png") return /^\.png$/i.test(ext) ? base + ext : `${base}.png`;
  return /^\.jpe?g$/i.test(ext) ? base + ext : `${base}.jpg`;
}

/** Algum pixel não totalmente opaco (RGBA). */
export function temTransparencia(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! < 255) return true;
  return false;
}

/** Emojis usados por último (o mesmo formato do painel de emojis da conversa). */
export const comRecente = (lista: readonly string[], emoji: string, limite = 24) => [emoji, ...lista.filter((e) => e !== emoji)].slice(0, limite);
