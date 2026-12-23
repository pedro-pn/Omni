import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { criarEscuta, type Escuta } from "./escuta-do-banco.ts";

const url = process.env.TEST_DATABASE_URL_APP ?? "postgres://omni_app:omni_app_dev@localhost:5433/omni_test";
async function disponivel() {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  try {
    await c.connect();
    await c.end();
    return true;
  } catch {
    if (process.env.CI) throw new Error("Banco de teste indisponível no CI");
    return false;
  }
}

describe.skipIf(!(await disponivel()))("escuta dos avisos do banco", () => {
  let escuta: Escuta | undefined;
  const outra = new pg.Pool({ connectionString: url, max: 1 });
  afterEach(async () => {
    await escuta?.encerrar();
    await outra.end();
    vi.restoreAllMocks();
  });

  it("a conexão que cai reabre sozinha, avisa uma vez que voltou e segue recebendo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const nome = `omni-teste-${process.pid}`;
    const canal = `teste_escuta_${process.pid}`;
    const recebidos: string[] = [];
    const aoVoltar = vi.fn();
    escuta = criarEscuta({ url, nome, canais: [canal], aoAviso: (_c, texto) => recebidos.push(texto), aoVoltar, esperaMs: { primeira: 50, maxima: 200 } });
    await Promise.all([escuta.garantir(), escuta.garantir()]);
    const conexoes = async () => (await outra.query("SELECT pid FROM pg_stat_activity WHERE application_name = $1", [nome])).rowCount;
    expect(await conexoes()).toBe(1);
    await outra.query("SELECT pg_notify($1, 'antes')", [canal]);
    await vi.waitFor(() => expect(recebidos).toEqual(["antes"]));
    expect(aoVoltar).not.toHaveBeenCalled();

    await outra.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [nome]);
    await vi.waitFor(() => expect(aoVoltar).toHaveBeenCalledTimes(1), 5000);
    await outra.query("SELECT pg_notify($1, 'depois')", [canal]);
    await vi.waitFor(() => expect(recebidos).toEqual(["antes", "depois"]));
    expect(await conexoes()).toBe(1);
  });
});
