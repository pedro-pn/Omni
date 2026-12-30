import { GraphError, type AnexoParaEnviar } from "@omni/integrations/graph";
import { z } from "zod";

import { ErroParaTela } from "../lib/erros.ts";
import { ANEXOS_GRANDES_DEMAIS, MAX_ANEXOS_BYTES } from "../lib/limite-anexos-email.ts";

/**
 * Anexos dos e-mails enviados pelo Omni: até MAX_ANEXOS_BYTES no total (o porquê está em
 * lib/limite-anexos-email.ts). Até 3 MB vão no próprio pedido ao Graph; acima, por rascunho e
 * sessão de upload (GraphClient). Executáveis e scripts são recusados (o próprio Outlook bloqueia
 * ao receber). O conteúdo não fica no Omni.
 */

const BLOQUEADOS = /\.(exe|bat|cmd|com|scr|msi|msp|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|jar|lnk|reg|dll)$/i;

export const anexosSchema = z
  .array(
    z.object({
      nome: z.string().trim().min(1).max(200),
      tipo: z.string().trim().max(150).default("application/octet-stream"),
      base64: z.string().max(Math.ceil((MAX_ANEXOS_BYTES * 4) / 3) + 8),
    }),
  )
  .max(10, "Até 10 anexos por e-mail.")
  .default([]);

/**
 * `reservado`: bytes que já vão no pedido além dos anexos (as imagens da assinatura, 0117, e as da mensagem). O
 * limite vale para tudo junto.
 */
export function lerAnexos(lista: z.infer<typeof anexosSchema>, reservado = 0): { anexos: AnexoParaEnviar[]; registro: { nome: string; tipo: string; tamanho: number }[] } {
  let total = 0;
  const anexos = lista.map((a) => {
    const nome = a.nome.replace(/[\x00-\x1f\x7f/\\]/g, "_");
    if (BLOQUEADOS.test(nome)) throw new ErroParaTela(`O anexo "${nome}" não pode ser enviado (programas e scripts são bloqueados).`);
    const conteudo = Buffer.from(a.base64, "base64");
    if (!conteudo.length) throw new ErroParaTela(`O anexo "${nome}" está vazio.`);
    total += conteudo.length;
    const tipo = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(a.tipo) ? a.tipo.toLowerCase() : "application/octet-stream";
    return { nome, tipo, conteudo };
  });
  if (total + reservado > MAX_ANEXOS_BYTES)
    throw new ErroParaTela(ANEXOS_GRANDES_DEMAIS);
  return { anexos, registro: anexos.map((a) => ({ nome: a.nome, tipo: a.tipo, tamanho: a.conteudo.length })) };
}

/** O Exchange recusou pelo tamanho: caixa com limite menor, ou encaminhar um e-mail que já era grande. */
export const EMAIL_GRANDE_DEMAIS = "O Microsoft 365 recusou: o e-mail ficou grande demais. Tire algum anexo ou use um link do SharePoint.";
export const emailGrandeDemais = (error: unknown) => error instanceof GraphError && (error.status === 413 || /SizeExceeded/i.test(error.code ?? ""));
