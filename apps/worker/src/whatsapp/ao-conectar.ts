import pg from "pg";

/**
 * Número que acabou de conectar (0106, 02/12/2026): o banco avisa (pg_notify omni_whatsapp_conectado,
 * com o id do número) e o worker lê na hora os nomes, as fotos e a agenda só dele — sem esperar as
 * rodadas de 30 min (nomes) e 6 h (agenda), em que as conversas apareciam como "Contato" e "Grupo".
 *
 * Três rodadas, porque o WhatsApp entrega aos poucos o que o celular sabe: logo depois de conectar,
 * a lista de conversas; minutos depois, a agenda (sincronização do app) — e as conversas que o
 * histórico baixado no aparelho cria no Omni também vão chegando. Cada rodada é única por número
 * na janela de 30 min: uma conexão que cai e volta não dispara de novo.
 */
export const FILA_AO_CONECTAR = "whatsapp-ao-conectar";
export const RODADAS_AO_CONECTAR = [20, 3 * 60, 10 * 60] as const;
const JANELA_SEGUNDOS = 30 * 60;

type Fila = {
  send(nome: string, dados: object, opcoes: { startAfter: number; singletonKey: string; singletonSeconds: number }): Promise<string | null>;
};

/** Agenda as rodadas do número; devolve quantas entraram (0 quando já estavam na fila nesta janela). */
export async function agendarAoConectar(fila: Fila, numberId: string): Promise<number> {
  let agendadas = 0;
  for (const segundos of RODADAS_AO_CONECTAR) {
    const id = await fila
      .send(FILA_AO_CONECTAR, { numberId }, { startAfter: segundos, singletonKey: `${numberId}:${segundos}`, singletonSeconds: JANELA_SEGUNDOS })
      .catch(() => null);
    if (id) agendadas += 1;
  }
  return agendadas;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Escuta os avisos de conexão numa conexão própria do banco; reconecta sozinha. */
export function ouvirConexoesDoWhatsApp(url: string, aoConectar: (numberId: string) => void): () => Promise<void> {
  let client: pg.Client | null = null;
  let parado = false;
  const conectar = async () => {
    if (parado) return;
    client = new pg.Client({ connectionString: url });
    client.on("notification", (msg) => {
      if (msg.channel === "omni_whatsapp_conectado" && msg.payload && UUID.test(msg.payload)) aoConectar(msg.payload);
    });
    client.on("error", () => {
      client = null;
      if (!parado) setTimeout(() => void conectar(), 5_000);
    });
    try {
      await client.connect();
      await client.query("LISTEN omni_whatsapp_conectado");
    } catch {
      client = null;
      if (!parado) setTimeout(() => void conectar(), 5_000);
    }
  };
  void conectar();
  return async () => {
    parado = true;
    await client?.end().catch(() => undefined);
  };
}
