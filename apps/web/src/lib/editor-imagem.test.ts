import { describe, expect, it } from "vitest";

import {
  alcaNoPonto,
  anguloNaImagem,
  anguloNaTela,
  aplicar,
  cantoDoObjeto,
  comRecente,
  concluirTexto,
  corDoTextoSobre,
  deOrientado,
  desfazer,
  edicaoInicial,
  encaixarAngulo,
  espelharNaTela,
  gestoDePinca,
  girarEEscalar,
  girarParaEsquerda,
  imagemParaTela,
  inverter,
  longeDoUltimo,
  matrizDaOrientacao,
  meiaCaixaDoTexto,
  moverRecorte,
  multiplicar,
  nomeDeSaida,
  novoHistorico,
  pontoDaAlca,
  pontoNoObjeto,
  paraOrientado,
  recorteComProporcao,
  redimensionarRecorte,
  refazer,
  registrar,
  retanguloDeOrientado,
  retanguloInteiro,
  retanguloParaOrientado,
  retratoDepoisDeGirar,
  rotuloDaProporcao,
  tamanhoDeSaida,
  tamanhoOrientado,
  telaParaImagem,
  temTransparencia,
  tipoDeSaida,
  valorDaProporcao,
  vistaParaCaber,
  type Edicao,
  type Giro,
  type Matriz,
  type ObjetoTexto,
  type Orientacao,
  type Ponto,
  type Retangulo,
} from "./editor-imagem.ts";

const T = { largura: 400, altura: 300 };
const TODAS: Orientacao[] = ([0, 90, 180, 270] as Giro[]).flatMap((giro) => [false, true].map((espelhado) => ({ giro, espelhado })));
const nome = (o: Orientacao) => `${o.giro}°${o.espelhado ? " espelhada" : ""}`;

function perto(p: Ponto, q: Ponto) {
  expect(p.x).toBeCloseTo(q.x, 6);
  expect(p.y).toBeCloseTo(q.y, 6);
}
function pertoR(r: Retangulo, q: Retangulo) {
  expect(r.x).toBeCloseTo(q.x, 6);
  expect(r.y).toBeCloseTo(q.y, 6);
  expect(r.largura).toBeCloseTo(q.largura, 6);
  expect(r.altura).toBeCloseTo(q.altura, 6);
}
function pertoM(m: Matriz, n: Matriz) {
  m.forEach((v, i) => expect(v).toBeCloseTo(n[i]!, 9));
}

describe("orientação", () => {
  it("girar 90° troca largura e altura", () => {
    expect(tamanhoOrientado(T, { giro: 90, espelhado: false })).toEqual({ largura: 300, altura: 400 });
    expect(tamanhoOrientado(T, { giro: 180, espelhado: true })).toEqual({ largura: 400, altura: 300 });
  });
  it("girar 90° no sentido do relógio leva o canto de cima à esquerda para cima à direita", () => {
    perto(paraOrientado({ x: 0, y: 0 }, T, { giro: 90, espelhado: false }), { x: 300, y: 0 });
    perto(paraOrientado({ x: 0, y: 0 }, T, { giro: 270, espelhado: false }), { x: 0, y: 400 });
    perto(paraOrientado({ x: 0, y: 0 }, T, { giro: 180, espelhado: false }), { x: 400, y: 300 });
    perto(paraOrientado({ x: 10, y: 20 }, T, { giro: 0, espelhado: true }), { x: 390, y: 20 });
  });
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: a imagem inteira cabe em [0, L'] × [0, A'] e a volta é exata", (_, o) => {
    const r = retanguloParaOrientado({ x: 0, y: 0, ...T }, T, o);
    pertoR(r, { x: 0, y: 0, ...tamanhoOrientado(T, o) });
    const p = { x: 37, y: 251 };
    perto(deOrientado(paraOrientado(p, T, o), T, o), p);
    const rr = { x: 10, y: 20, largura: 100, altura: 50 };
    pertoR(retanguloDeOrientado(retanguloParaOrientado(rr, T, o), T, o), rr);
  });
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: girar para a esquerda é girar o que se vê", (_, o) => {
    const t = tamanhoOrientado(T, o);
    const giroNaTela: Matriz = [0, -1, 1, 0, 0, t.largura]; // 90° contra o relógio no espaço orientado
    pertoM(matrizDaOrientacao(T, girarParaEsquerda(o)), multiplicar(giroNaTela, matrizDaOrientacao(T, o)));
  });
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: espelhar é espelhar o que se vê (na horizontal da tela)", (_, o) => {
    const t = tamanhoOrientado(T, o);
    const espelhoNaTela: Matriz = [-1, 0, 0, 1, t.largura, 0];
    pertoM(matrizDaOrientacao(T, espelharNaTela(o)), multiplicar(espelhoNaTela, matrizDaOrientacao(T, o)));
  });
  it("quatro giros ou dois espelhos voltam ao começo", () => {
    let o: Orientacao = { giro: 90, espelhado: true };
    for (let i = 0; i < 4; i++) o = girarParaEsquerda(o);
    expect(o).toEqual({ giro: 90, espelhado: true });
    expect(espelharNaTela(espelharNaTela(o))).toEqual(o);
  });
  it("matriz inversa", () => {
    const m: Matriz = [2, 0.5, -1, 3, 10, -4];
    pertoM(multiplicar(m, inverter(m)), [1, 0, 0, 1, 0, 0]);
  });
});

