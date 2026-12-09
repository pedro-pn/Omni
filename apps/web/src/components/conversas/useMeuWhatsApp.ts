import { useQuery } from "@tanstack/react-query";

import { meuWhatsApp } from "../../lib/meu-whatsapp-fns.ts";
import { intervaloDeConferencia } from "../../lib/whatsapp-conexao.ts";

/**
 * O meu número do WhatsApp (estado da conexão), o mesmo em todas as telas. Enquanto não está
 * conectado, confere de novo sozinho (a cada 5 s reconectando, a cada minuto desconectado): antes,
 * a tela que pegou uma queda de segundos ficava dizendo "desconectado" até trocar de janela
 * (09/12/2026; lib/whatsapp-conexao.ts).
 */
export function useMeuWhatsApp(ativo = true) {
  return useQuery({
    queryKey: ["whatsapp", "meu"],
    queryFn: () => meuWhatsApp(),
    staleTime: 30_000,
    enabled: ativo,
    refetchInterval: (q) => (q.state.data?.disponivel ? intervaloDeConferencia(q.state.data.numero) : false),
  });
}
