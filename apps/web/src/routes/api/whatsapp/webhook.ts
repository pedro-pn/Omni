import { CABECALHO_WEBHOOK, lerEventoWebhook } from "@omni/integrations/whatsapp";
import { createFileRoute } from "@tanstack/react-router";

import { getPool } from "../../../server/db.ts";
import { segredoDoWebhookConfere } from "../../../server/whatsapp.ts";

/**
 * Webhook da Evolution própria do Omni (ADR 0004). Confere o segredo do
 * cabeçalho, lê só o necessário do corpo (lerEventoWebhook) e grava pelas
 * funções app.whatsapp_registrar_* (migration 0027), que conferem o número.
 * Nunca registra o corpo em log: ele traz a chave da instância e dados pessoais.
 */

const MAX_BYTES = 1024 * 1024;
const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/whatsapp/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!segredoDoWebhookConfere(request.headers.get(CABECALHO_WEBHOOK))) return json({ erro: "nao_autorizado" }, 401);
        const tamanho = Number(request.headers.get("content-length") ?? 0);
        if (tamanho > MAX_BYTES) return json({ erro: "grande_demais" }, 413);
        const texto = await request.text();
        if (texto.length > MAX_BYTES) return json({ erro: "grande_demais" }, 413);
        let corpo: unknown;
        try {
          corpo = JSON.parse(texto);
        } catch {
          return json({ erro: "invalido" }, 400);
        }
        const pool = getPool();
        try {
          for (const e of lerEventoWebhook(corpo)) {
            if (e.tipo === "mensagem") {
              await pool.query("SELECT app.whatsapp_registrar_mensagem($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)", [
                e.instancia, e.chatJid, e.lid, e.grupo, e.telefone, e.id, e.deMim, e.autorJid, e.autorNome, e.conteudo, e.texto, e.arquivo, e.em,
                e.citada?.id ?? null, e.citada?.texto ?? null, e.citada?.autorJid ?? null, e.encaminhada ?? false,
                e.mencoes ?? [],
                e.detalhe ? JSON.stringify(e.detalhe) : null,
                e.expiracao ?? null,
              ]);
            } else if (e.tipo === "status-contato") {
              // Status (story): só do dono do número, por 24 h (0101).
              await pool.query("SELECT app.whatsapp_registrar_status_contato($1, $2, $3, $4, $5, $6, $7, $8, $9)", [e.instancia, e.id, e.deMim, e.autorJid, e.autorNome, e.conteudo, e.texto, e.fundo, e.em]);
            } else if (e.tipo === "status-apagado") {
              await pool.query("SELECT app.whatsapp_apagar_status_contato($1, $2)", [e.instancia, e.id]);
            } else if (e.tipo === "voto") {
              await pool.query("SELECT app.whatsapp_registrar_voto($1, $2, $3, $4, $5, $6, $7, $8)", [e.instancia, e.chatJid, e.lid, e.enqueteId, e.deMim, e.votante, e.opcoes, e.em]);
            } else if (e.tipo === "temporarias") {
              await pool.query("SELECT app.whatsapp_registrar_temporarias($1, $2, $3, $4)", [e.instancia, e.chatJid, e.lid, e.segundos]);
            } else if (e.tipo === "status") {
              await pool.query("SELECT app.whatsapp_registrar_status($1, $2, $3, $4)", [e.instancia, e.chatJid, e.id, e.status]);
            } else if (e.tipo === "reacao") {
              await pool.query("SELECT app.whatsapp_registrar_reacao($1, $2, $3, $4, $5, $6, $7, $8, $9)", [e.instancia, e.chatJid, e.lid, e.alvoId, e.deMim, e.autorJid, e.autorNome, e.emoji, e.em]);
            } else if (e.tipo === "apagada") {
              await pool.query("SELECT app.whatsapp_registrar_apagada($1, $2, $3, $4)", [e.instancia, e.chatJid, e.lid, e.id]);
            } else if (e.tipo === "edicao") {
              await pool.query("SELECT app.whatsapp_registrar_edicao($1, $2, $3, $4, $5, $6)", [e.instancia, e.chatJid, e.lid, e.id, e.texto, e.em]);
            } else if (e.tipo === "presenca") {
              // Não é guardada: a função acha a conversa e avisa a tela (0096).
              await pool.query("SELECT app.whatsapp_avisar_presenca($1, $2, $3, $4, $5)", [e.instancia, e.chatJid, e.quem, e.estado, e.visto]);
            } else if (e.tipo === "nome-do-grupo") {
              await pool.query("SELECT app.whatsapp_grupo_renomeado($1, $2, $3)", [e.instancia, e.chatJid, e.nome]);
            } else if (e.tipo === "entrada-no-grupo") {
              await pool.query("SELECT app.whatsapp_entrada_no_grupo($1, $2, $3, $4, $5, $6)", [e.instancia, e.chatJid, e.nome, e.autor, e.autorLid, e.criador]);
            } else if (e.tipo === "fixada") {
              await pool.query("SELECT app.whatsapp_registrar_fixada($1, $2, $3, $4, $5)", [e.instancia, e.chatJid, e.lid, e.id, e.fixar]);
            } else {
              await pool.query("SELECT app.whatsapp_registrar_conexao($1, $2, $3, $4)", [e.instancia, e.estado, e.telefone, e.nomePerfil]);
              // Por que caiu (0116): 401 o WhatsApp tirou o aparelho, 403 recusou — texto fixo em Meu WhatsApp e Conversas.
              if (e.estado === "desconectado" && e.motivo) await pool.query("SELECT app.whatsapp_motivo_da_desconexao($1, $2)", [e.instancia, e.motivo]);
            }
          }
        } catch (error) {
          // Só o código do erro: nada do corpo nem da consulta.
          console.error("[whatsapp] webhook não gravou:", (error as { code?: string }).code ?? "erro");
          return json({ erro: "indisponivel" }, 503);
        }
        return json({ ok: true }, 200);
      },
    },
  },
});
