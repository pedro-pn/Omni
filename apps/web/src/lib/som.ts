/**
 * Som de notificação do Omni (01/12/2026): toca com o Omni aberto quando chega mensagem do WhatsApp,
 * e-mail novo ou aviso do sino, com um som para cada situação. Os sons são sintetizados no navegador
 * (Web Audio): nada de arquivo de áudio nem licença. A escolha vale para o aparelho (localStorage);
 * "nenhum" desliga a situação.
 *
 * Timbres de instrumento por síntese: parciais com queda própria (o brilho da celesta, a madeira do
 * xilofone), batida da baqueta (ruído curto filtrado), trêmolo (o motor do vibrafone), corda
 * dedilhada (Karplus-Strong) e FM (piano elétrico).
 */

export type IdDoSom =
  | "celesta" | "vibrafone" | "xilofone" | "glockenspiel" | "marimba" | "caixinha" | "kalimba" | "sinos" | "steel"
  | "violao" | "harpa" | "pizzicato" | "epiano"
  | "duplo" | "gota" | "bolha" | "sino" | "cristal" | "acorde" | "discreto" | "ping" | "campainha" | "toctoc" | "assobio" | "moeda" | "sonar" | "recado" | "gotas" | "alerta";
export type EscolhaDeSom = IdDoSom | "nenhum";
export type Situacao = "whatsapp" | "email" | "aviso";
export type Escolhas = Record<Situacao, EscolhaDeSom>;
export type Familia = "Percussão afinada" | "Cordas e teclas" | "Sintéticos";

export const FAMILIAS: Familia[] = ["Percussão afinada", "Cordas e teclas", "Sintéticos"];

export const SONS: Array<{ id: IdDoSom; nome: string; descricao: string; familia: Familia }> = [
  { id: "celesta", nome: "Celesta", descricao: "Plaquinhas de aço, brilhante e doce", familia: "Percussão afinada" },
  { id: "vibrafone", nome: "Vibrafone", descricao: "Metal com o tremor do motor", familia: "Percussão afinada" },
  { id: "xilofone", nome: "Xilofone", descricao: "Madeira seca, três notas", familia: "Percussão afinada" },
  { id: "glockenspiel", nome: "Glockenspiel", descricao: "Metal agudo que ressoa", familia: "Percussão afinada" },
  { id: "marimba", nome: "Marimba", descricao: "Madeira grave e redonda", familia: "Percussão afinada" },
  { id: "caixinha", nome: "Caixinha de música", descricao: "Três notas de pente de metal", familia: "Percussão afinada" },
  { id: "kalimba", nome: "Kalimba", descricao: "Lâminas tocadas com o polegar", familia: "Percussão afinada" },
  { id: "sinos", nome: "Sinos tubulares", descricao: "Dois sinos longos", familia: "Percussão afinada" },
  { id: "steel", nome: "Steel drum", descricao: "Tambor de aço do Caribe", familia: "Percussão afinada" },
  { id: "violao", nome: "Violão", descricao: "Três cordas dedilhadas", familia: "Cordas e teclas" },
  { id: "harpa", nome: "Harpa", descricao: "Arpejo de cordas subindo", familia: "Cordas e teclas" },
  { id: "pizzicato", nome: "Pizzicato", descricao: "Corda beliscada, curta", familia: "Cordas e teclas" },
  { id: "epiano", nome: "Piano elétrico", descricao: "Duas notas de piano de palco", familia: "Cordas e teclas" },
  { id: "duplo", nome: "Duplo toque", descricao: "Dois toques curtos subindo", familia: "Sintéticos" },
  { id: "gota", nome: "Gota", descricao: "Uma gota caindo, rápida", familia: "Sintéticos" },
  { id: "gotas", nome: "Gotas", descricao: "Duas gotas seguidas", familia: "Sintéticos" },
  { id: "bolha", nome: "Bolha", descricao: "Um estalo curto subindo", familia: "Sintéticos" },
  { id: "ping", nome: "Ping", descricao: "Um ping limpo e brilhante", familia: "Sintéticos" },
  { id: "recado", nome: "Recado", descricao: "Três notas agudas e ligeiras", familia: "Sintéticos" },
  { id: "sino", nome: "Sino", descricao: "Um sino que ressoa", familia: "Sintéticos" },
  { id: "cristal", nome: "Cristal", descricao: "Agudo e suave", familia: "Sintéticos" },
  { id: "acorde", nome: "Acorde", descricao: "Três notas juntas, macio", familia: "Sintéticos" },
  { id: "campainha", nome: "Campainha", descricao: "Ding-dong de porta", familia: "Sintéticos" },
  { id: "toctoc", nome: "Toc-toc", descricao: "Duas batidas de madeira", familia: "Sintéticos" },
  { id: "assobio", nome: "Assobio", descricao: "Sobe e desce, curto", familia: "Sintéticos" },
  { id: "moeda", nome: "Moeda", descricao: "Duas notas de jogo", familia: "Sintéticos" },
  { id: "sonar", nome: "Sonar", descricao: "Grave, com eco", familia: "Sintéticos" },
  { id: "alerta", nome: "Alerta", descricao: "Dois tons alternando, pede atenção", familia: "Sintéticos" },
  { id: "discreto", nome: "Discreto", descricao: "Um clique baixinho", familia: "Sintéticos" },
];

