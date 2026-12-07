import type { Db } from "@omni/db";
import { sql } from "drizzle-orm";

/**
 * Atraso das mensagens recebidas (job `whatsapp-atraso`, 15 min; 07/12/2026).
 *
 * Na produção, um número ficou dias recebendo tudo com ~22 h de atraso: a fila de pendentes do Baileys
 * parava e o WhatsApp só entregava o resto quando a conexão caía (deploy/evolution/patch-fila-offline.mjs).
 * Nada avisava — o número aparecia "conectado" e as mensagens chegavam, só que de ontem. Aqui, por número
 * conectado: mensagens recebidas que entraram no Omni nas últimas 3 h mais de 1 h depois de enviadas. Vira
 * erro do sistema (aviso a quem administra, pelo `alertas-erros`) quando são 5 ou mais e continuam chegando
 * assim por 1 h ou mais — o lote de uma reconexão chega todo de uma vez e não conta.
 */
export const ATRASO_LIMITE_MIN = 60;
export const ATRASO_MINIMO_MENSAGENS = 5;
export const ATRASO_PERSISTENCIA_MIN = 60;

export type NumeroAtrasado = { instancia: string; mensagens: number; atrasoHoras: number };

export async function conferirAtraso(db: Db, agora = new Date()): Promise<{ atrasados: NumeroAtrasado[] }> {
  const { rows } = await db.execute<{ instancia: string; mensagens: number; atraso_s: number }>(sql`
    SELECT n.instance_name AS instancia,
           count(*)::int AS mensagens,
           (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM m.created_at - m.sent_at)))::float8 AS atraso_s
      FROM whatsapp_messages m
      JOIN whatsapp_chats c ON c.id = m.chat_id
      JOIN whatsapp_numbers n ON n.id = c.number_id
     WHERE n.status = 'conectado'
       AND NOT m.from_me
       AND m.created_at > ${agora.toISOString()}::timestamptz - interval '3 hours'
       AND m.created_at - m.sent_at > make_interval(mins => ${ATRASO_LIMITE_MIN})
     GROUP BY n.instance_name
    HAVING count(*) >= ${ATRASO_MINIMO_MENSAGENS}
       AND max(m.created_at) - min(m.created_at) >= make_interval(mins => ${ATRASO_PERSISTENCIA_MIN})
  `);
  const atrasados = rows.map((r) => ({ instancia: r.instancia, mensagens: Number(r.mensagens), atrasoHoras: Math.round(Number(r.atraso_s) / 360) / 10 }));
  for (const a of atrasados) {
    // Só o nome da instância (omni-…): o número e o nome da pessoa ficam fora do erro do sistema.
    const mensagem =
      `O WhatsApp ${a.instancia} está recebendo as mensagens com atraso: ${a.mensagens} nas últimas 3 h chegaram ao Omni ` +
      `cerca de ${a.atrasoHoras.toLocaleString("pt-BR")} h depois de enviadas. Peça a quem responde pelo número para ` +
      `conectar de novo (Meu WhatsApp → Desconectar e ler o QR code); se acabou de conectar, ignore.`;
    await db.execute(
      sql`SELECT app.registrar_erro(${`operacao|whatsapp-atraso|${a.instancia}`}, 'operacao', 'whatsapp atraso', ${mensagem}, NULL, 'whatsapp', ${(process.env.OMNI_VERSAO || "").slice(0, 12) || null})`,
    );
  }
  return { atrasados };
}