describe("ângulo de textos e emojis", () => {
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: tela → imagem → tela é exato", (_, o) => {
    for (const a of [0, 0.3, -2, 3]) expect(anguloNaTela(anguloNaImagem(a, o), o)).toBeCloseTo(a, 9);
  });
  it("sem espelho, o ângulo na tela é a direção da imagem transformada", () => {
    for (const o of TODAS.filter((x) => !x.espelhado)) {
      const m = matrizDaOrientacao(T, o);
      const a = 0.4;
      const v = { x: m[0] * Math.cos(a) + m[2] * Math.sin(a), y: m[1] * Math.cos(a) + m[3] * Math.sin(a) };
      const t = anguloNaTela(a, o);
      perto({ x: Math.cos(t), y: Math.sin(t) }, v);
    }
  });
  it("espelhar não deixa o texto de cabeça para baixo nem ao contrário", () => {
    expect(anguloNaTela(0, espelharNaTela({ giro: 0, espelhado: false }))).toBeCloseTo(0, 9);
    // Girado 20° para a direita e espelhado: fica girado 20° para a esquerda.
    expect(anguloNaTela(0.35, { giro: 0, espelhado: true })).toBeCloseTo(-0.35, 9);
  });
  it("texto criado com a imagem girada fica em pé na tela", () => {
    const o: Orientacao = { giro: 90, espelhado: false };
    expect(anguloNaTela(anguloNaImagem(0, o), o)).toBeCloseTo(0, 9);
    // Girar a imagem para a esquerda leva o texto junto.
    expect(anguloNaTela(anguloNaImagem(0, o), girarParaEsquerda(o))).toBeCloseTo(-Math.PI / 2, 9);
  });
});

describe("vista", () => {
  it("a região cabe no palco, centralizada, com a margem", () => {
    const v = vistaParaCaber({ x: 0, y: 0, largura: 400, altura: 300 }, { largura: 1000, altura: 500 }, 10);
    expect(v.escala).toBeCloseTo(480 / 300, 9);
    perto(v.deslocamento, { x: (1000 - 400 * v.escala) / 2, y: 10 });
  });
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: tela ↔ imagem, com recorte, é exato", (_, o) => {
    const recorte = { x: 50, y: 40, largura: 200, altura: 100 };
    const rO = retanguloParaOrientado(recorte, T, o);
    const v = vistaParaCaber(rO, { largura: 390, altura: 600 }, 8);
    const p = { x: 123, y: 77 };
    perto(telaParaImagem(imagemParaTela(p, v, T, o), v, T, o), p);
    // Os cantos do recorte vão para as bordas da área ocupada na tela.
    const cantos = [
      imagemParaTela({ x: recorte.x, y: recorte.y }, v, T, o),
      imagemParaTela({ x: recorte.x + recorte.largura, y: recorte.y + recorte.altura }, v, T, o),
    ];
    const xs = cantos.map((c) => c.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(v.deslocamento.x, 6);
    expect(xs[1]).toBeCloseTo(v.deslocamento.x + rO.largura * v.escala, 6);
  });
});