/**
 * As situações: o som principal (o padrão de todo mundo) e as opções que cada pessoa pode escolher
 * em Notificações e app (curadoria feita nas prévias). Sem `opcoes`, todos os sons valem.
 */
export const SITUACOES: Array<{ id: Situacao; nome: string; padrao: IdDoSom; opcoes?: IdDoSom[] }> = [
  { id: "whatsapp", nome: "WhatsApp", padrao: "duplo" },
  { id: "email", nome: "E-mail", padrao: "gota" },
  { id: "aviso", nome: "Avisos do sino", padrao: "marimba" },
];

/** Os sons que a pessoa pode escolher nesta situação: o principal primeiro e as opções. */
export function sonsDaSituacao(s: Situacao): IdDoSom[] {
  const sit = SITUACOES.find((x) => x.id === s)!;
  if (!sit.opcoes) return SONS.map((x) => x.id);
  return [sit.padrao, ...sit.opcoes.filter((id) => id !== sit.padrao)];
}

const CHAVE = "omni-som";
const CHAVE_ULTIMO = "omni-som-em";
// Duas abas abertas (ou WhatsApp e aviso juntos): um toque só.
const INTERVALO_MINIMO_MS = 1500;

const valida = (v: unknown): EscolhaDeSom | null => (v === "nenhum" || SONS.some((s) => s.id === v) ? (v as EscolhaDeSom) : null);
// Fora das opções da situação (a curadoria mudou), volta ao principal.
const naSituacao = (s: Situacao, v: EscolhaDeSom | null): EscolhaDeSom | null => (v === "nenhum" || (v && sonsDaSituacao(s).includes(v)) ? v : null);

/** As escolhas guardadas (JSON por situação; a de antes, um som só, vale para as três), com o padrão no que faltar. */
export function lerEscolhas(valor: string | null): Escolhas {
  const r = Object.fromEntries(SITUACOES.map((s) => [s.id, s.padrao])) as Escolhas;
  if (!valor) return r;
  const antiga = valida(valor);
  if (antiga) return Object.fromEntries(SITUACOES.map((s) => [s.id, naSituacao(s.id, antiga) ?? s.padrao])) as Escolhas;
  try {
    const obj = JSON.parse(valor) as Record<string, unknown>;
    for (const s of SITUACOES) r[s.id] = naSituacao(s.id, valida(obj?.[s.id])) ?? s.padrao;
  } catch {
    // guardado estragado: fica o padrão
  }
  return r;
}

export function escolhasDoAparelho(): Escolhas {
  try {
    return lerEscolhas(localStorage.getItem(CHAVE));
  } catch {
    return lerEscolhas(null);
  }
}

