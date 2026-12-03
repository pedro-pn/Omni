/**
 * Ritmo dos pedidos que a tela faz sozinha (03/12/2026). O servidor conta por janela fixa de 1 min
 * (packages/core/src/limites.ts) e o primeiro bloqueio vira erro do sistema: a tela fica abaixo do
 * limite em vez de bater nele. Balde de fichas: até `rajada` de uma vez e, depois, `porMinuto`; com
 * `rajada + porMinuto` abaixo do limite do servidor, nenhuma janela fixa passa dele (numa aba).
 */
export class Ritmo {
  private fichas: number;
  private ultimo: number;

  constructor(
    private readonly rajada: number,
    private readonly porMinuto: number,
    private readonly agora: () => number = () => Date.now(),
  ) {
    this.fichas = rajada;
    this.ultimo = agora();
  }

  private encher() {
    const t = this.agora();
    this.fichas = Math.min(this.rajada, this.fichas + ((t - this.ultimo) * this.porMinuto) / 60_000);
    this.ultimo = t;
  }

  /** Usa uma ficha, se houver. */
  tentar(): boolean {
    this.encher();
    if (this.fichas < 1) return false;
    this.fichas -= 1;
    return true;
  }

  /** Milissegundos até haver uma ficha (0 se já há). */
  espera(): number {
    this.encher();
    return this.fichas >= 1 ? 0 : Math.ceil(((1 - this.fichas) * 60_000) / this.porMinuto);
  }
}

const abortado = () => Object.assign(new Error("Pedido cancelado."), { name: "AbortError" });

/**
 * Fila com ritmo e poucos pedidos ao mesmo tempo: `executar` espera a vez. O último pedido sai
 * primeiro (rolando a conversa, o que está na tela agora antes do que já passou). Com `signal` (o do
 * React Query), o pedido que ainda não saiu é retirado quando a tela desiste dele (conversa fechada).
 */
export function filaComRitmo(ritmo: Ritmo, simultaneos: number) {
  let ativos = 0;
  const espera: Array<{ sair: () => void; signal?: AbortSignal }> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const andar = () => {
    while (ativos < simultaneos && espera.length) {
      if (espera.at(-1)!.signal?.aborted) {
        espera.pop();
        continue;
      }
      if (!ritmo.tentar()) {
        timer ??= setTimeout(() => {
          timer = null;
          andar();
        }, ritmo.espera());
        return;
      }
      ativos++;
      espera.pop()!.sair();
    }
  };
  return function executar<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) return reject(abortado());
      const item = {
        signal,
        sair: () => {
          signal?.removeEventListener("abort", desistir);
          fn()
            .then(resolve, reject)
            .finally(() => {
              ativos--;
              andar();
            });
        },
      };
      function desistir() {
        const i = espera.indexOf(item);
        if (i >= 0) espera.splice(i, 1);
        reject(abortado());
      }
      signal?.addEventListener("abort", desistir, { once: true });
      espera.push(item);
      andar();
    });
  };
}
