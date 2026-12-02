import { schema, type Db } from "@omni/db";
import { WhatsAppError, type LigacaoDoCelular } from "@omni/integrations/whatsapp";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

/**
 * Ligações do celular (0108, 02/12/2026): o histórico de ligações do WhatsApp de antes do Omni (só
 * números pareados depois do patch-historico-ligacoes da imagem) e as ligações feitas ou recebidas
 * no celular depois da conexão (app state). A ponte de ações junta as duas; aqui o telefone de quem
 * veio só pelo @lid é achado (conversas e agenda do número, depois o mapeamento da sessão pela
 * ponte) e tudo é gravado pela função do banco (a mesma ligação, pelo id, não duplica).
 * Roda ao conectar o número (whatsapp-ao-conectar) e a cada 30 min (whatsapp-ligacoes).
 */
export type PonteDasLigacoes = {
  ligacoes(telefone: string): Promise<{ ligacoes: LigacaoDoCelular[]; doHistorico: number }>;
  lids?(telefone: string, lids: string[]): Promise<{ mapa: Record<string, string | null> }>;
};
export type ResultadoLigacoes = { numeros: number; lidas: number; gravadas: number; semTelefone: number; erros: number };

const TELEFONE = /^[1-9][0-9]{7,14}$/;
const telefoneDoJid = (jid: string) => (jid.endsWith("@s.whatsapp.net") ? jid.split("@")[0]! : null);

export async function lerLigacoesDoCelular(db: Db, ponte: PonteDasLigacoes, opcoes: { numberId?: string } = {}): Promise<ResultadoLigacoes> {
  const r: ResultadoLigacoes = { numeros: 0, lidas: 0, gravadas: 0, semTelefone: 0, erros: 0 };
  const numeros = await db
    .select({ id: schema.whatsappNumbers.id, telefone: schema.whatsappNumbers.phone })
    .from(schema.whatsappNumbers)
    .where(
      and(
        eq(schema.whatsappNumbers.status, "conectado"),
        isNotNull(schema.whatsappNumbers.phone),
        opcoes.numberId ? eq(schema.whatsappNumbers.id, opcoes.numberId) : undefined,
      ),
    );
  for (const n of numeros) {
    r.numeros += 1;
    let ligacoes: LigacaoDoCelular[];
    try {
      ({ ligacoes } = await ponte.ligacoes(n.telefone!));
    } catch (error) {
      // Linha fora do ar ou ponte desligada: tenta na próxima rodada.
      if (!(error instanceof WhatsAppError)) throw error;
      r.erros += 1;
      continue;
    }
    if (!ligacoes.length) continue;
    r.lidas += ligacoes.length;
    const telefones = await telefonesDosLids(db, ponte, n.id, n.telefone!, [...new Set(ligacoes.map((l) => l.jid).filter((j) => j.endsWith("@lid")))]);
    const lista = ligacoes.map((l) => {
      const tel = telefoneDoJid(l.jid) ?? telefones.get(l.jid) ?? null;
      if (!tel || !TELEFONE.test(tel)) r.semTelefone += 1;
      return {
        call_id: l.callId,
        peer_jid: l.jid,
        peer_phone: tel && TELEFONE.test(tel) ? tel : null,
        incoming: l.recebida,
        video: l.video,
        result: l.resultado,
        started_at: new Date(l.inicio * 1000).toISOString(),
        duration_s: l.duracao,
      };
    });
    for (let i = 0; i < lista.length; i += 2000) {
      const [x] = (
        await db.execute<{ n: number }>(sql`SELECT app.whatsapp_registrar_ligacoes_do_celular(${n.id}::uuid, ${JSON.stringify(lista.slice(i, i + 2000))}::jsonb) AS n`)
      ).rows;
      r.gravadas += Number(x?.n ?? 0);
    }
  }
  return r;
}

/** O telefone por trás de cada @lid: conversas e agenda do número; o que faltar, pela ponte (lotes de 100). */
async function telefonesDosLids(db: Db, ponte: PonteDasLigacoes, numberId: string, linha: string, lids: string[]): Promise<Map<string, string>> {
  const r = new Map<string, string>();
  if (!lids.length) return r;
  const conversas = await db
    .select({ lid: schema.whatsappChats.lid, telefone: schema.whatsappChats.phone })
    .from(schema.whatsappChats)
    .where(and(eq(schema.whatsappChats.numberId, numberId), inArray(schema.whatsappChats.lid, lids), isNotNull(schema.whatsappChats.phone)));
  for (const c of conversas) if (c.lid && c.telefone) r.set(c.lid, c.telefone);
  const agenda = await db
    .select({ lid: schema.whatsappContacts.lid, telefone: schema.whatsappContacts.phone })
    .from(schema.whatsappContacts)
    .where(and(eq(schema.whatsappContacts.numberId, numberId), inArray(schema.whatsappContacts.lid, lids), isNotNull(schema.whatsappContacts.phone)));
  for (const c of agenda) if (c.lid && c.telefone && !r.has(c.lid)) r.set(c.lid, c.telefone);
  const faltam = lids.filter((l) => !r.has(l));
  if (ponte.lids) {
    for (let i = 0; i < faltam.length && i < 3000; i += 100) {
      try {
        const { mapa } = await ponte.lids(linha, faltam.slice(i, i + 100));
        for (const [lid, tel] of Object.entries(mapa)) if (tel) r.set(lid, tel);
      } catch (error) {
        if (!(error instanceof WhatsAppError)) throw error;
        break;
      }
    }
  }
  return r;
}
