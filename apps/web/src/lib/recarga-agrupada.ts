import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Recargas pedidas pelos eventos ao vivo (SSE), agrupadas. Os eventos do WhatsApp chegam em
 * rajadas (mensagem, entregue, lida, reação, nos grupos de todo mundo) e cada um recarregava a
 * lista inteira de conversas. Pior: o `invalidateQueries` padrão CANCELA a recarga em andamento
 * e começa outra — o navegador desiste, mas a consulta continua no banco; com a lista lenta, as
 * consultas se empilhavam no Postgres (03/12/2026).
 *
 * Aqui, por chave: espera `espera` ms sem pedido novo (no máximo `maximo` ms desde o primeiro),
 * nunca começa enquanto uma recarga da mesma chave está em andamento (espera ela terminar e
 * recarrega uma vez, para não perder o que chegou no meio) e não cancela nada.
 */
export type Recargas = { pedir: (chave: QueryKey) => void; encerrar: () => void };

type Cliente = Pick<QueryClient, "isFetching" | "invalidateQueries">;

export function recargasAgrupadas(qc: Cliente, opcoes: { espera: number; maximo: number }): Recargas {
  const pendentes = new Map<string, { chave: QueryKey; desde: number; timer: ReturnType<typeof setTimeout> }>();
  const disparar = (id: string) => {
    const p = pendentes.get(id);
    if (!p) return;
    if (qc.isFetching({ queryKey: p.chave }) > 0) {
      p.timer = setTimeout(() => disparar(id), opcoes.espera);
      return;
    }
    pendentes.delete(id);
    void qc.invalidateQueries({ queryKey: p.chave }, { cancelRefetch: false });
  };
  return {
    pedir(chave) {
      const id = JSON.stringify(chave);
      const agora = Date.now();
      const antes = pendentes.get(id);
      if (antes) clearTimeout(antes.timer);
      const desde = antes?.desde ?? agora;
      const daqui = Math.max(0, Math.min(opcoes.espera, desde + opcoes.maximo - agora));
      pendentes.set(id, { chave, desde, timer: setTimeout(() => disparar(id), daqui) });
    },
    encerrar() {
      for (const p of pendentes.values()) clearTimeout(p.timer);
      pendentes.clear();
    },
  };
}