export function guardarEscolhas(e: Escolhas) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(e));
  } catch {
    // sem armazenamento: vale só nesta tela
  }
}

let contexto: AudioContext | null = null;
let saida: AudioNode | null = null;
function audio(): AudioContext | null {
  try {
    if (!contexto) {
      contexto = new AudioContext();
      // Um compressor na saída: notas juntas (acordes, parciais) não estouram.
      const c = contexto.createDynamicsCompressor();
      c.threshold.value = -12;
      c.ratio.value = 4;
      c.connect(contexto.destination);
      saida = c;
    }
    if (contexto.state === "suspended") void contexto.resume();
    return contexto;
  } catch {
    return null;
  }
}

/**
 * O navegador só deixa tocar som depois de um toque ou tecla na página: o primeiro gesto prepara o
 * áudio, e os avisos seguintes tocam mesmo com a aba em segundo plano. Devolve a limpeza.
 */
export function prepararSom(): () => void {
  const parar = () => {
    window.removeEventListener("pointerdown", preparar);
    window.removeEventListener("keydown", preparar);
  };
  const preparar = () => {
    audio();
    parar();
  };
  window.addEventListener("pointerdown", preparar);
  window.addEventListener("keydown", preparar);
  return parar;
}

/** A notificação desta situação: o som escolhido neste aparelho, um toque por vez entre as abas. */
export function tocarNotificacao(situacao: Situacao) {
  const id = escolhasDoAparelho()[situacao];
  if (id === "nenhum") return;
  try {
    const ultimo = Number(localStorage.getItem(CHAVE_ULTIMO) ?? 0);
    if (Date.now() - ultimo < INTERVALO_MINIMO_MS) return;
    localStorage.setItem(CHAVE_ULTIMO, String(Date.now()));
  } catch {
    // sem armazenamento: toca
  }
  tocar(id);
}

/** Prévia (Notificações e app): toca na hora, sem a trava entre abas. */
export function ouvirSom(id: IdDoSom) {
  tocar(id);
}

function tocar(id: IdDoSom) {
  const ctx = audio();
  if (!ctx) return;
  if (ctx.state !== "running") {
    // Ainda sem gesto na página: toca quando o áudio acordar.
    void ctx.resume().then(() => sintetizar(ctx, id)).catch(() => undefined);
    return;
  }
  sintetizar(ctx, id);
}

// ---------------------------------------------------------------- síntese

/** [razão da frequência, ganho, quanto da duração a parcial dura] */
type Parcial = [number, number, number];
type Timbre = {
  parciais?: Parcial[];
  ataque: number;
  /** Duração da nota (s). */
  queda: number;
  /** Batida da baqueta: ruído curto filtrado, com este ganho relativo. */
  batida?: number;
  /** Trêmolo [Hz, profundidade 0–1]. */
  tremolo?: [number, number];
  /** Corda dedilhada (Karplus-Strong): quanto a corda segura a cada volta (0.98–0.999). */
  corda?: number;
  /** FM [razão do modulador, índice]. */
  fm?: [number, number];
};

