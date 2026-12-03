import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { RefreshCw, TriangleAlert, Wrench, WifiOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { tipoDoErro } from "../../lib/erro-de-rota.ts";

/**
 * Tela de erro das rotas (no lugar do "Something went wrong!" do TanStack, que mostrava o texto do
 * erro — durante um deploy, o HTML inteiro da página de manutenção). Manutenção ou sem conexão: a
 * tela de manutenção do Omni, que confere a /api/saude a cada 5 s e recarrega quando o Omni volta
 * (com a versão nova). O resto: mensagem curta, Tentar de novo e Recarregar. Sem imagens do
 * servidor (durante a manutenção nada é servido): só os ícones que já vêm no JS.
 */
export function ErroDaPagina({ error, reset }: ErrorComponentProps) {
  const tipo = tipoDoErro(error);
  if (tipo !== "outro") return <ForaDoAr tipo={tipo} />;
  return <ErroComum reset={reset} />;
}

function Cartao({ icone, titulo, children }: { icone: ReactNode; titulo: string; children: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center bg-fundo p-4">
      <div role="alert" className="w-full max-w-md rounded-xl border border-linha bg-superficie px-6 py-8 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-floresta/15 text-floresta-texto">{icone}</div>
        <h1 className="mt-4 text-lg font-semibold text-floresta-texto">{titulo}</h1>
        {children}
      </div>
    </main>
  );
}

const botao = "inline-flex items-center gap-1.5 rounded-md border border-linha px-3 py-1.5 text-sm font-medium hover:bg-superficie-2 disabled:opacity-50";

function ForaDoAr({ tipo }: { tipo: "manutencao" | "conexao" }) {
  const [conferindo, setConferindo] = useState(false);
  useEffect(() => {
    let ativo = true;
    const conferir = async () => {
      setConferindo(true);
      try {
        const r = await fetch("/api/saude", { cache: "no-store" });
        if (ativo && r.ok) window.location.reload();
      } catch {
        /* ainda fora do ar: tenta de novo */
      } finally {
        if (ativo) setConferindo(false);
      }
    };
    const primeira = setTimeout(conferir, 2000);
    const vez = setInterval(conferir, 5000);
    const voltou = () => void conferir();
    window.addEventListener("online", voltou);
    return () => {
      ativo = false;
      clearTimeout(primeira);
      clearInterval(vez);
      window.removeEventListener("online", voltou);
    };
  }, []);
  return (
    <Cartao
      icone={tipo === "manutencao" ? <Wrench size={28} aria-hidden /> : <WifiOff size={28} aria-hidden />}
      titulo={tipo === "manutencao" ? "O Omni está em manutenção" : "Sem conexão com o Omni"}
    >
      <p className="mt-2 text-muted">
        {tipo === "manutencao" ? "Estamos atualizando o sistema. Ele volta em instantes." : "Confira a internet deste aparelho. O Omni pode estar sendo atualizado."}
      </p>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-sm text-muted" aria-live="polite">
        <RefreshCw size={14} aria-hidden className={conferindo ? "animate-spin" : ""} />
        A tela volta sozinha quando o Omni responder.
      </p>
      <button type="button" className={`${botao} mt-4`} onClick={() => window.location.reload()}>
        Tentar agora
      </button>
    </Cartao>
  );
}

function ErroComum({ reset }: { reset: () => void }) {
  const router = useRouter();
  return (
    <Cartao icone={<TriangleAlert size={28} aria-hidden />} titulo="Algo deu errado">
      <p className="mt-2 text-muted">Não foi possível abrir esta tela. Tente de novo; se continuar, avise a administração.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className={botao}
          onClick={() => {
            reset();
            void router.invalidate();
          }}
        >
          <RefreshCw size={15} aria-hidden /> Tentar de novo
        </button>
        <button type="button" className={botao} onClick={() => window.location.reload()}>
          Recarregar a página
        </button>
      </div>
    </Cartao>
  );
}
