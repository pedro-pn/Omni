import { schema, withPerson } from "@omni/db";
import { LlmError, TetoDiarioAtingido } from "@omni/integrations/openai";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../server/db.ts";
import { getTranscritor, registrarChamadaLlm } from "../server/llm.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { getWhatsApp } from "../server/whatsapp.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * Transcrever uma mensagem de voz do WhatsApp (30/11/2026), como o "Transcrição" do WhatsApp: só
 * quando alguém que vê a conversa pede (termo de uso, seção 5), com IA_TRANSCRICAO_AUDIO ligada. O
 * áudio é lido da Evolution na hora e vai à OpenAI (retenção zero); a transcrição fica com a
 * mensagem (0100) e sai junto com ela. Já transcrita, devolve a que existe (não paga de novo).
 */

const MAX_BYTES = 16 * 1024 * 1024;

export const transcreverAudio = createServerFn({ method: "POST" })
  .validator(z.object({ mensagemId: z.uuid() }))
  .handler(async ({ data }): Promise<{ texto: string }> => {
    const personId = await personIdFromRequest(getRequest());
    if (!personId) throw new ErroParaTela("Sessão expirada. Entre de novo.");
    await exigirModulo(personId, "whatsapp");
    const ia = getTranscritor();
    if (!ia) throw new ErroParaTela("A transcrição não está ligada neste Omni.");
    // A mensagem que a pessoa vê (RLS) e a transcrição, se já houver.
    const [m] = await withPerson(getPool(), personId, (db) =>
      db
        .select({ waId: schema.whatsappMessages.waId, tipo: schema.whatsappMessages.kind, chatId: schema.whatsappMessages.chatId, instancia: schema.whatsappNumbers.instanceName, feita: schema.whatsappTranscriptions.text })
        .from(schema.whatsappMessages)
        .innerJoin(schema.whatsappChats, eq(schema.whatsappChats.id, schema.whatsappMessages.chatId))
        .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
        .leftJoin(schema.whatsappTranscriptions, eq(schema.whatsappTranscriptions.messageId, schema.whatsappMessages.id))
        .where(eq(schema.whatsappMessages.id, data.mensagemId)),
    );
    if (!m || m.tipo !== "audio") throw new ErroParaTela("Mensagem de voz não encontrada.");
    if (m.feita) return { texto: m.feita };
    const w = getWhatsApp();
    if (!w) throw new ErroParaTela("O WhatsApp ainda não foi configurado no Omni.");
    let audio: { conteudo: Buffer; mimetype: string };
    try {
      audio = await w.whatsapp.midia(m.instancia, m.waId);
    } catch (error) {
      if (error instanceof WhatsAppError) throw new ErroParaTela("O WhatsApp não entregou o áudio agora. Tente de novo.");
      throw error;
    }
    if (!audio.conteudo.length || audio.conteudo.length > MAX_BYTES) throw new ErroParaTela("Áudio grande demais para transcrever (até 16 MB).");
    const tipo = audio.mimetype.split(";")[0]!.trim() || "audio/ogg";
    const extensao = tipo.includes("mpeg") ? "mp3" : tipo.includes("mp4") || tipo.includes("m4a") ? "m4a" : tipo.includes("wav") ? "wav" : tipo.includes("webm") ? "webm" : "ogg";
    let texto: string;
    try {
      const t = await ia.transcritor.transcrever({ modelo: ia.modelo, audio: audio.conteudo, nomeArquivo: `mensagem-de-voz.${extensao}`, tipo });
      texto = t.texto.trim().slice(0, 20000);
      await registrarChamadaLlm({ finalidade: "transcricao_audio_whatsapp", modelo: t.modelo, duracaoMs: t.duracaoMs });
    } catch (error) {
      if (error instanceof TetoDiarioAtingido) throw new ErroParaTela("A IA chegou ao limite de hoje. Tente amanhã.");
      if (error instanceof LlmError) {
        await registrarChamadaLlm({ finalidade: "transcricao_audio_whatsapp", modelo: ia.modelo, erro: error.code ?? String(error.status) });
        throw new ErroParaTela("A transcrição não saiu agora. Tente de novo.");
      }
      throw error;
    }
    if (!texto) texto = "(sem fala reconhecida)";
    await withPerson(getPool(), personId, (db) =>
      db.insert(schema.whatsappTranscriptions).values({ messageId: data.mensagemId, chatId: m.chatId, text: texto, model: ia.modelo, createdBy: personId }).onConflictDoNothing(),
    );
    return { texto };
  });