const TIMBRES = {
  celesta: { parciais: [[1, 1, 1], [2, 0.14, 0.5], [3, 0.05, 0.3], [4, 0.28, 0.35]], ataque: 0.003, queda: 1.1, batida: 0.04 },
  vibrafone: { parciais: [[1, 1, 1], [4, 0.28, 0.25], [10, 0.05, 0.1]], ataque: 0.003, queda: 1.7, tremolo: [5.5, 0.35], batida: 0.03 },
  xilofone: { parciais: [[1, 1, 1], [3, 0.45, 0.5], [6, 0.12, 0.3], [10, 0.05, 0.15]], ataque: 0.001, queda: 0.38, batida: 0.12 },
  glockenspiel: { parciais: [[1, 1, 1], [2.76, 0.45, 0.6], [5.4, 0.25, 0.35], [8.93, 0.1, 0.2]], ataque: 0.001, queda: 1.3, batida: 0.05 },
  marimba: { parciais: [[1, 1, 1], [4, 0.35, 0.3], [10, 0.06, 0.12]], ataque: 0.002, queda: 0.7, batida: 0.06 },
  caixinha: { parciais: [[1, 1, 1], [2, 0.2, 0.4], [5.6, 0.12, 0.2]], ataque: 0.002, queda: 0.9, batida: 0.03 },
  kalimba: { parciais: [[1, 1, 1], [5.95, 0.3, 0.15], [2, 0.08, 0.4]], ataque: 0.004, queda: 1.0, batida: 0.05 },
  sinos: { parciais: [[1, 1, 1], [2.76, 0.6, 0.7], [5.4, 0.4, 0.5], [8.93, 0.2, 0.35], [0.5, 0.15, 1]], ataque: 0.002, queda: 1.9, batida: 0.03 },
  steel: { parciais: [[1, 1, 1], [2, 0.5, 0.6], [3, 0.25, 0.4], [4.1, 0.12, 0.25]], ataque: 0.004, queda: 0.8, batida: 0.04 },
  violao: { ataque: 0, queda: 1.1, corda: 0.996 },
  harpa: { ataque: 0, queda: 1.3, corda: 0.998 },
  pizzicato: { ataque: 0, queda: 0.4, corda: 0.985 },
  epiano: { ataque: 0.003, queda: 1.2, fm: [1, 2.5] },
} satisfies Record<string, Timbre>;
type NomeDoTimbre = keyof typeof TIMBRES;

/** Uma nota: sintética (onda, glissando) ou de um instrumento (timbre). */
type Nota = { em: number; freq: number; ate?: number; dur?: number; ganho?: number; onda?: OscillatorType; ataque?: number; timbre?: NomeDoTimbre };

const inst = (timbre: NomeDoTimbre, ganho: number, notas: Array<[number, number]>): Nota[] => notas.map(([em, freq]) => ({ em, freq, timbre, ganho }));