describe("recorte", () => {
  const r = { x: 100, y: 100, largura: 200, altura: 100 };
  const lim = { largura: 400, altura: 300 };
  it("acha cantos, lados, o meio e o que está fora", () => {
    expect(alcaNoPonto({ x: 98, y: 103 }, r, 12)).toBe("nw");
    expect(alcaNoPonto({ x: 305, y: 205 }, r, 12)).toBe("se");
    expect(alcaNoPonto({ x: 200, y: 95 }, r, 12)).toBe("n");
    expect(alcaNoPonto({ x: 299, y: 150 }, r, 12)).toBe("e");
    expect(alcaNoPonto({ x: 200, y: 150 }, r, 12)).toBe("mover");
    expect(alcaNoPonto({ x: 50, y: 150 }, r, 12)).toBeNull();
  });
  it("num recorte pequeno sobra o meio para arrastar", () => {
    expect(alcaNoPonto({ x: 20, y: 20 }, { x: 0, y: 0, largura: 40, altura: 40 }, 24)).toBe("mover");
    expect(alcaNoPonto({ x: 2, y: 2 }, { x: 0, y: 0, largura: 40, altura: 40 }, 24)).toBe("nw");
  });
  it("ponto de cada alça", () => {
    expect(pontoDaAlca(r, "se")).toEqual({ x: 300, y: 200 });
    expect(pontoDaAlca(r, "n")).toEqual({ x: 200, y: 100 });
    expect(pontoDaAlca(r, "w")).toEqual({ x: 100, y: 150 });
  });
  it("arrastar não sai da imagem", () => {
    expect(moverRecorte(r, 500, -500, lim)).toEqual({ x: 200, y: 0, largura: 200, altura: 100 });
    expect(moverRecorte(r, 10, 20, lim)).toEqual({ x: 110, y: 120, largura: 200, altura: 100 });
  });
  it("livre: move só os lados da alça, sem sair da imagem e sem ficar menor que o mínimo", () => {
    expect(redimensionarRecorte(r, "se", { x: 350, y: 260 }, lim, null, 20)).toEqual({ x: 100, y: 100, largura: 250, altura: 160 });
    expect(redimensionarRecorte(r, "nw", { x: -50, y: -50 }, lim, null, 20)).toEqual({ x: 0, y: 0, largura: 300, altura: 200 });
    expect(redimensionarRecorte(r, "e", { x: 50, y: 0 }, lim, null, 20)).toEqual({ x: 100, y: 100, largura: 20, altura: 100 });
    expect(redimensionarRecorte(r, "n", { x: 0, y: 500 }, lim, null, 20)).toEqual({ x: 100, y: 180, largura: 200, altura: 20 });
  });
  it("proporção fixa no canto: o canto oposto fica parado e a proporção vale", () => {
    const q = redimensionarRecorte({ x: 100, y: 100, largura: 160, altura: 90 }, "se", { x: 340, y: 150 }, lim, 16 / 9, 10);
    expect(q.x).toBe(100);
    expect(q.y).toBe(100);
    expect(q.largura / q.altura).toBeCloseTo(16 / 9, 9);
    expect(q.largura).toBeCloseTo(240, 9); // a largura manda (o ponteiro foi mais longe nela)
    const fora = redimensionarRecorte({ x: 100, y: 100, largura: 160, altura: 90 }, "se", { x: 900, y: 900 }, lim, 16 / 9, 10);
    expect(fora.x + fora.largura).toBeLessThanOrEqual(400 + 1e-9);
    expect(fora.y + fora.altura).toBeLessThanOrEqual(300 + 1e-9);
    expect(fora.largura / fora.altura).toBeCloseTo(16 / 9, 9);
    const nw = redimensionarRecorte({ x: 100, y: 100, largura: 100, altura: 100 }, "nw", { x: 60, y: 90 }, lim, 1, 10);
    expect(nw).toEqual({ x: 60, y: 60, largura: 140, altura: 140 });
  });
  it("proporção fixa no lado: cresce centrado no outro eixo e não sai da imagem", () => {
    const q = redimensionarRecorte({ x: 100, y: 100, largura: 100, altura: 100 }, "e", { x: 260, y: 0 }, lim, 1, 10);
    expect(q).toEqual({ x: 100, y: 70, largura: 160, altura: 160 });
    const alto = redimensionarRecorte({ x: 0, y: 0, largura: 100, altura: 100 }, "e", { x: 400, y: 0 }, lim, 1, 10);
    expect(alto).toEqual({ x: 0, y: 0, largura: 300, altura: 300 });
    const s = redimensionarRecorte({ x: 150, y: 0, largura: 100, altura: 50 }, "s", { x: 0, y: 120 }, lim, 2, 10);
    expect(s).toEqual({ x: 80, y: 0, largura: 240, altura: 120 });
  });
  it("escolher a proporção: o maior que cabe, no lugar do recorte", () => {
    const q = recorteComProporcao({ x: 0, y: 0, largura: 400, altura: 300 }, 1, lim);
    expect(q).toEqual({ x: 50, y: 0, largura: 300, altura: 300 });
    const canto = recorteComProporcao({ x: 300, y: 200, largura: 100, altura: 100 }, 16 / 9, lim);
    expect(canto.x + canto.largura).toBeCloseTo(400, 9);
    expect(canto.largura).toBeCloseTo(400, 9);
    expect(canto.altura).toBeCloseTo(225, 9);
    expect(recorteComProporcao(r, null, lim)).toBe(r);
  });
  it("proporções: em pé, original e rótulos", () => {
    expect(valorDaProporcao("livre", false, T)).toBeNull();
    expect(valorDaProporcao("original", false, T)).toBeCloseTo(4 / 3, 9);
    expect(valorDaProporcao("original", true, T)).toBeCloseTo(3 / 4, 9);
    expect(valorDaProporcao("16:9", true, T)).toBeCloseTo(9 / 16, 9);
    expect(rotuloDaProporcao("4:3", true)).toBe("3:4");
    expect(rotuloDaProporcao("16:9", false)).toBe("16:9");
    expect(retratoDepoisDeGirar("4:3", false)).toBe(true);
    expect(retratoDepoisDeGirar("original", false)).toBe(false);
    expect(retratoDepoisDeGirar("1:1", false)).toBe(false);
  });
  it("em pixels inteiros, dentro da imagem", () => {
    expect(retanguloInteiro({ x: 10.4, y: -0.2, largura: 100.3, altura: 400 }, lim)).toEqual({ x: 10, y: 0, largura: 101, altura: 300 });
    expect(retanguloInteiro({ x: 399.9, y: 0, largura: 0.01, altura: 0.01 }, lim)).toEqual({ x: 399, y: 0, largura: 1, altura: 1 });
  });
  it.each(TODAS.map((o) => [nome(o), o] as const))("%s: proporção aplicada no espaço orientado é a que se vê", (_, o) => {
    const tO = tamanhoOrientado(T, o);
    const rO = recorteComProporcao({ x: 0, y: 0, ...tO }, 16 / 9, tO);
    const naImagem = retanguloDeOrientado(rO, T, o);
    const deVolta = retanguloParaOrientado(naImagem, T, o);
    expect(deVolta.largura / deVolta.altura).toBeCloseTo(16 / 9, 9);
  });
});

