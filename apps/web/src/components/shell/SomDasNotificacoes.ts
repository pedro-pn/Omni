import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { listarAvisos } from "../../lib/avisos-fns.ts";
import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { prepararSom, tocarNotificacao } from "../../lib/som.ts";
import { silenciadaAgora } from "../conversas/ControleDaConversa.tsx";

/** E-mail novo (tempo real, CamadaChamadas): avisa o som da tela principal. */
export const EVENTO_EMAIL_NOVO = "omni:email-novo";

/**
 * Quando tocar o som de notificação (01/12/2026), com a tela principal aberta:
 * - WhatsApp: subiu o número de não lidas de uma conversa não silenciada — só mensagem de outra
 *   pessoa conta como não lida; a conversa aberta com a janela em foco não toca (já está lida);
 * - e-mail novo na caixa (o tempo real só avisa o recém-chegado e não lido);
 * - aviso novo no sino (perguntas da IA, tarefas, menções, alertas, ligação perdida).
 * Um som para cada situação, escolhido neste aparelho (Notificações e app → Som no Omni).
 */
export function useSomDasNotificacoes(conversas: ConversaResumo[] | undefined, aberta: string | null, ativo: boolean) {
  useEffect(() => (ativo ? prepararSom() : undefined), [ativo]);

  // WhatsApp: não lidas por conversa (as silenciadas ficam de fora, como no celular).
  const antes = useRef<Map<string, number> | null>(null);
  const abertaRef = useRef(aberta);
  abertaRef.current = aberta;
  useEffect(() => {
    if (!conversas) return;
    const agora = new Map(conversas.filter((c) => !silenciadaAgora(c)).map((c) => [c.id, c.naoLidas]));
    const anterior = antes.current;
    antes.current = agora;
    if (!anterior || !ativo) return;
    const chegou = [...agora].some(([id, n]) => n > (anterior.get(id) ?? 0) && !(id === abertaRef.current && document.hasFocus()));
    if (chegou) tocarNotificacao("whatsapp");
  }, [conversas, ativo]);

  // Sino: o mesmo cache da lista de avisos.
  const avisos = useQuery({ queryKey: ["avisos"], queryFn: () => listarAvisos(), enabled: ativo, refetchInterval: 5 * 60_000 });
  const naoLidos = avisos.data?.naoLidos;
  const avisosAntes = useRef<number | null>(null);
  useEffect(() => {
    if (naoLidos === undefined) return;
    const anterior = avisosAntes.current;
    avisosAntes.current = naoLidos;
    if (anterior !== null && naoLidos > anterior && ativo) tocarNotificacao("aviso");
  }, [naoLidos, ativo]);

  // E-mail novo.
  useEffect(() => {
    if (!ativo) return;
    const aoEmail = () => tocarNotificacao("email");
    window.addEventListener(EVENTO_EMAIL_NOVO, aoEmail);
    return () => window.removeEventListener(EVENTO_EMAIL_NOVO, aoEmail);
  }, [ativo]);
}