const NOTAS: Record<IdDoSom, Nota[]> = {
  celesta: inst("celesta", 0.2, [[0, 1047], [0.11, 1568]]),
  vibrafone: inst("vibrafone", 0.22, [[0, 659], [0.12, 988]]),
  xilofone: inst("xilofone", 0.24, [[0, 784], [0.08, 1047], [0.16, 1319]]),
  glockenspiel: inst("glockenspiel", 0.14, [[0, 1319], [0.12, 2093]]),
  marimba: inst("marimba", 0.26, [[0, 523], [0.09, 659], [0.18, 784]]),
  caixinha: inst("caixinha", 0.16, [[0, 1047], [0.13, 1319], [0.26, 1568]]),
  kalimba: inst("kalimba", 0.24, [[0, 440], [0.15, 659]]),
  sinos: inst("sinos", 0.16, [[0, 392], [0.22, 587]]),
  steel: inst("steel", 0.22, [[0, 587], [0.13, 880]]),
  violao: inst("violao", 0.3, [[0, 330], [0.06, 494], [0.12, 659]]),
  harpa: inst("harpa", 0.24, [[0, 523], [0.05, 659], [0.1, 784], [0.15, 1047], [0.2, 1319]]),
  pizzicato: inst("pizzicato", 0.32, [[0, 784], [0.12, 1175]]),
  epiano: inst("epiano", 0.2, [[0, 659], [0.13, 880]]),
  duplo: [
    { em: 0, freq: 784, dur: 0.12, ganho: 0.22 },
    { em: 0.12, freq: 1047, dur: 0.2, ganho: 0.22 },
  ],
  gota: [{ em: 0, freq: 1300, ate: 520, dur: 0.18, ganho: 0.3 }],
  gotas: [
    { em: 0, freq: 1500, ate: 700, dur: 0.12, ganho: 0.25 },
    { em: 0.15, freq: 1200, ate: 560, dur: 0.14, ganho: 0.2 },
  ],
  bolha: [{ em: 0, freq: 280, ate: 950, dur: 0.09, ganho: 0.3 }],
  ping: [
    { em: 0, freq: 1760, dur: 0.3, ganho: 0.2 },
    { em: 0, freq: 3520, dur: 0.08, ganho: 0.03 },
  ],
  recado: [
    { em: 0, freq: 1319, dur: 0.07, ganho: 0.14 },
    { em: 0.07, freq: 1568, dur: 0.07, ganho: 0.14 },
    { em: 0.14, freq: 2093, dur: 0.2, ganho: 0.14 },
  ],
  sino: [
    { em: 0, freq: 880, dur: 1.3, ganho: 0.2 },
    { em: 0, freq: 1760, dur: 0.7, ganho: 0.07 },
    { em: 0, freq: 2640, dur: 0.4, ganho: 0.05 },
  ],
  cristal: [
    { em: 0, freq: 1568, dur: 0.8, ganho: 0.12 },
    { em: 0.07, freq: 2093, dur: 0.9, ganho: 0.1 },
  ],
  acorde: [
    { em: 0, freq: 523, dur: 0.8, ganho: 0.12, ataque: 0.03 },
    { em: 0, freq: 659, dur: 0.8, ganho: 0.1, ataque: 0.03 },
    { em: 0, freq: 784, dur: 0.8, ganho: 0.1, ataque: 0.03 },
  ],
  campainha: [
    { em: 0, freq: 659, dur: 0.55, ganho: 0.2 },
    { em: 0.32, freq: 523, dur: 0.8, ganho: 0.2 },
  ],
  toctoc: [
    { em: 0, freq: 330, dur: 0.1, onda: "triangle", ganho: 0.38 },
    { em: 0, freq: 990, dur: 0.03, ganho: 0.05 },
    { em: 0.15, freq: 330, dur: 0.1, onda: "triangle", ganho: 0.38 },
    { em: 0.15, freq: 990, dur: 0.03, ganho: 0.05 },
  ],
  assobio: [
    { em: 0, freq: 700, ate: 1500, dur: 0.14, ganho: 0.16 },
    { em: 0.14, freq: 1500, ate: 1000, dur: 0.18, ganho: 0.14 },
  ],
  moeda: [
    { em: 0, freq: 988, dur: 0.08, onda: "triangle", ganho: 0.22 },
    { em: 0.08, freq: 1319, dur: 0.38, onda: "triangle", ganho: 0.22 },
  ],
  sonar: [
    { em: 0, freq: 520, dur: 0.9, ganho: 0.22, ataque: 0.01 },
    { em: 0.38, freq: 520, dur: 0.6, ganho: 0.07, ataque: 0.01 },
  ],
  alerta: [
    { em: 0, freq: 880, dur: 0.14, ganho: 0.18 },
    { em: 0.16, freq: 660, dur: 0.14, ganho: 0.18 },
    { em: 0.32, freq: 880, dur: 0.14, ganho: 0.18 },
    { em: 0.48, freq: 660, dur: 0.2, ganho: 0.18 },
  ],
  discreto: [{ em: 0, freq: 1200, dur: 0.05, ganho: 0.12 }],
};

/** Envelope: sobe em `ataque` e cai até sumir em `dur` (exponencial, sem estalo). */
function envelope(ctx: AudioContext, ini: number, pico: number, ataque: number, dur: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, ini);
  g.gain.exponentialRampToValueAtTime(Math.max(pico, 0.0002), ini + Math.max(ataque, 0.001));
  g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
  return g;
}

let ruido: AudioBuffer | null = null;
function batida(ctx: AudioContext, destino: AudioNode, ini: number, freq: number, ganho: number) {
  if (!ruido || ruido.sampleRate !== ctx.sampleRate) {
    ruido = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.04), ctx.sampleRate);
    const d = ruido.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = ruido;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = Math.min(freq * 3, 9000);
  f.Q.value = 1.2;
  src.connect(f).connect(envelope(ctx, ini, ganho, 0.001, 0.03)).connect(destino);
  src.start(ini);
  src.stop(ini + 0.04);
}

