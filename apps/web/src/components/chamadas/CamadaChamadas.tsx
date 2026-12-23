import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { receberPresenca, type EstadoPresenca } from "../../lib/presenca.ts";
import { vigiarPulso } from "../../lib/pulso.ts";
import { marcarEnvio, type FaseDoEnvio } from "../../lib/rascunhos.ts";
import { recargasAgrupadas } from "../../lib/recarga-agrupada.ts";
import { esperaParaReabrir, quandoResponder, suspeitarForaDoAr } from "../../lib/servidor-fora-do-ar.ts";
import { getMe } from "../../lib/session-fns.ts";
import { Chamadas } from "./Chamadas.tsx";

/**
 * Chamadas no nível do app: uma instância só, montada na raiz, para a ligação tocar
 * (e a chamada em andamento não cair) em qualquer tela — Início, Administração, Conta…
 * A tela principal só registra como abrir o painel e as conversas.
 */
type Controles = { abrir: () => void; fechar: () => void; abrirConversa: (chatId: string) => void };

type Camada = {
  linhaPronta: boolean;
  /** A tela principal informa se o painel Chamadas está aberto. */
  definirVisivel: (visivel: boolean) => void;
  registrar: (controles: Controles | null) => void;
};

const Contexto = createContext<Camada>({ linhaPronta: false, definirVisivel: () => undefined, registrar: () => undefined });

export const useCamadaChamadas = () => useContext(Contexto);

