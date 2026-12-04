/**
 * Tom de chamada da ligação feita pelo Omni (04/12/2026): enquanto o contato não atende ("Chamando…"),
 * toca o tom de controle de chamada do padrão brasileiro — 425 Hz, 1 s ligado e 4 s desligado —, o
 * mesmo "tuuu… tuuu…" do telefone. Sintetizado no navegador (Web Audio), sem arquivo de áudio.
 *
 * Toca no contexto de áudio da própria ligação: criado e retomado no clique de Ligar, ele já está
 * liberado (no iPhone, um contexto novo fora do gesto nasce mudo), e só a aba que tem o áudio da linha
 * toca. O microfone que capta o tom não chega ao contato nem à gravação: o serviço de voz descarta o
 * microfone até a ligação ficar ativa.
 */
export const TOM_DE_CHAMADA = {
  frequencia: 425,
  /** Quanto cada toque dura (s). */
  ligado: 1,
  /** De um toque ao início do seguinte (s): 1 s ligado e 4 s desligado. */
  periodo: 5,
  ganho: 0.12,
} as const;

// Subida e descida de cada toque (s): sem estalo nas pontas.
const RAMPA = 0.015;
// O relógio do áudio agenda os toques adiante: a aba em segundo plano atrasa os timers, não o áudio.
const ADIANTE = 15;

/** A ligação feita que está chamando o contato (ainda não atendeu). */
export function chamandoOContato(chamada: { direction: string; state: string } | null | undefined): boolean {
  return chamada?.direction === "saida" && chamada.state === "tocando";
}

/**
 * Os inícios (no relógio do áudio) dos toques a agendar até `ate`, a partir de `proximo` e no ritmo do
 * período. Toque que já devia ter começado (o timer atrasou) fica de fora, sem perder o ritmo.
 */
export function toquesAte(proximo: number, agora: number, ate: number, periodo: number = TOM_DE_CHAMADA.periodo): number[] {
  let ini = proximo;
  if (ini < agora) ini += Math.ceil((agora - ini) / periodo) * periodo;
  const r: number[] = [];
  for (; ini <= ate; ini += periodo) r.push(ini);
  return r;
}

/** Toca o tom de chamada no contexto da ligação até a função devolvida ser chamada. */
export function tocarTomDeChamada(ctx: AudioContext): () => void {
  if (ctx.state === "closed") return () => undefined;
  if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
  let osc: OscillatorNode;
  let volume: GainNode;
  try {
    osc = ctx.createOscillator();
    osc.frequency.value = TOM_DE_CHAMADA.frequencia;
    volume = ctx.createGain();
    volume.gain.value = 0;
    osc.connect(volume).connect(ctx.destination);
    osc.start();
  } catch {
    return () => undefined;
  }
  const { ligado, periodo, ganho } = TOM_DE_CHAMADA;
  let proximo = ctx.currentTime + 0.05;
  const agendar = () => {
    for (const ini of toquesAte(proximo, ctx.currentTime, ctx.currentTime + ADIANTE, periodo)) {
      volume.gain.setValueAtTime(0, ini);
      volume.gain.linearRampToValueAtTime(ganho, ini + RAMPA);
      volume.gain.setValueAtTime(ganho, ini + ligado - RAMPA);
      volume.gain.linearRampToValueAtTime(0, ini + ligado);
      proximo = ini + periodo;
    }
  };
  agendar();
  const timer = window.setInterval(agendar, 1000);
  return () => {
    window.clearInterval(timer);
    try {
      // Para no meio do toque sem estalo.
      const t = ctx.currentTime;
      volume.gain.cancelScheduledValues(t);
      volume.gain.setValueAtTime(volume.gain.value, t);
      volume.gain.linearRampToValueAtTime(0, t + RAMPA);
      osc.onended = () => {
        osc.disconnect();
        volume.disconnect();
      };
      osc.stop(t + RAMPA + 0.01);
    } catch {
      // Contexto já fechado (a ligação soltou o áudio): nada mais toca.
    }
  };
}