function corda(ctx: AudioContext, destino: AudioNode, ini: number, freq: number, ganho: number, dur: number, segura: number) {
  const sr = ctx.sampleRate;
  const total = Math.ceil(sr * dur);
  const buf = ctx.createBuffer(1, total, sr);
  const d = buf.getChannelData(0);
  const n = Math.max(2, Math.round(sr / freq));
  // Ruído suavizado como "pluck"; depois cada volta na corda tira um pouco dos agudos.
  let ant = 0;
  for (let i = 0; i < n && i < total; i += 1) {
    const r = Math.random() * 2 - 1;
    d[i] = (r + ant) / 2;
    ant = r;
  }
  for (let i = n; i < total; i += 1) d[i] = segura * 0.5 * (d[i - n]! + d[i - n + 1 < i ? i - n + 1 : i - n]!);
  // Some no fim, sem estalo.
  const fim = Math.min(total, Math.ceil(sr * 0.03));
  for (let i = 0; i < fim; i += 1) d[total - 1 - i]! *= i / fim;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = ganho;
  src.connect(g).connect(destino);
  src.start(ini);
}

function instrumento(ctx: AudioContext, destino: AudioNode, n: Nota, ini: number) {
  const t: Timbre = TIMBRES[n.timbre!];
  const dur = n.dur ?? t.queda;
  const pico = n.ganho ?? 0.2;
  if (t.corda) return corda(ctx, destino, ini, n.freq, pico, dur, t.corda);
  let alvo: AudioNode = destino;
  if (t.tremolo) {
    // Trêmolo: o volume da nota oscila (o motor do vibrafone).
    const trem = ctx.createGain();
    trem.gain.value = 1 - t.tremolo[1];
    const lfo = ctx.createOscillator();
    lfo.frequency.value = t.tremolo[0];
    const prof = ctx.createGain();
    prof.gain.value = t.tremolo[1];
    lfo.connect(prof).connect(trem.gain);
    trem.connect(destino);
    lfo.start(ini);
    lfo.stop(ini + dur + 0.05);
    alvo = trem;
  }
  if (t.fm) {
    const portadora = ctx.createOscillator();
    portadora.frequency.value = n.freq;
    const mod = ctx.createOscillator();
    mod.frequency.value = n.freq * t.fm[0];
    const indice = ctx.createGain();
    indice.gain.setValueAtTime(n.freq * t.fm[1], ini);
    indice.gain.exponentialRampToValueAtTime(n.freq * 0.05, ini + dur * 0.5);
    mod.connect(indice).connect(portadora.frequency);
    portadora.connect(envelope(ctx, ini, pico, t.ataque, dur)).connect(alvo);
    for (const o of [portadora, mod]) {
      o.start(ini);
      o.stop(ini + dur + 0.05);
    }
  }
  for (const [razao, g, quanto] of t.parciais ?? []) {
    const o = ctx.createOscillator();
    o.frequency.value = n.freq * razao;
    o.connect(envelope(ctx, ini, pico * g, t.ataque, Math.max(0.04, dur * quanto))).connect(alvo);
    o.start(ini);
    o.stop(ini + dur * quanto + 0.05);
  }
  if (t.batida) batida(ctx, destino, ini, n.freq, pico * t.batida * 4);
}

function sintetizar(ctx: AudioContext, id: IdDoSom) {
  const destino = saida ?? ctx.destination;
  const t = ctx.currentTime + 0.02;
  for (const n of NOTAS[id]) {
    const ini = t + n.em;
    if (n.timbre) {
      instrumento(ctx, destino, n, ini);
      continue;
    }
    const dur = n.dur ?? 0.2;
    const o = ctx.createOscillator();
    o.type = n.onda ?? "sine";
    o.frequency.setValueAtTime(n.freq, ini);
    if (n.ate) o.frequency.exponentialRampToValueAtTime(n.ate, ini + dur);
    o.connect(envelope(ctx, ini, n.ganho ?? 0.2, n.ataque ?? 0.005, dur)).connect(destino);
    o.start(ini);
    o.stop(ini + dur + 0.05);
  }
}
