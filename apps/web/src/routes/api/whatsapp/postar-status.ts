import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { createFileRoute } from "@tanstack/react-router";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { getPool } from "../../../server/db.ts";
import { getEnv } from "../../../server/env.ts";
import { causaDoWhatsApp, foraDoArAgora, linhaReconectando, MARCA_CAUSA, respostaPassageira } from "../../../server/falhas-passageiras.ts";
import { isSameOrigin } from "../../../server/http.ts";
import { exigirModulo } from "../../../server/modulos.ts";
import { personIdFromRequest } from "../../../server/session.ts";
import { contatosDoMeuStatus } from "../../../server/status-contatos.ts";
import { getPonteDeAcoes } from "../../../server/whatsapp.ts";
import { meuNumeroConectado } from "../../../server/whatsapp-presenca.ts";
import { ErroParaTela } from "../../../lib/erros.ts";

/**
 * Postar no meu status do WhatsApp (formulário: texto, fundo e fonte; ou arquivo com legenda), como
 * no WhatsApp Web. Vai só para os contatos salvos na agenda do celular ("Meus contatos"), pela ponte;
 * só com o envio real. A ponte envia pelo próprio Baileys, que não devolve o que este aparelho manda
 * (nem pelo webhook): o status entra em "Meu status" aqui mesmo, com o id do WhatsApp (07/12/2026).
 * O de foto/vídeo a ponte entrega também à Evolution (09/12/2026), que serve a mídia ao abrir e o
 * manda ao webhook — o registro que chegar primeiro fica.
 */

const json = (corpo: unknown, status: number, causa?: WhatsAppError) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(causa ? { [MARCA_CAUSA]: causaDoWhatsApp(causa) } : {}) } });
const MAX = 16 * 1024 * 1024;

export const Route = createFileRoute("/api/whatsapp/postar-status")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const personId = await personIdFromRequest(request);
        if (!personId) return json({ erro: "Sessão expirada. Entre de novo." }, 401);
        if (!isSameOrigin(request)) return json({ erro: "Origem inválida." }, 403);
        if (Number(request.headers.get("content-length") ?? 0) > MAX + 64 * 1024) return json({ erro: "Arquivo grande demais (até 16 MB)." }, 413);
        try {
          await exigirModulo(personId, "whatsapp");
          if (getEnv().WHATSAPP_ENVIO !== "real") throw new ErroParaTela("Neste ambiente o status não vai ao WhatsApp (modo de ensaio).");
          const ponte = getPonteDeAcoes();
          const n = ponte ? await meuNumeroConectado(personId) : null;
          if (!ponte || !n) throw new ErroParaTela("Conecte o seu WhatsApp para postar no status.");
          const form = await request.formData().catch(() => null);
          if (!form) return json({ erro: "Envio inválido." }, 400);
          const texto = z.string().max(700).safeParse(form.get("texto") ?? "");
          const fundo = z.string().regex(/^#[0-9a-f]{6}$/i).nullable().safeParse(form.get("fundo"));
          const fonte = z.coerce.number().int().min(0).max(9).nullable().safeParse(form.get("fonte"));
          const arquivo = form.get("arquivo");
          if (!texto.success || !fundo.success || !fonte.success) return json({ erro: "Envio inválido." }, 400);
          let midia: { tipo: "imagem" | "video"; mimetype: string; conteudo: Buffer } | undefined;
          if (arquivo instanceof File && arquivo.size) {
            const mimetype = (arquivo.type || "").split(";")[0]!.trim().toLowerCase();
            const tipo = /^image\/(jpeg|png|webp)$/.test(mimetype) ? "imagem" : mimetype === "video/mp4" ? "video" : null;
            if (!tipo || arquivo.size > MAX) throw new ErroParaTela("Use uma foto (JPG, PNG, WebP) ou um vídeo MP4 de até 16 MB.");
            midia = { tipo, mimetype, conteudo: Buffer.from(await arquivo.arrayBuffer()) };
          } else if (!texto.data.trim()) throw new ErroParaTela("Escreva o texto ou escolha uma foto ou vídeo.");
          // "Meus contatos": os salvos na agenda do celular deste número (0088).
          const jids = await contatosDoMeuStatus(personId);
          if (!jids.length) throw new ErroParaTela("A agenda do celular ainda não chegou ao Omni: o status iria para ninguém. Tente mais tarde.");
          const r = await ponte.postarStatus(n.telefone, { contatos: jids, texto: texto.data.trim() || undefined, fundo: fundo.data ?? undefined, fonte: fonte.data ?? undefined, arquivo: midia });
          await withPerson(getPool(), personId, async (db) => {
            await db.execute(
              sql`SELECT app.whatsapp_registrar_status_contato(${n.instancia}, ${r.id}, true, NULL, NULL, ${midia?.tipo ?? "texto"}, ${texto.data.trim() || null}, ${midia ? null : (fundo.data?.toLowerCase() ?? null)}, now())`,
            );
            await db.insert(schema.auditLog).values({ actorPersonId: personId, action: "whatsapp.status_postado", entityType: "whatsapp_number", metadata: { tipo: midia?.tipo ?? "texto", contatos: r.contatos } });
          });
          return json({ ok: true, contatos: r.contatos }, 200);
        } catch (error) {
          if (error instanceof ErroParaTela) return json({ erro: error.message }, 400);
          // A Evolution reiniciando ou o número reconectando: volta em segundos.
          if (foraDoArAgora(error) || linhaReconectando(error)) return respostaPassageira("O WhatsApp está reconectando. Tente de novo em instantes.", "json");
          // Sem resposta no prazo, o status pode ter saído (a ponte segue enviando): conferir antes de repetir.
          if (error instanceof WhatsAppError && error.status === 504) {
            return json({ erro: "O WhatsApp está demorando para confirmar. Confira o seu status no celular antes de postar de novo." }, 502, error);
          }
          if (error instanceof WhatsAppError) return json({ erro: "O WhatsApp não aceitou o status agora. Tente de novo." }, 502, error);
          console.error("[whatsapp] status não saiu:", (error as Error).name);
          return json({ erro: "Não foi possível postar o status." }, 500);
        }
      },
    },
  },
});