/** Tempo real (SSE em /api/eventos): mensagens, WhatsApp, chamadas e avisos da pessoa. */
function useEventosAoVivo(ativo: boolean) {
  const queryClient = useQueryClient();
  // "Receber ligações no Omni" (tela Chamadas): o servidor mantém a linha enquanto os eventos estiverem abertos.
  const [receber, setReceber] = useState(() => {
    try {
      return localStorage.getItem("omni-receber-ligacoes") !== "nao";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const aoMudar = (e: Event) => setReceber(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener("omni-receber-ligacoes", aoMudar);
    return () => window.removeEventListener("omni-receber-ligacoes", aoMudar);
  }, []);
  // Reabrir o tempo real que fechou de vez (deploy) e quantas vezes seguidas ele fechou sem abrir.
  const [abertura, setAbertura] = useState(0);
  const quedasSeguidas = useRef(0);
  useEffect(() => {
    if (!ativo || typeof EventSource === "undefined") return;
    const fonte = new EventSource(receber ? "/api/eventos?receber=1" : "/api/eventos");
    // Rajadas de eventos do WhatsApp: uma recarga por lista, sem cancelar a que está no servidor.
    const listas = recargasAgrupadas(queryClient, { espera: 1000, maximo: 4000 });
    const conversaAberta = recargasAgrupadas(queryClient, { espera: 250, maximo: 1000 });
    // Caiu (deploy, rede): o navegador tenta de novo sozinho, mas a página de manutenção (503) fecha a
    // conexão de vez e o tempo real parava até recarregar a página. Confere se o Omni saiu do ar (o balão
    // "O Omni está sendo atualizado"), reabre quando ele responder e, ao reabrir, recarrega as listas
    // com o que chegou no meio (09/12/2026).
    let caiu = abertura > 0;
    let desistir: (() => void) | undefined;
    const recuperar = () => {
      listas.pedir(["whatsapp", "conversas"]);
      listas.pedir(["whatsapp", "missao"]);
      for (const queryKey of [["whatsapp", "mensagens"], ["mensagens"], ["canais"], ["nao-lidas"], ["chamadas"], ["caixa"], ["unica"], ["avisos"], ["tarefas"]])
        void queryClient.invalidateQueries({ queryKey });
    };
    // Conexão "aberta" que parou de receber (notebook que dormiu, rede trocada): abre outra (23/12/2026).
    const vigia = vigiarPulso(() => {
      // Fechada de vez, quem reabre é o `quandoResponder` abaixo.
      if (fonte.readyState !== EventSource.CLOSED) setAbertura((n) => n + 1);
    });
    fonte.addEventListener("pulso", vigia.sinal);
    fonte.addEventListener("open", () => {
      vigia.sinal();
      quedasSeguidas.current = 0;
      if (!caiu) return;
      caiu = false;
      recuperar();
    });
    // O servidor ficou um tempo sem ouvir o banco e voltou: relê o que chegou no meio.
    fonte.addEventListener("recuperar", recuperar);
    fonte.addEventListener("error", () => {
      caiu = true;
      suspeitarForaDoAr();
      if (fonte.readyState !== EventSource.CLOSED || desistir) return;
      const espera = esperaParaReabrir(quedasSeguidas.current++);
      desistir = quandoResponder(() => {
        const t = window.setTimeout(() => setAbertura((n) => n + 1), espera);
        desistir = () => window.clearTimeout(t);
      });
    });
    fonte.addEventListener("mensagem", (e) => {
      try {
        const { missionId, channel } = JSON.parse((e as MessageEvent<string>).data) as { missionId: string; channel: string };
        void queryClient.invalidateQueries({ queryKey: ["mensagens", missionId, channel] });
        void queryClient.invalidateQueries({ queryKey: ["canais", missionId] });
        void queryClient.invalidateQueries({ queryKey: ["nao-lidas"] });
      } catch {
        // evento malformado: ignora
      }
    });
    fonte.addEventListener("whatsapp", (e) => {
      try {
        const { chatId } = JSON.parse((e as MessageEvent<string>).data) as { chatId: string };
        listas.pedir(["whatsapp", "conversas"]);
        listas.pedir(["whatsapp", "missao"]);
        conversaAberta.pedir(["whatsapp", "mensagens", chatId]);
      } catch {
        // evento malformado: ignora
      }
    });
    // Agenda ou nomes do meu número mudaram (número recém-conectado): as listas mostram os nomes na hora.
    fonte.addEventListener("whatsapp-nomes", () => {
      listas.pedir(["whatsapp", "conversas"]);
      listas.pedir(["whatsapp", "missao"]);
    });
    // Mensagem saindo pelo Omni (qualquer caminho, em qualquer aba da pessoa): a conversa sobe na hora.
    fonte.addEventListener("whatsapp-envio", (e) => {
      try {
        const { chatId, fase } = JSON.parse((e as MessageEvent<string>).data) as { chatId: string; fase: FaseDoEnvio };
        if (fase === "inicio" || fase === "enviada" || fase === "erro") marcarEnvio(chatId, fase);
      } catch {
        // evento malformado: ignora
      }
    });
    // Presença (digitando, online, visto por último) de quem está nas conversas que a pessoa vê.
    fonte.addEventListener("presenca", (e) => {
      try {
        const { chatId, quem, estado, visto } = JSON.parse((e as MessageEvent<string>).data) as { chatId: string; quem: string; estado: EstadoPresenca; visto: string | null };
        receberPresenca(chatId, { quem, estado, visto, em: Date.now() });
      } catch {
        // evento malformado: ignora
      }
    });
    // Chamada tocando, atendida ou encerrada na linha da pessoa: atualiza na hora.
    fonte.addEventListener("chamada", () => {
      void queryClient.invalidateQueries({ queryKey: ["chamadas"] });
    });
    // E-mail novo na própria caixa (0067): a lista e a caixa única se atualizam.
    fonte.addEventListener("email", () => {
      void queryClient.invalidateQueries({ queryKey: ["caixa"] });
      void queryClient.invalidateQueries({ queryKey: ["unica"] });
      // O som de notificação (tela principal) toca.
      window.dispatchEvent(new Event("omni:email-novo"));
    });
    fonte.addEventListener("aviso", () => {
      void queryClient.invalidateQueries({ queryKey: ["avisos"] });
      void queryClient.invalidateQueries({ queryKey: ["tarefas"] });
    });
    return () => {
      desistir?.();
      vigia.encerrar();
      fonte.close();
      listas.encerrar();
      conversaAberta.encerrar();
    };
  }, [ativo, queryClient, receber, abertura]);
}

export function CamadaChamadas({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Quem está logado (na tela de entrada, null: nada de eventos nem chamadas).
  const me = useQuery({ queryKey: ["sessao", "me"], queryFn: () => getMe(), staleTime: 60_000 });
  // Janela avulsa de e-mail (/emails/janela): sem ligações nem tempo real (a janela principal cuida disso).
  const janelaAvulsa = useRouterState({ select: (s) => s.location.pathname.startsWith("/emails/janela") });
  const pessoa = me.data && me.data.profiles.length > 0 && !janelaAvulsa ? me.data : null;
  useEventosAoVivo(pessoa !== null);

  const [visivel, setVisivel] = useState(false);
  const [linhaPronta, setLinhaPronta] = useState(false);
  const controles = useRef<Controles | null>(null);
  const registrar = useCallback((c: Controles | null) => {
    controles.current = c;
    if (!c) setVisivel(false);
  }, []);
  const camada = useMemo<Camada>(() => ({ linhaPronta, definirVisivel: setVisivel, registrar }), [linhaPronta, registrar]);

  // Fora da tela principal, abrir o painel ou uma conversa leva para ela (o link já é tratado lá).
  const irPara = (href: string) => void router.navigate({ href });

  return (
    <Contexto.Provider value={camada}>
      {children}
      {pessoa && (
        <Chamadas
          key={pessoa.id}
          personId={pessoa.id}
          visivel={visivel}
          abrir={() => (controles.current ? controles.current.abrir() : irPara("/?chamadas=1"))}
          fechar={() => (controles.current ? controles.current.fechar() : setVisivel(false))}
          abrirConversa={(chatId) => (controles.current ? controles.current.abrirConversa(chatId) : irPara(`/?conversa=${chatId}`))}
          aoMudarLinha={setLinhaPronta}
        />
      )}
    </Contexto.Provider>
  );
}
