import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { Caixas } from "../components/admin/Caixas.tsx";
import { Feriados } from "../components/admin/Feriados.tsx";
import { Funcoes } from "../components/admin/Funcoes.tsx";
import { Pessoas } from "../components/admin/Pessoas.tsx";
import { Desempenho } from "../components/admin/Desempenho.tsx";
import { Saude } from "../components/admin/Saude.tsx";
import { ErrosDoSistema } from "../components/admin/ErrosDoSistema.tsx";
import { Incidentes } from "../components/admin/Incidentes.tsx";
import { Seguranca } from "../components/admin/Seguranca.tsx";
import { getMe } from "../lib/session-fns.ts";
import { Modulos } from "../components/admin/Modulos.tsx";
import { FaixaRolavel } from "../components/comum/FaixaRolavel.tsx";
import { NotificacoesApp } from "../components/shell/NotificacoesApp.tsx";
import { Trilho } from "../components/shell/Trilho.tsx";

const ABAS = [
  { id: "pessoas", rotulo: "Pessoas" },
  { id: "funcoes", rotulo: "Funções" },
  { id: "feriados", rotulo: "Feriados" },
  { id: "caixas", rotulo: "Caixas de e-mail" },
  { id: "seguranca", rotulo: "Segurança" },
  { id: "erros", rotulo: "Erros" },
  { id: "incidentes", rotulo: "Incidentes" },
  { id: "saude", rotulo: "Saúde" },
  { id: "desempenho", rotulo: "Desempenho" },
  { id: "modulos", rotulo: "Módulos" },
] as const;

export const Route = createFileRoute("/admin")({
  validateSearch: z.object({ aba: z.enum(["pessoas", "funcoes", "feriados", "caixas", "seguranca", "erros", "incidentes", "saude", "desempenho", "modulos"]).catch("pessoas").default("pessoas") }),
  beforeLoad: async () => {
    const me = await getMe();
    if (!me) throw redirect({ to: "/entrar" });
    if (me.termosPendentes) throw redirect({ to: "/termos", search: { volta: "/admin" } });
    // A tela é só para quem administra; as permissões de verdade estão no banco (RLS).
    if (!me.profiles.includes("admin") && !me.profiles.includes("diretoria")) throw redirect({ to: "/" });
    return { me };
  },
  head: () => ({ meta: [{ title: "Administração · Omni" }] }),
  component: Admin,
});

function Admin() {
  const { me } = Route.useRouteContext();
  const { aba } = Route.useSearch();
  const souAdmin = me.profiles.includes("admin");
  const navigate = useNavigate();
  const [notificacoesAbertas, setNotificacoesAbertas] = useState(false);
  // O trilho fica à esquerda (07/12/2026): como na tela única, só a coluna da Administração rola.
  useEffect(() => {
    document.documentElement.classList.add("tela-unica");
    return () => document.documentElement.classList.remove("tela-unica");
  }, []);
  // Tocar numa vista ou num aviso do sino volta à tela única, já nela (links que ela entende).
  const irPara = (href: string) => void navigate({ href });

  return (
    <div className="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[1fr_auto] overflow-hidden bg-floresta pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:grid-cols-[64px_minmax(0,1fr)] md:grid-rows-1">
      <Trilho
        me={me}
        ativa="admin"
        onVista={(v) => irPara(`/?ver=${v}`)}
        onAbrirTarefa={(id) => irPara(`/?tarefa=${id}`)}
        onAbrirMissao={(id) => irPara(`/?missao=${id}&aba=interno`)}
        onNotificacoes={() => setNotificacoesAbertas(true)}
      />
      {notificacoesAbertas && <NotificacoesApp fechar={() => setNotificacoesAbertas(false)} />}
      <div className="min-h-0 overflow-y-auto bg-fundo">
      <header className="flex items-center gap-3 bg-floresta px-4 py-3 text-white">
        <Link to="/" aria-label="Voltar ao Omni" className="rounded-md p-1.5 hover:bg-white/10">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-lg font-semibold">Administração</h1>
      </header>
      {/* Dez seções não cabem no celular: a faixa rola para o lado (02/12/2026). */}
      <nav aria-label="Seções da administração" className="border-b border-linha bg-superficie">
        <FaixaRolavel ativa={aba} classeFaixa="gap-1 px-4">
          {ABAS.filter((a) => !["caixas", "erros", "incidentes", "saude", "desempenho"].includes(a.id) || souAdmin).map((a) => (
            <Link
              key={a.id}
              to="/admin"
              search={{ aba: a.id }}
              aria-current={a.id === aba ? "page" : undefined}
              className={`inline-block shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 font-medium ${
                a.id === aba ? "border-floresta text-floresta-texto" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {a.rotulo}
            </Link>
          ))}
        </FaixaRolavel>
      </nav>
      <main className="mx-auto max-w-5xl p-4">
        {aba === "pessoas" && <Pessoas meuId={me.id} souAdmin={souAdmin} />}
        {aba === "funcoes" && <Funcoes />}
        {aba === "feriados" && <Feriados />}
        {aba === "caixas" && souAdmin && <Caixas />}
        {aba === "seguranca" && <Seguranca />}
        {aba === "erros" && souAdmin && <ErrosDoSistema />}
        {aba === "incidentes" && souAdmin && <Incidentes />}
        {aba === "saude" && souAdmin && <Saude />}
        {aba === "desempenho" && souAdmin && <Desempenho />}
        {aba === "modulos" && <Modulos />}
      </main>
      </div>
    </div>
  );
}
