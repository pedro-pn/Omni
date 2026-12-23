/**
 * Tempo real que morreu em silêncio (23/12/2026): o notebook que dormiu ou a rede que trocou deixam a
 * conexão "aberta" sem erro e sem nada chegar. O servidor manda um pulso a cada 25 s (server/eventos.ts);
 * sem pulso nem evento por mais que `SEM_PULSO_MS`, a tela abre outra conexão e relê o que perdeu.
 */
export const SEM_PULSO_MS = 60_000;
const CONFERIR_A_CADA_MS = 10_000;

export function vigiarPulso(aoMorrer: () => void): { sinal: () => void; encerrar: () => void } {
  let ultimo = Date.now();
  const conferir = () => {
    if (Date.now() - ultimo <= SEM_PULSO_MS) return;
    ultimo = Date.now();
    aoMorrer();
  };
  const timer = setInterval(conferir, CONFERIR_A_CADA_MS);
  return { sinal: () => void (ultimo = Date.now()), encerrar: () => clearInterval(timer) };
}