describe("textos e emojis", () => {
  it("toque dentro da caixa girada", () => {
    const c = { x: 100, y: 100 };
    const meia = { largura: 50, altura: 10 };
    expect(pontoNoObjeto({ x: 140, y: 105 }, c, meia, 0)).toBe(true);
    expect(pontoNoObjeto({ x: 100, y: 140 }, c, meia, 0)).toBe(false);
    expect(pontoNoObjeto({ x: 100, y: 140 }, c, meia, Math.PI / 2)).toBe(true);
  });
  it("cantos da caixa girada", () => {
    perto(cantoDoObjeto({ x: 0, y: 0 }, { largura: 10, altura: 5 }, 0, 1, 1), { x: 10, y: 5 });
    perto(cantoDoObjeto({ x: 0, y: 0 }, { largura: 10, altura: 5 }, Math.PI / 2, 1, 1), { x: -5, y: 10 });
  });
  it("alça de girar e redimensionar", () => {
    const g = girarEEscalar({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 20 });
    expect(g.fator).toBeCloseTo(2, 9);
    expect(g.giro).toBeCloseTo(Math.PI / 2, 9);
  });
  it("pinça com dois dedos", () => {
    const g = gestoDePinca({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }, { x: 5, y: 35 });
    expect(g.fator).toBeCloseTo(3, 9);
    expect(g.giro).toBeCloseTo(Math.PI / 2, 9);
    perto(g.deslocamento, { x: 0, y: 20 });
  });
  it("encaixa perto de 0° e 90°", () => {
    expect(encaixarAngulo(0.03)).toBe(0);
    expect(encaixarAngulo(Math.PI / 2 + 0.02)).toBeCloseTo(Math.PI / 2, 9);
    expect(encaixarAngulo(0.3)).toBe(0.3);
  });
  it("caixa do texto", () => {
    const m = meiaCaixaDoTexto([2, 3], 10);
    expect(m.largura).toBeCloseTo(15 + 4.5, 9);
    expect(m.altura).toBeCloseTo(13 + 2, 9);
    expect(meiaCaixaDoTexto([], 10).altura).toBeGreaterThan(0);
  });
  it("cor da letra sobre o fundo", () => {
    expect(corDoTextoSobre("#ffffff")).toBe("#000000");
    expect(corDoTextoSobre("#ffcc00")).toBe("#000000");
    expect(corDoTextoSobre("#000000")).toBe("#ffffff");
    expect(corDoTextoSobre("#0a84ff")).toBe("#ffffff");
    expect(corDoTextoSobre("vermelho")).toBe("#ffffff");
  });
  it("traço só guarda o ponto que andou", () => {
    expect(longeDoUltimo([], { x: 0, y: 0 }, 2)).toBe(true);
    expect(longeDoUltimo([0, 0], { x: 1, y: 1 }, 2)).toBe(false);
    expect(longeDoUltimo([0, 0, 5, 5], { x: 8, y: 5 }, 2)).toBe(true);
  });

  const base: Edicao = edicaoInicial(T);
  const criar = (texto: string): ObjetoTexto => ({ id: "novo", tipo: "texto", texto, cor: "#ffffff", fundo: false, centro: { x: 1, y: 2 }, tamanho: 20, angulo: 0 });
  it("texto novo entra; vazio não entra", () => {
    const r = concluirTexto(base, { id: null, texto: "  Olá  ", cor: "#ffffff", fundo: false }, criar);
    expect(r.id).toBe("novo");
    expect(r.edicao.objetos).toHaveLength(1);
    expect((r.edicao.objetos[0] as ObjetoTexto).texto).toBe("Olá");
    const vazio = concluirTexto(base, { id: null, texto: " \n ", cor: "#ffffff", fundo: false }, criar);
    expect(vazio.edicao).toBe(base);
    expect(vazio.id).toBeNull();
  });
  it("texto editado muda; igual não muda nada; apagado sai", () => {
    const com = concluirTexto(base, { id: null, texto: "Olá", cor: "#ffffff", fundo: false }, criar).edicao;
    expect(concluirTexto(com, { id: "novo", texto: "Olá", cor: "#ffffff", fundo: false }, criar).edicao).toBe(com);
    const cor = concluirTexto(com, { id: "novo", texto: "Olá", cor: "#000000", fundo: true }, criar).edicao;
    expect(cor.objetos[0]).toMatchObject({ cor: "#000000", fundo: true, texto: "Olá", centro: { x: 1, y: 2 } });
    const sem = concluirTexto(com, { id: "novo", texto: "", cor: "#ffffff", fundo: false }, criar);
    expect(sem.edicao.objetos).toHaveLength(0);
    expect(sem.id).toBeNull();
  });
});

