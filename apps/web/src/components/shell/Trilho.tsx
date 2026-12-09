import { BellRing, ChartColumn, CircleDashed, Download, Inbox, Info, KeyRound, ListChecks, LogOut, type LucideIcon, Mail, MessageCircle, Moon, Phone, Settings, ShieldCheck, Smartphone, Sparkles, Sun, Users } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import type { Modulo } from "@omni/core";
import type { Me } from "../../lib/session-fns.ts";
import { VERSAO_ATUAL } from "../../lib/versoes.ts";
import { DialogoDeNovidades, useNovidades } from "../comum/AvisoDeNovidade.tsx";
import { DialogoSobre } from "../comum/SobreOmni.tsx";
import { apagarHistoricoDoAparelho } from "../../lib/whatsapp-aparelho.ts";
import { useChamadasPerdidas } from "../chamadas/Chamadas.tsx";
import { useCamadaChamadas } from "../chamadas/CamadaChamadas.tsx";
import { useStatusDoWhatsApp } from "../conversas/Status.tsx";
import { SinoAvisos } from "./Avisos.tsx";
import { desinscreverEsteAparelho } from "./NotificacoesApp.tsx";
import { PrismaConexao } from "./PrismaConexao.tsx";

/**
 * Trilho (protótipo: a coluna verde de 64px; no celular, a barra de baixo): as vistas da tela única,
 * o sino, a Administração, o tema e o menu do perfil. Na tela única e em todas as páginas do app aberto
 * (07/12/2026, `PaginaComTrilho`), que antes abriam sem ele — lá, tocar numa vista volta à tela única
 * por `/?ver=`. Enquanto houver novidade no ar, o botão Novidades (no celular, no menu do perfil)
 * mostra os GIFs de todas; Sobre o Omni (menu do perfil) mostra a versão e o que mudou.
 */

export type View = "tudo" | "status" | "conversas" | "emails" | "missoes" | "tarefas" | "revisao" | "chamadas";
/** Caixa única (17/11/2026): estas vistas são filtros de uma aba só. */
export const NA_CAIXA: View[] = ["tudo", "conversas", "emails", "missoes", "tarefas"];
/** Módulo de cada vista (0071): sem o módulo liberado, a vista some. "tudo" sempre aparece. */
const MODULO_DA_VISTA: Partial<Record<View, Modulo>> = {
  status: "whatsapp",
  conversas: "whatsapp",
  emails: "emails",
  missoes: "missoes",
  tarefas: "tarefas",
  revisao: "revisao",
  chamadas: "chamadas",
};

/** A vista aparece para quem tem o módulo dela liberado (Administração → Módulos). */
export function vistaLiberadaPara(me: Pick<Me, "modulos">, v: View): boolean {
  const m = MODULO_DA_VISTA[v];
  return !m || me.modulos.includes(m);
}

export const VIEWS: Array<{ id: View; label: string; icon: LucideIcon; empty: string }> = [
  { id: "tudo", label: "Caixa", icon: Inbox, empty: "Conversas, e-mails, missões e tarefas." },
  // Status do WhatsApp no trilho, como no WhatsApp Web (07/12/2026).
  { id: "status", label: "Status", icon: CircleDashed, empty: "Os status dos seus contatos." },
  {
    id: "conversas",
    label: "Conversas",
    icon: MessageCircle,
    empty: "Nenhuma conversa ainda. Elas aparecem aqui quando WhatsApp e Outlook forem conectados.",
  },
  {
    id: "emails",
    label: "E-mails",
    icon: Mail,
    empty: "A sua caixa de e-mail.",
  },
  {
    id: "missoes",
    label: "Missões",
    icon: Users,
    empty: "As missões chegam do filtroAPP, com os canais Interno e Gerencial.",
  },
  {
    id: "tarefas",
    label: "Tarefas",
    icon: ListChecks,
    empty: "Suas tarefas e as dos seus projetos.",
  },
  {
    id: "revisao",
    label: "Revisão semanal",
    icon: ChartColumn,
    empty: "A revisão semanal é para gerentes e diretoria.",
  },
  { id: "chamadas", label: "Chamadas", icon: Phone, empty: "Suas chamadas e gravações." },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const explicit = document.documentElement.dataset.theme;
    setDark(explicit ? explicit === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);
  const toggle = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("omni-tema", next);
    } catch {
      // sem armazenamento: vale só nesta aba
    }
    setDark(!dark);
  };
  return { dark, toggle };
}

