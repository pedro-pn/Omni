import { schema, type Db } from "@omni/db";
import type { ContatoSalvo, DiagnosticoDaAgenda } from "@omni/integrations/whatsapp";
import { and, eq, isNotNull, sql } from "drizzle-orm";

/**
 * Agenda do celular de cada número conectado (job whatsapp-agenda, 6 h): pela ponte de ações da
 * Evolution, só os contatos SALVOS com o nome salvo (não o nome de perfil). Com ela, o Omni mostra
 * o nome só de quem está salvo — os outros aparecem pelo número, como no WhatsApp Web (0088).
 */
export type ResultadoAgenda = {
  numeros: number;
  contatos: number;
  erros: number;
  vazias: number;
  /** Listas parciais (a coleção não baixou e não houve histórico): só acrescentadas, sem apagar nem marcar a leitura. */
  parciais: number;
  /** "Completas" bem menores que a agenda guardada: só acrescentadas (a ponte pode ter perdido contatos). */
  encolhidas: number;
  /** Salvos que vieram só com o @lid (sem o telefone) e quantos ganharam o telefone pela ponte. */
  soComLid: number;
  telefonesAchados: number;
  diagnosticos: Array<{ diagnostico: DiagnosticoDaAgenda | null; mensagens: string[] }>;
};

type PonteDaAgenda = {
  contatos(telefone: string): Promise<{ contatos: ContatoSalvo[]; completa: boolean; diagnostico: DiagnosticoDaAgenda | null; mensagens: string[] }>;
  lids?(telefone: string, lids: string[]): Promise<{ mapa: Record<string, string | null> }>;
};

/**
 * Contato salvo que o WhatsApp manda só pelo @lid (sem o telefone, 02/12/2026): ficava fora da
 * Nova conversa, que precisa do telefone para abrir a conversa — justamente quem nunca conversou
 * com a pessoa. O telefone vem do mapeamento que a sessão já guardou (ação `lids` da ponte, nada
 * é perguntado ao WhatsApp), em lotes de 100.
 */
async function completarTelefones(ponte: PonteDaAgenda, linha: string, contatos: ContatoSalvo[]): Promise<{ semTelefone: number; achados: number }> {
  const lidDe = (c: ContatoSalvo) => (c.lid?.endsWith("@lid") ? c.lid : c.jid.endsWith("@lid") ? c.jid : null);
  const sem = contatos.filter((c) => !c.telefone && lidDe(c));
  let achados = 0;
  if (!ponte.lids) return { semTelefone: sem.length, achados };
  for (let i = 0; i < Math.min(sem.length, 3000); i += 100) {
    const lote = sem.slice(i, i + 100);
    try {
      const { mapa } = await ponte.lids(linha, lote.map((c) => lidDe(c)!));
      for (const c of lote) {
        const t = mapa[lidDe(c)!];
        if (t && /^\d{8,15}$/.test(t)) {
          c.telefone = `${t}@s.whatsapp.net`;
          achados += 1;
        }
      }
    } catch {
      break; // ponte antiga ou fora do ar: seguem sem o telefone, como antes
    }
  }
  return { semTelefone: sem.length, achados };
}

/** `numberId`: só esse número (o que acabou de conectar, job whatsapp-ao-conectar, 0106). */
export async function lerAgendas(db: Db, ponte: PonteDaAgenda, opcoes: { numberId?: string } = {}): Promise<ResultadoAgenda> {
  const r: ResultadoAgenda = { numeros: 0, contatos: 0, erros: 0, vazias: 0, parciais: 0, encolhidas: 0, soComLid: 0, telefonesAchados: 0, diagnosticos: [] };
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
    try {
      const { contatos, completa, diagnostico, mensagens } = await ponte.contatos(n.telefone!);
      r.diagnosticos.push({ diagnostico, mensagens });
      // Agenda vazia: leitura que não veio (ou conta sem contatos na agenda do WhatsApp). Não
      // grava nem marca como lida — senão toda conversa passaria a aparecer só pelo número.
      if (!contatos.length) {
        r.vazias += 1;
        continue;
      }
      const t = await completarTelefones(ponte, n.telefone!, contatos);
      r.soComLid += t.semTelefone;
      r.telefonesAchados += t.achados;
      // Parcial (ex.: só o contato adicionado pelo Omni depois de reiniciar a Evolution): acrescenta
      // sem apagar o resto e sem marcar a leitura.
      if (!completa) {
        r.parciais += 1;
        r.contatos += await acrescentar(db, n.id, contatos);
        continue;
      }
      // "Completa", mas bem menor que a guardada: a ponte perdeu contatos (já aconteceu: o histórico
      // das conversas apagava salvos). Só acrescenta; quem saiu da agenda de fato sai na próxima
      // leitura do zero (Evolution reiniciada) que vier do tamanho certo.
      const [guardados] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.whatsappContacts).where(eq(schema.whatsappContacts.numberId, n.id));
      const antes = Number(guardados?.n ?? 0);
      if (antes >= 20 && contatos.length < antes * 0.8) {
        r.encolhidas += 1;
        r.contatos += await acrescentar(db, n.id, contatos);
        continue;
      }
      const [s] = (await db.execute<{ n: number }>(sql`SELECT app.whatsapp_salvar_agenda(${n.id}::uuid, ${JSON.stringify(contatos)}::jsonb) AS n`)).rows;
      r.contatos += Number(s?.n ?? 0);
    } catch (error) {
      // Linha fora do ar ou ponte desligada: a agenda anterior continua valendo.
      r.erros += 1;
      console.error("[whatsapp-agenda] número não lido:", (error as { code?: string }).code ?? (error as Error).name);
    }
  }
  return r;
}

/** Acrescenta (ou atualiza o nome) sem apagar os outros nem marcar a leitura. */
async function acrescentar(db: Db, numberId: string, contatos: ContatoSalvo[]): Promise<number> {
  for (const c of contatos) {
    const telefone = (c.telefone ?? (c.jid.endsWith("@s.whatsapp.net") ? c.jid : "")).replace(/\D/g, "");
    await db
      .insert(schema.whatsappContacts)
      .values({ numberId, jid: c.jid, lid: c.lid, phone: /^\d{8,15}$/.test(telefone) ? telefone : null, savedName: c.nome })
      .onConflictDoUpdate({ target: [schema.whatsappContacts.numberId, schema.whatsappContacts.jid], set: { savedName: c.nome, updatedAt: new Date() } });
  }
  return contatos.length;
}