describe("desfazer e refazer", () => {
  it("cada passo volta e vai", () => {
    let h = novoHistorico("a");
    h = registrar(h, "b");
    h = registrar(h, "c");
    expect(h.presente).toBe("c");
    h = desfazer(h);
    expect(h.presente).toBe("b");
    h = desfazer(h);
    expect(h.presente).toBe("a");
    expect(desfazer(h)).toBe(h);
    h = refazer(h);
    expect(h.presente).toBe("b");
    h = refazer(h);
    expect(h.presente).toBe("c");
    expect(refazer(h)).toBe(h);
  });
  it("um passo novo apaga o refazer; o mesmo estado não conta", () => {
    let h = registrar(registrar(novoHistorico(1), 2), 3);
    h = desfazer(h);
    h = registrar(h, 4);
    expect(h.futuro).toHaveLength(0);
    expect(h.passado).toEqual([1, 2]);
    expect(registrar(h, 4)).toBe(h);
  });
  it("guarda até o limite", () => {
    let h = novoHistorico(0);
    for (let i = 1; i <= 10; i++) h = registrar(h, i, 3);
    expect(h.passado).toEqual([7, 8, 9]);
  });
  it("desfazer tudo volta exatamente ao estado inicial (sem alterações)", () => {
    const ini = edicaoInicial(T);
    let h = novoHistorico(ini);
    h = registrar(h, { ...ini, orientacao: { giro: 270, espelhado: false } });
    h = registrar(h, { ...h.presente, tracos: [{ id: "t", tipo: "caneta", cor: "#fff", espessura: 3, pontos: [1, 2] }] });
    h = desfazer(desfazer(h));
    expect(h.presente).toBe(ini);
  });
});

