import { schema, withPerson } from "@omni/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { modulosLiberados } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { ErroParaTela } from "./erros.ts";
import { novidadeExiste, novidadesNoAr, type Novidade } from "./novidades.ts";

/**
 * Avisos de novidade (0115): as novidades no ar para a pessoa (o botão Novidades do trilho) e quais ela
 * ainda não viu (o diálogo que aparece ao abrir o Omni); marcar como vistas. Regras em lib/novidades.ts.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  return id;
}

export const minhasNovidades = createServerFn({ method: "GET" }).handler(async (): Promise<{ noAr: Novidade[]; vistas: string[] }> => {
  const personId = await pessoa();
  const [vistas, modulos] = await Promise.all([
    withPerson(getPool(), personId, (db) => db.select({ id: schema.novidadesVistas.novidade }).from(schema.novidadesVistas)),
    modulosLiberados(personId),
  ]);
  const noAr = novidadesNoAr({ modulos, agora: new Date() });
  const ids = new Set(noAr.map((n) => n.id));
  return { noAr, vistas: vistas.map((v) => v.id).filter((id) => ids.has(id)) };
});

/** Apareceram: não aparecem mais sozinhas para esta conta, em nenhum aparelho. */
export const marcarNovidadesVistas = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string().refine(novidadeExiste, "Novidade desconhecida.")).min(1).max(30) }))
  .handler(async ({ data }) => {
    const personId = await pessoa();
    await withPerson(getPool(), personId, (db) =>
      db
        .insert(schema.novidadesVistas)
        .values([...new Set(data.ids)].map((novidade) => ({ personId, novidade })))
        .onConflictDoNothing(),
    );
    return { ok: true };
  });
