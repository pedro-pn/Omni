import { schema, type Db } from "@omni/db";
import { WhatsAppError, type WhatsApp } from "@omni/integrations/whatsapp";
import { and, eq, isNull, sql } from "drizzle-orm";

/**
 * Nome dos grupos, nome dos contatos e foto das conversas pelas listas de
 * conversas e de contatos da Evolution (duas chamadas por número). Só atualiza conversas que já existem no Omni.
 * O grupo só pega o nome da lista se ainda não tiver um: a Evolution guarda o de quando a conversa foi
 * criada e não o troca (0129; o nome atual vem do evento, dos dados do grupo e de conferirNomesDosGrupos).
 * Como no WhatsApp Web: o contato, o nome da agenda do
 * celular (lista de contatos) sempre — menos quando o dono deu um nome no Omni —, e o da
 * lista de conversas só se ainda não tiver nome. Número no lugar de nome, nunca (0069).
 * Com o patch-lid, cada contato traz também o @lid (ou o número): a conversa que chegou
 * só pelo @lid ganha o número e o nome da agenda.
 * A foto não é baixada: guarda-se o endereço no WhatsApp, lido pelo servidor
 * do Omni quando alguém que vê o número abre a lista (/api/whatsapp/foto).
 *
 * Nome mudou: aviso `omni_whatsapp` com o `numberId` (sem `chatId`), que o web repassa só ao dono.
 * Número que acabou de conectar (`numberId` + `todosOsGrupos`, job whatsapp-ao-conectar, 0106): só
 * ele, e os grupos ainda sem nome pegam o nome numa leitura só de todos os grupos — sem isso, um
 * número com 100 grupos levava horas mostrando "Grupo" (20 por rodada de 30 min).
 */
export type ResultadoPerfis = { numeros: number; atualizadas: number; erros: number; gruposDeUmaVez?: number };

export async function atualizarPerfis(
  db: Db,
  fonte: Pick<WhatsApp, "conversas" | "contatos"> & Partial<Pick<WhatsApp, "dadosDoGrupo" | "nomesDosGrupos">>,
  opcoes: { numberId?: string; todosOsGrupos?: boolean } = {},
): Promise<ResultadoPerfis> {
  const r: ResultadoPerfis = { numeros: 0, atualizadas: 0, erros: 0 };
  const numeros = await db
    .select()
    .from(schema.whatsappNumbers)
    .where(and(eq(schema.whatsappNumbers.status, "conectado"), opcoes.numberId ? eq(schema.whatsappNumbers.id, opcoes.numberId) : undefined));
  for (const n of numeros) {
    r.numeros += 1;
    const antes = r.atualizadas;
    let lista;
    try {
      const [conversas, contatos] = await Promise.all([fonte.conversas(n.instanceName), fonte.contatos(n.instanceName)]);
      // Contatos (agenda) por último: prevalecem sobre o nome da lista de conversas.
      lista = [
        ...conversas.map((c) => ({ jid: c.jid, nome: c.nome, foto: c.foto, agenda: false, telefone: null as string | null })),
        ...contatos.flatMap((c) => {
          const numero = c.jid.endsWith("@s.whatsapp.net") ? c.jid : c.outro?.endsWith("@s.whatsapp.net") ? c.outro : null;
          const lid = c.jid.endsWith("@lid") ? c.jid : c.outro?.endsWith("@lid") ? c.outro : null;
          const telefone = numero ? numero.split("@")[0]! : null;
          return [
            ...(lid ? [{ jid: lid, nome: c.nome, foto: c.foto, agenda: true, telefone }] : []),
            ...(numero ? [{ jid: numero, nome: c.nome, foto: c.foto, agenda: true, telefone: null }] : []),
          ];
        }),
      ];
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      r.erros += 1;
      continue;
    }
    for (const c of lista) {
      if (!c.nome && !c.foto && !c.telefone) continue;
      const [x] = (
        await db.execute<{ mudou: boolean | null }>(
          sql`SELECT app.whatsapp_perfil_conversa(${n.id}::uuid, ${c.jid}, ${c.nome}, ${c.foto}, ${c.agenda}, ${c.telefone}) AS mudou`,
        )
      ).rows;
      if (x?.mudou) r.atualizadas += 1;
    }
    // Número recém-conectado: todos os grupos sem nome de uma vez.
    if (opcoes.todosOsGrupos && fonte.nomesDosGrupos) {
      const semNome = new Set(
        (
          await db
            .select({ jid: schema.whatsappChats.jid })
            .from(schema.whatsappChats)
            .where(and(eq(schema.whatsappChats.numberId, n.id), eq(schema.whatsappChats.isGroup, true), isNull(schema.whatsappChats.name)))
        ).map((g) => g.jid),
      );
      if (semNome.size) {
        const grupos = await fonte.nomesDosGrupos(n.instanceName).catch((error: unknown) => {
          if (error instanceof WhatsAppError) return null;
          throw error;
        });
        for (const g of grupos ?? []) {
          if (!g.nome || !semNome.has(g.jid)) continue;
          const [x] = (await db.execute<{ mudou: boolean | null }>(sql`SELECT app.whatsapp_perfil_conversa(${n.id}::uuid, ${g.jid}, ${g.nome}, NULL, false, NULL) AS mudou`)).rows;
          if (x?.mudou) r.gruposDeUmaVez = (r.gruposDeUmaVez ?? 0) + 1;
        }
        r.atualizadas += r.gruposDeUmaVez ?? 0;
      }
    }
    // Grupo ainda sem nome (a lista de conversas da Evolution pode não trazer o de um grupo
    // recém-criado): o nome pelos dados do próprio grupo, até 20 por rodada.
    if (fonte.dadosDoGrupo) {
      const semNome = await db
        .select({ jid: schema.whatsappChats.jid })
        .from(schema.whatsappChats)
        .where(and(eq(schema.whatsappChats.numberId, n.id), eq(schema.whatsappChats.isGroup, true), isNull(schema.whatsappChats.name)))
        .limit(20);
      for (const g of semNome) {
        const dados = await fonte.dadosDoGrupo(n.instanceName, g.jid).catch(() => null);
        if (!dados?.nome) continue;
        const [x] = (await db.execute<{ mudou: boolean | null }>(sql`SELECT app.whatsapp_perfil_conversa(${n.id}::uuid, ${g.jid}, ${dados.nome}, NULL, false, NULL) AS mudou`)).rows;
        if (x?.mudou) r.atualizadas += 1;
      }
    }
    // Nomes novos (08/12/2026): a tela do dono recarrega as listas na hora (evento whatsapp-nomes),
    // sem esperar a recarga de 1 min — quem acabou de conectar vê os nomes chegando.
    if (r.atualizadas > antes) await db.execute(sql`SELECT pg_notify('omni_whatsapp', ${JSON.stringify({ numberId: n.id, nomes: true })})`);
  }
  return r;
}