function RailButton({
  label,
  icon: Icon,
  active,
  onClick,
  badge = 0,
  ponto = false,
}: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  onClick?: () => void;
  badge?: number;
  /** Ponto verde (ex.: linha pronta para receber ligações, status novo). */
  ponto?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={label}
      className={`flex size-11 items-center justify-center rounded-md text-white/80 hover:bg-white/10 hover:text-white ${
        active ? "bg-white/15 text-white" : ""
      }`}
    >
      <span className="relative">
        <Icon size={22} strokeWidth={1.9} />
        {ponto && badge === 0 && <span className="absolute -bottom-0.5 -right-1 size-2.5 rounded-full border-2 border-floresta bg-[#4ade80]" aria-hidden />}
        {badge > 0 && (
          <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-vermelho px-1 text-center text-[10px] font-semibold leading-4 text-white" aria-label={`${badge} não vistas`}>
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>
    </button>
  );
}

export function Trilho({
  me,
  ativa,
  onVista,
  onAbrirTarefa,
  onAbrirMissao,
  onNotificacoes,
}: {
  me: Me;
  /** A vista aberta; "admin" acende a engrenagem (página da Administração); null, nenhuma (outras páginas). */
  ativa: View | "admin" | null;
  onVista: (v: View) => void;
  /** Avisos do sino que abrem uma tarefa ou o Interno de uma missão. */
  onAbrirTarefa: (id: string) => void;
  onAbrirMissao: (id: string) => void;
  /** Menu do perfil → Notificações e app. */
  onNotificacoes: () => void;
}) {
  const semAcesso = me.profiles.length === 0;
  const administra = me.profiles.includes("admin") || me.profiles.includes("diretoria");
  const { dark, toggle } = useTheme();
  const [profileOpen, setProfileOpen] = useState(false);
  // Os mesmos dados da tela única (cache do React Query): perdidas, linha pronta e status novo.
  const linhaPronta = useCamadaChamadas().linhaPronta;
  const perdidas = useChamadasPerdidas(me.id);
  const status = useStatusDoWhatsApp(!semAcesso && me.modulos.includes("whatsapp"));
  const statusNovo = (status.data?.contatos ?? []).some((g) => g.naoVistos > 0);
  const naCaixa = ativa !== null && ativa !== "admin" && NA_CAIXA.includes(ativa);
  // Novidades no ar (a campanha de cada uma dura o prazo dela) e Sobre o Omni (09/12/2026).
  const novidades = useNovidades(!semAcesso);
  const [verNovidades, setVerNovidades] = useState(false);
  const [verSobre, setVerSobre] = useState(false);
  return (
    <nav
      aria-label="Navegação principal"
      className="order-last flex items-center justify-around bg-floresta px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:order-none md:flex-col md:justify-start md:gap-1 md:py-3"
    >
      <img src="/marca/filtrovali-simbolo-white.png" alt="Filtrovali" className="mb-3 hidden size-9 md:block" />
      {me.ambiente === "staging" && (
        <span title="Ambiente de testes: nada real sai para filtroAPP, Prisma, e-mail e WhatsApp" className="rounded bg-amber-400 px-1 py-0.5 text-[9px] font-bold tracking-wide text-black md:mb-2">
          STAGING
        </span>
      )}
      {VIEWS.filter((v) => (!NA_CAIXA.includes(v.id) || v.id === "tudo") && vistaLiberadaPara(me, v.id)).map((v) => (
        <RailButton
          key={v.id}
          label={
            v.id === "chamadas"
              ? `${v.label}${perdidas ? ` (${perdidas} perdida${perdidas === 1 ? "" : "s"})` : ""}${linhaPronta ? " · pronto para receber ligações" : ""}`
              : v.id === "status" && statusNovo
                ? `${v.label} (novos)`
                : v.label
          }
          icon={v.icon}
          active={v.id === ativa || (v.id === "tudo" && naCaixa)}
          badge={v.id === "chamadas" && ativa !== "chamadas" ? perdidas : 0}
          ponto={v.id === "chamadas" ? linhaPronta : v.id === "status" && statusNovo && ativa !== "status"}
          onClick={() => onVista(v.id)}
        />
      ))}
      <div className="hidden flex-1 md:block" />
      {novidades.noAr.length > 0 && (
        <div className="hidden md:contents">
          <RailButton label="Novidades do Omni" icon={Sparkles} ponto={novidades.naoVistas.length > 0} onClick={() => setVerNovidades(true)} />
        </div>
      )}
      {!semAcesso && <SinoAvisos onAbrirTarefa={onAbrirTarefa} onAbrirMissao={onAbrirMissao} onAbrirChamadas={() => onVista("chamadas")} />}
      <div className="hidden md:contents">
        {administra && (
          <Link
            to="/admin"
            search={{ aba: "pessoas" }}
            aria-label="Administração"
            aria-current={ativa === "admin" ? "page" : undefined}
            title="Administração"
            className={`flex size-11 items-center justify-center rounded-md text-white/80 hover:bg-white/10 hover:text-white ${ativa === "admin" ? "bg-white/15 text-white" : ""}`}
          >
            <Settings size={22} strokeWidth={1.9} />
          </Link>
        )}
        <RailButton label={dark ? "Usar tema claro" : "Usar tema escuro"} icon={dark ? Sun : Moon} onClick={toggle} />
      </div>
      <div className="relative">
        <button
          type="button"
          onClick={() => setProfileOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={profileOpen}
          title={me.displayName}
          className="mt-1 flex size-10 items-center justify-center rounded-full bg-white text-sm font-semibold text-floresta"
        >
          {initials(me.displayName)}
        </button>
        {profileOpen && (
          <div
            role="menu"
            className="absolute bottom-12 right-0 z-10 w-64 rounded-lg border border-linha bg-superficie p-3 text-ink shadow-lg md:bottom-0 md:left-12 md:right-auto"
          >
            <p className="font-medium">{me.displayName}</p>
            <p className="truncate text-sm text-muted">{me.email}</p>
            <p className="mt-2 text-xs text-muted">
              {semAcesso ? "Sem perfil de acesso" : `Perfis: ${me.profiles.join(", ")}`}
            </p>
            <button
              type="button"
              onClick={toggle}
              className="mt-3 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2 md:hidden"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />} {dark ? "Tema claro" : "Tema escuro"}
            </button>
            {/* No celular o trilho não tem a engrenagem: a Administração fica aqui (02/12/2026). */}
            {administra && (
              <Link
                to="/admin"
                search={{ aba: "pessoas" }}
                onClick={() => setProfileOpen(false)}
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2 md:hidden"
              >
                <Settings size={16} /> Administração
              </Link>
            )}
            {/* No celular o trilho não tem o botão Novidades: fica aqui. */}
            {novidades.noAr.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setVerNovidades(true);
                  setProfileOpen(false);
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2 md:hidden"
              >
                <Sparkles size={16} /> Novidades
              </button>
            )}
            {!semAcesso && <PrismaConexao />}
            {!semAcesso && (
              <button
                type="button"
                onClick={() => {
                  onNotificacoes();
                  setProfileOpen(false);
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2"
              >
                <BellRing size={16} /> Notificações e app
              </button>
            )}
            {!semAcesso && (
              <Link to="/conta/api" className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
                <KeyRound size={16} /> API e automações
              </Link>
            )}
            {!semAcesso && (
              <Link to="/conta/whatsapp" className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
                <Smartphone size={16} /> Meu WhatsApp
              </Link>
            )}
            {me.acesso === "interno" && (
              <Link to="/conta/senha" className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
                <KeyRound size={16} /> Senha e recuperação
              </Link>
            )}
            <Link to="/termos" className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
              <ShieldCheck size={16} /> Termo de uso e privacidade
            </Link>
            <button
              type="button"
              onClick={() => {
                setVerSobre(true);
                setProfileOpen(false);
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2"
            >
              <Info size={16} /> Sobre o Omni <span className="ml-auto text-xs tabular-nums text-muted">{VERSAO_ATUAL.numero}</span>
            </button>
            {!semAcesso && (
              // Download direto (rota de servidor), sem navegar: LGPD art. 18, II (E15).
              <a href="/api/meus-dados" download className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-superficie-2">
                <Download size={16} /> Baixar meus dados
              </a>
            )}
            <form
              method="post"
              action="/auth/sair"
              onSubmit={(e) => {
                // Antes de sair, este aparelho para de receber as notificações desta pessoa
                // e apaga o histórico do WhatsApp baixado nele.
                e.preventDefault();
                const form = e.currentTarget;
                void Promise.allSettled([desinscreverEsteAparelho(), apagarHistoricoDoAparelho()]).finally(() => form.submit());
              }}
            >
              <button
                type="submit"
                role="menuitem"
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-vermelho hover:bg-superficie-2"
              >
                <LogOut size={16} /> Sair
              </button>
            </form>
          </div>
        )}
      </div>
      {verNovidades && novidades.noAr.length > 0 && <DialogoDeNovidades novidades={novidades.noAr} aoFechar={() => setVerNovidades(false)} />}
      {verSobre && <DialogoSobre aoFechar={() => setVerSobre(false)} />}
    </nav>
  );
}
