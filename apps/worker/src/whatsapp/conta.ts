import { schema, type Db } from "@omni/db";
import { and, eq, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";

/**
 * Controle da conversa vindo do celular (30/11/2026), job whatsapp-conta (30 min, pela ponte):
 * as conversas silenciadas e os contatos bloqueados de cada número conectado. Com eles, o Omni cala
 * a notificação da conversa silenciada e mostra o bloqueio, como o WhatsApp Web. Leitura que não
 * veio completa só acrescenta (não tira o silêncio de ninguém por uma falha).
 */
export type PonteDaConta = {
  silenciadas(telefone: string): Promise<{ silenciadas: Array<{ jid: string; ate: number }>; completa: boolean }>;
  bloqueados(telefone: string): Promise<string[]>;
};

export type ResultadoConta = { numeros: number; silenciadas: number; bloqueados: number; erros: number };

const SEMPRE = -1;

export async function lerContas(db: Db, ponte: PonteDaConta): Promise<ResultadoConta> {
  const r: ResultadoConta = { numeros: 0, silenciadas: 0, bloqueados: 0, erros: 0 };
  const c = schema.whatsappChats;
  const numeros = await db
    .select({ id: schema.whatsappNumbers.id, telefone: schema.whatsappNumbers.phone })
    .from(schema.whatsappNumbers)
    .where(and(eq(schema.whatsappNumbers.status, "conectado"), isNotNull(schema.whatsappNumbers.phone)));
  for (const n of numeros) {
    r.numeros += 1;
    try {
      const { silenciadas, completa } = await ponte.silenciadas(n.telefone!);
      const jids = silenciadas.map((s) => s.jid);
      for (const s of silenciadas) {
        const ate = s.ate === SEMPRE ? sql`'infinity'::timestamptz` : sql`${new Date(s.ate).toISOString()}::timestamptz`;
        const mudou = await db
          .update(c)
          .set({ mutedUntil: ate })
          .where(and(eq(c.numberId, n.id), or(eq(c.jid, s.jid), eq(c.lid, s.jid))))
          .returning({ id: c.id });
        r.silenciadas += mudou.length;
      }
      // Completa: quem não está mais silenciado no celular volta a avisar.
      if (completa) {
        await db
          .update(c)
          .set({ mutedUntil: null })
          .where(and(eq(c.numberId, n.id), isNotNull(c.mutedUntil), jids.length ? and(notInArray(c.jid, jids), or(sql`${c.lid} IS NULL`, notInArray(c.lid, jids))) : sql`true`));
      }
      const bloqueados = await ponte.bloqueados(n.telefone!);
      if (bloqueados.length) {
        const b = await db
          .update(c)
          .set({ blockedAt: sql`coalesce(${c.blockedAt}, now())` })
          .where(and(eq(c.numberId, n.id), eq(c.isGroup, false), or(inArray(c.jid, bloqueados), inArray(c.lid, bloqueados))))
          .returning({ id: c.id });
        r.bloqueados += b.length;
      }
      // A lista de bloqueados vem inteira: quem saiu dela foi desbloqueado (no celular).
      await db
        .update(c)
        .set({ blockedAt: null })
        .where(
          and(
            eq(c.numberId, n.id),
            isNotNull(c.blockedAt),
            bloqueados.length ? and(notInArray(c.jid, bloqueados), or(sql`${c.lid} IS NULL`, notInArray(c.lid, bloqueados))) : sql`true`,
          ),
        );
    } catch (error) {
      // Linha fora do ar ou ponte desligada: fica o que já se sabia.
      r.erros += 1;
      console.error("[whatsapp-conta] número não lido:", (error as { code?: string }).code ?? (error as Error).name);
    }
  }
  return r;
}

/** Apaga as mensagens temporárias vencidas e os status de mais de 24 h (job whatsapp-temporarias, 10 min). */
export async function apagarTemporariasVencidas(db: Db): Promise<{ apagadas: number; status: number }> {
  let apagadas = 0;
  // Em lotes de até 5.000 (a função limita), até acabar.
  for (let i = 0; i < 20; i += 1) {
    const [l] = (await db.execute<{ n: number }>(sql`SELECT app.whatsapp_apagar_vencidas() AS n`)).rows;
    const n = Number(l?.n ?? 0);
    apagadas += n;
    if (n < 5000) break;
  }
  const [st] = (await db.execute<{ n: number }>(sql`SELECT app.whatsapp_apagar_status_vencidos() AS n`)).rows;
  return { apagadas, status: Number(st?.n ?? 0) };
}