/**
 * Nome atual de todos os grupos, dito pelo WhatsApp (job whatsapp-nomes-dos-grupos, 1×/dia, 23/12/2026):
 * acerta o grupo renomeado enquanto o evento não chegava. Uma leitura por número; a Evolution lê junto a
 * foto de cada grupo, um por vez, por isso só de madrugada. O nome que mudou no Omni durante a leitura
 * (evento, ou trocado pela tela) é mais novo que ela e fica.
 */
export async function conferirNomesDosGrupos(db: Db, fonte: Pick<WhatsApp, "nomesDosGrupos">): Promise<{ numeros: number; renomeados: number; erros: number }> {
  const r = { numeros: 0, renomeados: 0, erros: 0 };
  const numeros = await db.select().from(schema.whatsappNumbers).where(eq(schema.whatsappNumbers.status, "conectado"));
  const nomes = async (numberId: string) =>
    new Map(
      (
        await db
          .select({ jid: schema.whatsappChats.jid, nome: schema.whatsappChats.name })
          .from(schema.whatsappChats)
          .where(and(eq(schema.whatsappChats.numberId, numberId), eq(schema.whatsappChats.isGroup, true)))
      ).map((g) => [g.jid, g.nome]),
    );
  for (const n of numeros) {
    const antes = await nomes(n.id);
    if (!antes.size) continue;
    r.numeros += 1;
    let grupos;
    try {
      grupos = await fonte.nomesDosGrupos(n.instanceName);
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      r.erros += 1;
      continue;
    }
    const agora = await nomes(n.id);
    for (const g of grupos) {
      if (!g.nome || !agora.has(g.jid) || agora.get(g.jid) === g.nome || agora.get(g.jid) !== antes.get(g.jid)) continue;
      const [x] = (await db.execute<{ mudou: boolean }>(sql`SELECT app.whatsapp_grupo_renomeado(${n.instanceName}, ${g.jid}, ${g.nome}) AS mudou`)).rows;
      if (x?.mudou) r.renomeados += 1;
    }
  }
  return r;
}
