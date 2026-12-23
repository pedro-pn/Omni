import pg from "pg";

/**
 * Conexão que escuta os avisos do Postgres (LISTEN) para o tempo real (server/eventos.ts), sempre de pé
 * (23/12/2026). Antes, quando ela caía (banco reiniciado, rede), só reabria quando alguém entrasse no
 * Omni: os navegadores seguiam ligados sem receber nada, e a mensagem nova não aparecia na conversa
 * aberta. Agora reabre sozinha e avisa que voltou (`aoVoltar`), para as telas buscarem o que chegou no
 * meio. A conexão que morre em silêncio (sem erro) é achada pela conferência periódica.
 */
export type Escuta = {
  /** Espera a escuta estar de pé (abre na primeira vez). Rejeita se o banco não responder. */
  garantir: () => Promise<void>;
  encerrar: () => Promise<void>;
};

const PRAZO_MS = 10_000;

export function criarEscuta(opcoes: {
  url: string;
  nome: string;
  canais: readonly string[];
  aoAviso: (canal: string, conteudo: string) => void;
  aoVoltar: () => void;
  /** Espera antes de reabrir: a primeira e o máximo (dobra a cada falha). */
  esperaMs?: { primeira: number; maxima: number };
  conferirACadaMs?: number;
}): Escuta {
  const espera = opcoes.esperaMs ?? { primeira: 500, maxima: 10_000 };
  let atual: Promise<void> | null = null;
  let cliente: pg.Client | null = null;
  let conferencia: ReturnType<typeof setInterval> | undefined;
  let reabertura: ReturnType<typeof setTimeout> | undefined;
  let falhas = 0;
  let caiu = false;
  let encerrada = false;

  const reabrirDepois = () => {
    if (encerrada || reabertura) return;
    reabertura = setTimeout(
      () => {
        reabertura = undefined;
        garantir().catch(() => undefined); // a falha já marcou a próxima tentativa
      },
      Math.min(espera.primeira * 2 ** falhas++, espera.maxima),
    );
    reabertura.unref();
  };

  // `error` e `end` chegam os dois na mesma queda: só o primeiro, e só da conexão em uso.
  const perdeu = (c: pg.Client, motivo: string) => {
    if (cliente !== c) return;
    cliente = null;
    atual = null;
    caiu = true;
    clearInterval(conferencia);
    void c.end().catch(() => undefined);
    if (encerrada) return;
    console.error("[sse] conexão de avisos caiu; reabrindo:", motivo);
    reabrirDepois();
  };

  const abrir = async () => {
    const c = new pg.Client({ connectionString: opcoes.url, application_name: opcoes.nome, keepAlive: true, connectionTimeoutMillis: PRAZO_MS, query_timeout: PRAZO_MS });
    c.on("notification", (msg) => {
      if (msg.payload) opcoes.aoAviso(msg.channel, msg.payload);
    });
    c.on("error", (e) => perdeu(c, e.message));
    c.on("end", () => perdeu(c, "conexão encerrada"));
    try {
      await c.connect();
      cliente = c;
      for (const canal of opcoes.canais) await c.query(`LISTEN ${canal}`);
      if (cliente !== c) throw new Error("conexão de avisos caiu ao abrir");
    } catch (e) {
      if (cliente === c) cliente = null;
      void c.end().catch(() => undefined);
      throw e;
    }
    conferencia = setInterval(() => void c.query("SELECT 1").catch((e: Error) => perdeu(c, e.message)), opcoes.conferirACadaMs ?? 30_000);
    // Nem a conexão nem os temporizadores seguram o processo quando o web é encerrado (deploy).
    conferencia.unref();
    (c as pg.Client & { unref: () => void }).unref(); // existe no pg, falta em @types/pg
    falhas = 0;
    clearTimeout(reabertura);
    reabertura = undefined;
    if (caiu) {
      caiu = false;
      opcoes.aoVoltar();
    }
  };

  const garantir = () => {
    if (encerrada) return Promise.reject(new Error("escuta encerrada"));
    atual ??= abrir().catch((e: unknown) => {
      atual = null;
      caiu = true;
      reabrirDepois();
      throw e;
    });
    return atual;
  };

  return {
    garantir,
    async encerrar() {
      encerrada = true;
      clearTimeout(reabertura);
      clearInterval(conferencia);
      const c = cliente;
      cliente = null;
      await c?.end().catch(() => undefined);
    },
  };
}
