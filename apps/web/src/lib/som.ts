/**
 * Som de notificação do Omni (01/12/2026): toca com o Omni aberto quando chega mensagem do WhatsApp,
 * e-mail novo ou aviso do sino. Os sons são sintetizados no navegador (Web Audio): nada de arquivo
 * de áudio nem licença. A escolha vale para o aparelho (localStorage); "nenhum" desliga.
 */

export type IdDoSom = "duplo" | "gota" | "sino" | "marimba" | "bolha" | "cristal" | "acorde" | "discreto";
export type EscolhaDeSom = IdDoSom | "nenhum";

export const SONS: Array<{ id: IdDoSom; nome: string; descricao: string }> = [
  { id: "duplo", nome: "Duplo toque", descricao: "Dois toques curtos subindo" },
  { id: "gota", nome: "Gota", descricao: "Uma gota caindo, rápida" },
  { id: "bolha", nome: "Bolha", descricao: "Um estalo curto subindo" },
  { id: "marimba", nome: "Marimba", descricao: "Três notas de madeira" },
  { id: "sino", nome: "Sino", descricao: "Um sino que ressoa" },
  { id: "cristal", nome: "Cristal", descricao: "Agudo e suave" },
  { id: "acorde", nome: "Acorde", descricao: "Três notas juntas, macio" },
  { id: "discreto", nome: "Discreto", descricao: "Um clique baixinho" },
];
export const SOM_PADRAO: IdDoSom = "duplo";

const CHAVE = "omni-som";
const CHAVE_ULTIMO = "omni-som-em";
// Duas abas abertas (ou WhatsApp e aviso juntos): um toque só.
const INTERVALO_MINIMO_MS = 1500;

/** A escolha guardada (ou o padrão), aceitando só os valores conhecidos. */
export function lerEscolha(valor: string | null): EscolhaDeSom {
  if (valor === "nenhum") return "nenhum";
  return SONS.some((s) => s.id === valor) ? (valor as IdDoSom) : SOM_PADRAO;
}

export function somEscolhido(): EscolhaDeSom {
  try {
    return lerEscolha(localStorage.getItem(CHAVE));
  } catch {
    return SOM_PADRAO;
  }
}

export function escolherSom(escolha: EscolhaDeSom) {
  try {
    localStorage.setItem(CHAVE, escolha);
  } catch {
    // sem armazenamento: vale só nesta tela
  }
}

let contexto: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    contexto ??= new AudioContext();
    if (contexto.state === "suspended") void contexto.resume();
    return contexto;
  } catch {
    return null;
  }
}

/**
 * O navegador só deixa tocar som depois de um toque ou tecla na página: o primeiro gesto prepara o
 * áudio, e os avisos seguintes tocam mesmo com a aba em segundo plano.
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

/** Toca o som escolhido (ou `id`, na prévia). Fora da prévia, um toque por vez entre as abas. */
export function tocarSom(id: EscolhaDeSom = somEscolhido(), opcoes: { previa?: boolean } = {}) {
  if (id === "nenhum") return;
  if (!opcoes.previa) {
    try {
      const ultimo = Number(localStorage.getItem(CHAVE_ULTIMO) ?? 0);
      if (Date.now() - ultimo < INTERVALO_MINIMO_MS) return;
      localStorage.setItem(CHAVE_ULTIMO, String(Date.now()));
    } catch {
      // sem armazenamento: toca
    }
  }
  const ctx = audio();
  if (!ctx || ctx.state !== "running") {
    // Ainda sem gesto na página: tenta depois que o áudio acordar (a prévia sempre tem o clique).
    void ctx?.resume().then(() => sintetizar(ctx, id)).catch(() => undefined);
    return;
  }
  sintetizar(ctx, id);
}

type Nota = { em: number; freq: number; ate?: number; dur: number; ganho?: number; onda?: OscillatorType; ataque?: number };

const NOTAS: Record<IdDoSom, Nota[]> = {
  duplo: [
    { em: 0, freq: 784, dur: 0.12, ganho: 0.22 },
    { em: 0.12, freq: 1047, dur: 0.2, ganho: 0.22 },
  ],
  gota: [{ em: 0, freq: 1300, ate: 520, dur: 0.18, ganho: 0.3 }],
  bolha: [{ em: 0, freq: 280, ate: 950, dur: 0.09, ganho: 0.3 }],
  marimba: [
    { em: 0, freq: 523, dur: 0.35, onda: "triangle", ganho: 0.3 },
    { em: 0.08, freq: 659, dur: 0.35, onda: "triangle", ganho: 0.28 },
    { em: 0.16, freq: 784, dur: 0.45, onda: "triangle", ganho: 0.28 },
    { em: 0, freq: 2093, dur: 0.06, ganho: 0.04 },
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
  discreto: [{ em: 0, freq: 1200, dur: 0.05, ganho: 0.12 }],
};

function sintetizar(ctx: AudioContext, id: IdDoSom) {
  const t = ctx.currentTime + 0.02;
  for (const n of NOTAS[id]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = n.onda ?? "sine";
    const ini = t + n.em;
    o.frequency.setValueAtTime(n.freq, ini);
    if (n.ate) o.frequency.exponentialRampToValueAtTime(n.ate, ini + n.dur);
    // Envelope: sobe rápido e cai como um toque de verdade (sem estalo no fim).
    g.gain.setValueAtTime(0.0001, ini);
    g.gain.exponentialRampToValueAtTime(n.ganho ?? 0.2, ini + (n.ataque ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, ini + n.dur);
    o.connect(g).connect(ctx.destination);
    o.start(ini);
    o.stop(ini + n.dur + 0.05);
  }
}
