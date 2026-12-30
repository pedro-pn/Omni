import { createHash } from "node:crypto";

import { avisoDoGatilho, enderecoDoGatilho, esperaDepoisDaFalha, FALHAS_PARA_AVISAR } from "@omni/core";
import type { Db } from "@omni/db";
import { chamarGatilho, decifrarChaveDoGatilho, type RespostaDoGatilho } from "@omni/integrations/gatilhos";
import { sql } from "drizzle-orm";

/**
 * Gatilhos de automação (job `whatsapp-gatilhos`, 1 min; 0128): mensagem nova numa conversa escolhida chama o
 * robô da pessoa. As mensagens seguidas viram um aviso só: sai quando a conversa para por 15 s ou quando a
 * primeira já espera há 1 min (no máximo um aviso por minuto e por gatilho).
 *
 * Não avisam: o que saiu pelo Omni (o robô escreve pela conta da pessoa e se chamaria sem parar), as mensagens
 * da própria pessoa se ela não pediu, as que o Omni não sabe mostrar, a entrada num grupo e as de mais de 2 h (histórico, fila
 * parada). Conversa silenciada avisa: foi a pessoa que a escolheu.
 */
const SOSSEGO_S = 15;
const ESPERA_MAXIMA_S = 60;

type Pendente = { gatilho: string; pessoa: string; nome: string; url: string; chave: Buffer; falhas: number; chat: string; n: number; ate: string; primeira_s: number; ultima_s: number };
type Opcoes = { modo: "ensaio" | "real"; mestra: string; app: string; chamar?: (url: string, chave: string, corpo: object) => Promise<RespostaDoGatilho> };

export async function avisarGatilhos(db: Db, { modo, mestra, app, chamar = chamarGatilho }: Opcoes) {
  const r = { avisados: 0, falhas: 0, ensaio: 0 };
  // `ate` em texto: o Date do JavaScript perderia os microssegundos e a mesma mensagem avisaria de novo.
  const { rows } = await db.execute<Pendente>(sql`
    SELECT g.id AS gatilho, g.person_id AS pessoa, g.nome, g.url, g.chave_cifrada AS chave, g.falhas, gc.chat_id AS chat,
           count(*)::int AS n, max(m.created_at)::text AS ate,
           extract(epoch FROM now() - min(m.created_at))::float8 AS primeira_s,
           extract(epoch FROM now() - max(m.created_at))::float8 AS ultima_s
      FROM whatsapp_gatilhos g
      JOIN people p ON p.id = g.person_id AND p.active
      JOIN whatsapp_gatilho_conversas gc ON gc.gatilho_id = g.id
      JOIN whatsapp_chats c ON c.id = gc.chat_id
      JOIN whatsapp_numbers w ON w.id = c.number_id AND w.owner_person_id = g.person_id AND w.status <> 'removido'
      JOIN whatsapp_messages m ON m.chat_id = gc.chat_id AND m.sent_at > now() - interval '2 hours' AND m.created_at > gc.avisado_ate
     WHERE g.ativo AND (g.tentar_em IS NULL OR g.tentar_em <= now())
       AND app.modulo_liberado_para(g.person_id, 'whatsapp')
       AND m.kind NOT IN ('outro', 'aviso') AND m.deleted_at IS NULL
       AND (NOT m.from_me OR (g.incluir_minhas AND NOT EXISTS (
             -- Saiu pelo Omni, ou há um envio ainda sem o id do WhatsApp (pode ser esta): espera ele se resolver.
             SELECT 1 FROM whatsapp_outbox o WHERE o.chat_id = m.chat_id AND o.mode = 'real'
                AND (o.wa_id = m.wa_id OR (o.wa_id IS NULL AND o.status = 'registrada' AND o.created_at > now() - interval '10 minutes')))))
     GROUP BY g.id, gc.chat_id
  `);
  const porGatilho = new Map<string, Pendente[]>();
  for (const l of rows) porGatilho.set(l.gatilho, [...(porGatilho.get(l.gatilho) ?? []), l]);

  await Promise.all(
    [...porGatilho.values()].map(async (conversas) => {
      const g = conversas[0]!;
      if (!conversas.some((c) => Number(c.primeira_s) >= ESPERA_MAXIMA_S) && conversas.some((c) => Number(c.ultima_s) < SOSSEGO_S)) return;
      if (modo === "real") {
        const resposta = await enviar(g, avisoDoGatilho(idDoAviso(conversas), "whatsapp.mensagem_nova", conversas.map((c) => ({ id: c.chat, mensagens: Number(c.n) })), app, new Date()));
        if (!resposta.ok) {
          r.falhas += 1;
          return falhou(db, g, resposta.erro);
        }
        r.avisados += 1;
      } else r.ensaio += 1;
      await db.transaction(async (tx) => {
        for (const c of conversas)
          await tx.execute(sql`UPDATE whatsapp_gatilho_conversas SET avisado_ate = greatest(avisado_ate, ${c.ate}::timestamptz) WHERE gatilho_id = ${g.gatilho} AND chat_id = ${c.chat}`);
        if (modo === "real") await tx.execute(sql`UPDATE whatsapp_gatilhos SET avisado_em = now(), falhas = 0, ultimo_erro = NULL, tentar_em = NULL WHERE id = ${g.gatilho}`);
      });
    }),
  );
  return r;

  async function enviar(g: Pendente, corpo: object): Promise<RespostaDoGatilho> {
    const url = enderecoDoGatilho(g.url);
    if (!url) return { ok: false, erro: "Endereço inválido. Cadastre o gatilho de novo." };
    let chave: string;
    try {
      chave = decifrarChaveDoGatilho(g.chave, mestra, g.gatilho);
    } catch {
      return { ok: false, erro: "Não foi possível abrir a chave. Cadastre a chave de novo." };
    }
    return chamar(url, chave, corpo);
  }
}

/**
 * Mesmas mensagens pendentes, mesmo id: se o robô recebeu e a resposta se perdeu, a nova tentativa não roda a
 * rotina de novo. Chegou mensagem nova nesse meio, o id muda e a rotina roda (senão ela seria descartada).
 */
function idDoAviso(conversas: Pendente[]): string {
  const partes = conversas.map((c) => `${c.chat} ${c.ate}`).sort();
  return createHash("sha256").update([conversas[0]!.gatilho, ...partes].join("\n")).digest("hex");
}

/** Guarda o motivo, espera cada vez mais e, na quinta falha seguida, avisa a pessoa no sino. */
async function falhou(db: Db, g: Pendente, erro: string) {
  const falhas = Number(g.falhas) + 1;
  await db.execute(sql`
    UPDATE whatsapp_gatilhos SET falhas = ${falhas}, ultimo_erro = ${erro.slice(0, 200)}, tentar_em = now() + make_interval(mins => ${esperaDepoisDaFalha(falhas)}) WHERE id = ${g.gatilho}`);
  if (falhas === FALHAS_PARA_AVISAR)
    await db.execute(sql`INSERT INTO notifications (person_id, kind, title, body) VALUES (${g.pessoa}, 'gatilho_falhou', ${`O gatilho "${g.nome}" não está avisando o robô`}, ${erro})`);
}
