import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { modulosLiberados } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";
import { novidadeExiste, novidadeParaMostrar, type Novidade } from "./novidades.ts";

/** Aviso de novidade (0115): o que mostrar a quem abriu o Omni e marcar como visto. Regras em lib/novidades.ts. */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

export const minhaNovidade = createServerFn({ method: "GET" }).handler(async (): Promise<Novidade | null> => {
  const personId = await pessoa();
  const [vistas, modulos] = await Promise.all([
    withPerson(getPool(), personId, (db) => db.select({ id: schema.novidadesVistas.novidade }).from(schema.novidadesVistas)),
    modulosLiberados(personId),
  ]);
  return novidadeParaMostrar({ vistas: vistas.map((v) => v.id), modulos, agora: new Date() });
});

/** Apareceu: não aparece mais para esta conta, em nenhum aparelho. */
export const marcarNovidadeVista = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().refine(novidadeExiste, "Novidade desconhecida.") }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, (db) => db.insert(schema.novidadesVistas).values({ personId, novidade: data.id }).onConflictDoNothing());
    return { ok: true };
  });