describe("arquivo final", () => {
  it("lado maior até 4096 e área até 16 milhões, sem ampliar", () => {
    expect(tamanhoDeSaida({ largura: 8000, altura: 6000 })).toMatchObject({ largura: 4096, altura: 3072 });
    expect(tamanhoDeSaida({ largura: 1200, altura: 900 })).toEqual({ largura: 1200, altura: 900, escala: 1 });
    const quadrada = tamanhoDeSaida({ largura: 4096, altura: 4096 });
    expect(quadrada.largura * quadrada.altura).toBeLessThanOrEqual(16_000_000 + 2 * 4096);
    expect(quadrada.largura).toBe(4000);
    const fina = tamanhoDeSaida({ largura: 10000, altura: 10 });
    expect(fina).toMatchObject({ largura: 4096, altura: 4 });
  });
  it("tipo: PNG só com transparência", () => {
    expect(tipoDeSaida(true)).toBe("image/png");
    expect(tipoDeSaida(false)).toBe("image/jpeg");
  });
  it("mantém o nome; troca a extensão só quando o tipo muda", () => {
    expect(nomeDeSaida("foto.jpg", "image/jpeg")).toBe("foto.jpg");
    expect(nomeDeSaida("IMG_1234.JPEG", "image/jpeg")).toBe("IMG_1234.JPEG");
    expect(nomeDeSaida("tela.png", "image/png")).toBe("tela.png");
    expect(nomeDeSaida("tela.png", "image/jpeg")).toBe("tela.jpg");
    expect(nomeDeSaida("figura.webp", "image/png")).toBe("figura.png");
    expect(nomeDeSaida("relatorio.final.v2.webp", "image/jpeg")).toBe("relatorio.final.v2.jpg");
    expect(nomeDeSaida("sem-extensao", "image/jpeg")).toBe("sem-extensao.jpg");
    expect(nomeDeSaida("", "image/jpeg")).toBe("imagem.jpg");
  });
  it("transparência pelo canal alfa", () => {
    expect(temTransparencia([0, 0, 0, 255, 9, 9, 9, 255])).toBe(false);
    expect(temTransparencia([0, 0, 0, 255, 9, 9, 9, 254])).toBe(true);
    expect(temTransparencia(new Uint8ClampedArray(0))).toBe(false);
  });
  it("emojis recentes: o último na frente, sem repetir, até o limite", () => {
    expect(comRecente(["😀", "👍", "🔥"], "👍")).toEqual(["👍", "😀", "🔥"]);
    expect(comRecente(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });
  it("aplicar com a identidade não muda o ponto", () => {
    perto(aplicar([1, 0, 0, 1, 0, 0], { x: 3, y: 4 }), { x: 3, y: 4 });
  });
});
