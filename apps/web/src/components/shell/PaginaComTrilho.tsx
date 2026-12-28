import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import type { Me } from "../../lib/session-fns.ts";
import { NotificacoesApp } from "./NotificacoesApp.tsx";
import { Trilho } from "./Trilho.tsx";

/**
 * Página do Omni fora da tela única (Administração, Meu WhatsApp, API e automações, Senha, Termo,
 * retorno do Prisma) com o trilho à esquerda — no celular, a barra de baixo —, como na tela única
 * (07/12/2026). Só a coluna da página rola. Tocar numa vista ou num aviso do sino volta à tela única,
 * já nela, por `/?ver=`, `/?tarefa=` ou `/?missao=`.
 *
 * Fica de fora o que não é do app aberto: entrar, link de senha, recuperar senha, o termo ainda não
 * aceito (nada abre antes dele) e a janela pequena do e-mail (`/emails/janela`).
 */
export function PaginaComTrilho({ me, ativa = null, children }: { me: Me; ativa?: "admin" | null; children: ReactNode }) {
  const navigate = useNavigate();
  const [notificacoesAbertas, setNotificacoesAbertas] = useState(false);
  useEffect(() => {
    document.documentElement.classList.add("tela-unica");
    return () => document.documentElement.classList.remove("tela-unica");
  }, []);
  const irPara = (href: string) => void navigate({ href });

  return (
    <div className="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[1fr_auto] overflow-hidden bg-floresta pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:grid-cols-[64px_minmax(0,1fr)] md:grid-rows-1">
      <Trilho
        me={me}
        ativa={ativa}
        onVista={(v) => irPara(`/?ver=${v}`)}
        onAbrirTarefa={(id) => irPara(`/?tarefa=${id}`)}
        onAbrirMissao={(id) => irPara(`/?missao=${id}&aba=interno`)}
        onNotificacoes={() => setNotificacoesAbertas(true)}
      />
      {notificacoesAbertas && <NotificacoesApp fechar={() => setNotificacoesAbertas(false)} />}
      {/* `relative`: sem ele, um campo escondido (`sr-only`, posição absoluta) media a partir da tela toda, e o
          foco nele rolava a página inteira para fora — só sobrava o verde do fundo (28/12/2026). */}
      <div className="relative min-h-0 overflow-y-auto bg-fundo">{children}</div>
    </div>
  );
}
