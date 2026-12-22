import { CircleDashed, Search, Target } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getNaoLidas, novidadesDasMissoes } from "../../lib/canais-fns.ts";
import { listMissoes } from "../../lib/missions-fns.ts";
import type { Me } from "../../lib/session-fns.ts";
import { MissionContext, MissionDetail, MissionList } from "../missions/Missions.tsx";
import { DetalheTarefa } from "../tarefas/DetalheTarefa.tsx";
import { TarefasContexto, TarefasNav, TarefasPainel, useContextoTarefas } from "../tarefas/Tarefas.tsx";
import { revisaoSemanal } from "../../lib/revisao-fns.ts";
import { RevisaoNav, RevisaoPainel, type FiltroRevisao } from "../revisao/Revisao.tsx";
import type { VistaTarefas } from "../../lib/tarefas-fns.ts";
import { AvisoConversas, ListaConversas, PainelConversa, useConversas, useSincronizarHistoricoDoWhatsApp } from "../conversas/Conversas.tsx";
import { NoPrismaInfo } from "../prisma/NoPrisma.tsx";
import { novoId } from "../../lib/rascunhos-email.ts";
import { definirPessoaDoAparelho } from "../../lib/whatsapp-aparelho.ts";
import { FalhaAoCarregar } from "../comum/TentarDeNovo.tsx";
import { RascunhosDeEmail } from "../emails/RascunhosDeEmail.tsx";
import { EmailsCentro, EmailsLista, useAvisosDaCaixa, type CentroEmail } from "../emails/CaixaDeEmail.tsx";
import { iniciarAppInstalavel, inscreverEsteAparelho, NotificacoesApp } from "./NotificacoesApp.tsx";
import { configPush } from "../../lib/push-fns.ts";
import { useCamadaChamadas } from "../chamadas/CamadaChamadas.tsx";
import { emailDoAviso } from "../../lib/caixa-fns.ts";
import { ContatoEPrisma } from "../unica/Sugestoes.tsx";
import { acharContato, FiltrosDaCaixa, juntarContatos, ListaUnica, PainelContatoEmail, useAgenda, useCorrespondentes, type FiltroCaixa, type MissaoNaCaixa } from "../unica/CaixaUnica.tsx";
import { eConversaPrivada, grupoDeCadaMissao } from "../../lib/missoes-whatsapp.ts";
import { horaComRascunho, useHorasDosRascunhos } from "../../lib/rascunhos.ts";
import { useSomDasNotificacoes } from "./SomDasNotificacoes.ts";
import { AbrirDadosContexto, PainelDeBusca, PainelDeDados, type PainelAoLado } from "../conversas/DadosDaConversa.tsx";
import { PainelDaPessoa } from "../conversas/PessoaDoGrupo.tsx";
import { DialogoAtalhos } from "../conversas/Atalhos.tsx";
import { ListaDeStatus, ProvedorDeStatus, useStatusDoWhatsApp } from "../conversas/Status.tsx";
import { acaoDoAtalho, vizinhaNaLista, type AcaoDeAtalho } from "../../lib/atalhos.ts";
import { avisarAtalho, ordemDaLista, ouvirAtalho, ouvirEnvioNaConversa } from "../../lib/whatsapp-tela.ts";
import { iconeComBarraAntiga } from "../../lib/tela-iphone.ts";
import { etapaResumo, tituloMissao, type Modulo } from "@omni/core";
import { Carregando } from "../comum/Carregando.tsx";
import { AvisoDeNovidade } from "../comum/AvisoDeNovidade.tsx";
import { NA_CAIXA, Trilho, VIEWS, vistaLiberadaPara, type View } from "./Trilho.tsx";

/**
 * Casca da tela única (protótipo: trilho 64px | lista 340px | conversa | painel 370px).
 * No celular (≤760px) mostra uma coluna por vez e o trilho vira barra inferior.
 * Os módulos entram fase a fase (PLANEJAMENTO.md §8); por enquanto, estados vazios.
 */

export function AppShell({ me }: { me: Me }) {
  // Módulos liberados para a pessoa (Administração → Módulos, 0071).
  const liberado = (m: Modulo) => me.modulos.includes(m);
  const vistaLiberada = (v: View) => vistaLiberadaPara(me, v);
  definirPessoaDoAparelho(me.id);
  useSincronizarHistoricoDoWhatsApp(me.id);
  // Resposta enviada por uma janela avulsa de e-mail: atualiza a caixa aqui.
  useAvisosDaCaixa();
  const [view, setView] = useState<View>("tudo");
  const viewAtual = useRef(view);
  viewAtual.current = view;
  /** Abre a conversa vinda de fora. Quem já está nas Conversas continua nelas; senão, o grupo de uma missão abre a missão. */
  const abrirConversaDeFora = (id: string) => {
    if (viewAtual.current !== "conversas") setDeFora(id);
    setView("conversas");
    setCentroEmail(null);
    setConversaId(id);
  };
  const [contatoUnico, setContatoUnico] = useState<string | null>(null);
  const [notificacoesAbertas, setNotificacoesAbertas] = useState(false);
  const [busca, setBusca] = useState("");
  // Achou o contato pela busca, abriu e mandou a mensagem (11/12/2026): a busca se limpa e a lista
  // volta inteira, com a conversa no alto. A conversa aberta continua aberta.
  useEffect(() => ouvirEnvioNaConversa(() => setBusca("")), []);
  const [missaoId, setMissaoId] = useState<string | null>(null);
  // Missão aberta pela lista "Tudo" (02/12/2026): abre ali mesmo, sem trocar para WhatsApp › Missões.
  // Guarda o item da lista para ele seguir no mesmo lugar depois de lido (como a conversa aberta no
  // filtro "Não lidas" das Conversas).
  const [missaoNaCaixa, setMissaoNaCaixa] = useState<MissaoNaCaixa | null>(null);
  const [conversaId, setConversaId] = useState<string | null>(null);
  // Conversa aberta de fora (aviso, link, ligação), à espera da lista para saber se é o grupo de uma missão.
  const [deFora, setDeFora] = useState<string | null>(null);
  const [centroEmail, setCentroEmail] = useState<CentroEmail | null>(null);
  const qcShell = useQueryClient();
  // "" = a aba padrão da missão (o grupo do WhatsApp; sem grupo, o Resumo).
  const [abaMissao, setAbaMissao] = useState("");
  const [vistaTarefas, setVistaTarefas] = useState<VistaTarefas | null>(null);
  const [tarefaDoAviso, setTarefaDoAviso] = useState<string | null>(null);
  const [filtroRevisao, setFiltroRevisao] = useState<FiltroRevisao>("todas");
  // Dados da conversa/missão (como no WhatsApp Web): abre ao tocar no nome no alto; fecha ao trocar.
  const [painelLado, setPainelLado] = useState<null | PainelAoLado>(null);
  const abrirDados = useCallback((qual: PainelAoLado = "dados") => setPainelLado(qual), []);
  const fecharLado = useCallback(() => setPainelLado(null), []);
  // Links: tarefa (/?task=ID, o formato do Foco, ou /?tarefa=ID), missão (/?missao=ID&aba=interno),
  // conversa (/?conversa=ID) e aba (/?ver=tarefas) — também o que a notificação do celular abre.
  useEffect(() => {
    const abrirPelaUrl = (endereco: string) => {
      const busca = new URL(endereco, window.location.origin).searchParams;
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const tarefa = busca.get("task") ?? busca.get("tarefa");
      const missao = busca.get("missao");
      const conversa = busca.get("conversa");
      const email = busca.get("email");
      if (tarefa && uuid.test(tarefa)) setTarefaDoAviso(tarefa.toLowerCase());
      else if (missao && uuid.test(missao)) abrirMissao(missao.toLowerCase(), busca.get("aba") ?? "");
      else if (conversa && uuid.test(conversa)) abrirConversaDeFora(conversa.toLowerCase());
      else if (email && uuid.test(email)) {
        // Aviso de e-mail novo: abre o e-mail na aba E-mails.
        setView("emails");
        void emailDoAviso({ data: { itemId: email.toLowerCase() } }).then((r) => r && setCentroEmail({ tipo: "ler", id: r.graphId })).catch(() => undefined);
      } else if (busca.has("chamadas")) setView("chamadas");
      else if (VIEWS.some((v) => v.id === busca.get("ver")) && vistaLiberada(busca.get("ver") as View)) setView(busca.get("ver") as View);
      else return;
      window.history.replaceState(null, "", "/");
    };
    abrirPelaUrl(window.location.href);
    // Com o app já aberto, o service worker manda o endereço da notificação tocada.
    const aoMensagemDoSw = (e: MessageEvent) => {
      if (e.data?.tipo === "abrir" && typeof e.data.url === "string") abrirPelaUrl(e.data.url);
    };
    navigator.serviceWorker?.addEventListener("message", aoMensagemDoSw);
    return () => navigator.serviceWorker?.removeEventListener("message", aoMensagemDoSw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Tela única: só as colunas rolam; a página nunca (algo que passe da altura da tela
  // deixava rolar a página inteira e aparecia um espaço vazio embaixo). Sai ao desmontar,
  // para as outras páginas (Administração, termo) rolarem normalmente.
  useEffect(() => {
    document.documentElement.classList.add("tela-unica");
    return () => document.documentElement.classList.remove("tela-unica");
  }, []);
  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[0]!;
  const semAcesso = me.profiles.length === 0;

  // Chamadas e eventos ao vivo ficam na raiz do app (CamadaChamadas): tocam em qualquer tela.
  const camada = useCamadaChamadas();
  useEffect(() => {
    camada.registrar({
      abrir: () => setView("chamadas"),
      fechar: () => setView("tudo"),
      abrirConversa: (chatId) => abrirConversaDeFora(chatId),
    });
    return () => camada.registrar(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Conversar em particular" (mensagem de grupo): abre a conversa com a pessoa.
  useEffect(() => {
    const abrir = (e: Event) => {
      const chatId = (e as CustomEvent<string>).detail;
      if (typeof chatId !== "string") return;
      setView("conversas");
      setCentroEmail(null);
      setConversaId(chatId);
      void qcShell.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    };
    window.addEventListener("omni:abrir-conversa", abrir);
    return () => window.removeEventListener("omni:abrir-conversa", abrir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => camada.definirVisivel(view === "chamadas"), [camada, view]);
  // Atalhos do teclado do WhatsApp Web (Ctrl+/ mostra a lista).
  const campoBusca = useRef<HTMLInputElement>(null);
  const [verAtalhos, setVerAtalhos] = useState(false);
  const atalhoRef = useRef<(acao: AcaoDeAtalho) => void>(() => undefined);
  atalhoRef.current = (acao) => {
    if (acao === "ajuda") return setVerAtalhos(true);
    if (acao === "perfil") return window.location.assign("/conta/whatsapp#perfil");
    if (acao === "pesquisar") return campoBusca.current?.focus();
    if (acao === "nova-conversa" || acao === "novo-grupo") {
      // A barra do WhatsApp (que abre o diálogo) existe na lista das conversas e em Tudo.
      const naBarra = view === "conversas" || view === "tudo";
      if (!naBarra) setView("conversas");
      setTimeout(() => avisarAtalho(acao), naBarra ? 0 : 300);
      return;
    }
    if (acao === "proxima" || acao === "anterior") {
      if (view !== "conversas") return;
      const id = vizinhaNaLista(ordemDaLista.ids, conversaId, acao === "proxima" ? 1 : -1);
      if (id && id !== conversaId) selecionarConversa(id);
      return;
    }
    if (acao === "pesquisar-na-conversa") return conversa || missao ? abrirDados("busca") : undefined;
    // Arquivar, não lida, fixar, emojis e figurinhas: quem está na tela (a conversa aberta) faz.
    avisarAtalho(acao);
  };
  const comWhatsApp = liberado("whatsapp");
  useEffect(() => {
    if (!comWhatsApp) return;
    const tecla = (e: KeyboardEvent) => {
      const acao = acaoDoAtalho({ key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, altGraph: e.getModifierState?.("AltGraph") ?? false });
      if (!acao) return;
      e.preventDefault();
      atalhoRef.current(acao);
    };
    window.addEventListener("keydown", tecla);
    const fora = ouvirAtalho((a) => a === "ajuda" && setVerAtalhos(true));
    return () => {
      window.removeEventListener("keydown", tecla);
      fora();
    };
  }, [comWhatsApp]);
  // Status do WhatsApp: o ponto verde no trilho e o anel verde nas fotos de quem postou.
  const status = useStatusDoWhatsApp(!semAcesso && comWhatsApp);
  // App instalável: service worker e convite de instalação; se o navegador trocar a inscrição, inscreve de novo.
  useEffect(
    () =>
      iniciarAppInstalavel(() => {
        if (Notification.permission !== "granted") return;
        void configPush().then((c) => (c.chavePublica ? inscreverEsteAparelho(c.chavePublica) : undefined)).catch(() => {});
      }),
    [],
  );
  const naoLidas = useQuery({ queryKey: ["nao-lidas"], queryFn: () => getNaoLidas(), enabled: !semAcesso });
  const missoes = useQuery({
    queryKey: ["missoes"],
    queryFn: () => listMissoes(),
    // Também nas Conversas: o grupo de uma missão abre a missão inteira (abaixo).
    enabled: (view === "missoes" || view === "conversas") && !semAcesso && liberado("missoes"),
    refetchInterval: 60_000,
  });
  const naTudo = view === "tudo" && !semAcesso;
  const missoesTudo = useQuery({ queryKey: ["missoes"], queryFn: () => listMissoes(), enabled: naTudo && liberado("missoes"), staleTime: 60_000 });
  // Sempre ligada (com o módulo): a contagem de não lidas vai para o título da aba (como no WhatsApp Web).
  const conversas = useConversas(!semAcesso && liberado("whatsapp"));
  useNaoLidasNoTitulo(conversas.data);
  // Missões dentro do WhatsApp (30/11/2026): o grupo de cada missão (0093) e, fora deles, as conversas.
  const comMissoes = !semAcesso && liberado("missoes");
  const gruposDasMissoes = useMemo(() => grupoDeCadaMissao(comMissoes ? (conversas.data ?? []) : []), [conversas.data, comMissoes]);
  // O grupo com rascunho ou com mensagem saindo pelo Omni sobe a missão na hora, como as conversas.
  const horasDosRascunhos = useHorasDosRascunhos();
  // As missões que a lista mostra (as ativas): o grupo de uma missão fora dela (encerrada no filtroAPP)
  // fica como conversa em "Tudo" — antes não era conversa nem missão e sumia (22/12/2026).
  const missoesListadas = useMemo(
    () => (missoesTudo.isPending ? null : new Set((missoesTudo.data ?? []).map((m) => m.id))),
    [missoesTudo.isPending, missoesTudo.data],
  );
  const conversasPrivadas = useMemo(
    () => (comMissoes ? conversas.data?.filter((c) => eConversaPrivada(c, missoesListadas)) : conversas.data),
    [conversas.data, comMissoes, missoesListadas],
  );
  const correspondentes = useCorrespondentes(naTudo || (view === "conversas" && !semAcesso));
  const agenda = useAgenda(conversasPrivadas, correspondentes.data, (naTudo || view === "conversas") && !semAcesso);
  // Só recalcula quando os dados mudam: a lista inteira não se redesenha a cada clique.
  // Os grupos das missões entram em "Tudo" como a missão (abaixo), não como contato.
  const contatosUnicos = useMemo(
    () => juntarContatos(conversasPrivadas ?? [], correspondentes.data ?? [], agenda.data ?? []),
    [conversasPrivadas, correspondentes.data, agenda.data],
  );
  const selecionarContato = useCallback((chave: string) => {
    setCentroEmail(null);
    setMissaoNaCaixa(null);
    setContatoUnico(chave);
  }, []);
  // Escolhida na lista (ou pelos atalhos): abre a conversa ali mesmo, também a do grupo de uma missão.
  const selecionarConversa = useCallback((id: string) => {
    setCentroEmail(null);
    setConversaId(id);
  }, []);
  const unico = naTudo ? acharContato(contatosUnicos, contatoUnico) : null;
  const conversaAberta =
    view === "conversas" ? (conversas.data?.find((c) => c.id === conversaId) ?? null) : naTudo ? (unico?.conversa ?? null) : null;
  // O grupo de uma missão aberto nas Conversas (01/12/2026) mostra a missão inteira, como em Missões
  // (WhatsApp, Resumo, Tudo, Interno… conforme as permissões), sem sair das Conversas. Quem vê o grupo
  // pelo próprio número, mas não a missão, fica com a conversa.
  const missaoDoGrupo =
    view === "conversas" && comMissoes && conversaAberta?.missoes.length
      ? (conversaAberta.missoes.map((x) => missoes.data?.find((m) => m.id === x.id)).find(Boolean) ?? null)
      : null;
  const missao =
    view === "missoes"
      ? (missoes.data?.find((m) => m.id === missaoId) ?? null)
      : naTudo && missaoNaCaixa
        ? (missoesTudo.data?.find((m) => m.id === missaoNaCaixa.missao.id) ?? missaoNaCaixa.missao)
        : missaoDoGrupo;
  const conversa = missaoDoGrupo ? null : conversaAberta;
  // A conversa aberta, com os e-mails do mesmo contato (agenda da empresa) na linha do tempo.
  const contatoDaConversa = conversa ? contatosUnicos.find((c) => c.conversa?.id === conversa.id) : undefined;
  // Missões com novidade na lista "Tudo", pela última mensagem de pessoa (a IA não faz subir).
  const novidades = useQuery({ queryKey: ["nao-lidas", "caixa"], queryFn: () => novidadesDasMissoes(), enabled: naTudo, refetchInterval: 60_000 });
  // Em "Tudo", cada missão é um item só: o grupo do WhatsApp dela e o Interno/Gerencial com novidade,
  // pelo que for mais recente (e abre onde está a novidade). A missão aberta fica na lista mesmo
  // depois de lida, no lugar em que estava, até ser fechada.
  const missoesComNovidade: MissaoNaCaixa[] = naTudo
    ? (missoesTudo.data ?? []).flatMap((missao) => {
        const n = novidades.data?.find((x) => x.missionId === missao.id);
        const conversa = gruposDasMissoes.get(missao.id);
        // Grupo arquivado (botão direito, como nas conversas): sai de Tudo até chegar mensagem nova;
        // a missão fica se o Interno/Gerencial tiver novidade.
        const g = conversa && !conversa.concluida ? conversa : undefined;
        const grupoEm = g ? horaComRascunho(g.ultimaEm, horasDosRascunhos[g.id]) || null : null;
        if (!n && !grupoEm) return missaoNaCaixa?.missao.id === missao.id ? [{ ...missaoNaCaixa, missao, conversa, dePessoas: 0, daIa: 0 }] : [];
        const naoLidasGrupo = g ? (g.naoLidas > 0 ? g.naoLidas : g.marcadaNaoLida ? 1 : 0) : 0;
        const grupoMaisNovo = Boolean(grupoEm) && (!n?.ultimaDePessoaEm || grupoEm! > n.ultimaDePessoaEm);
        return [
          {
            missao,
            dePessoas: (n?.dePessoas ?? 0) + naoLidasGrupo,
            daIa: n?.daIa ?? 0,
            ultimaEm: grupoMaisNovo ? grupoEm : (n?.ultimaDePessoaEm ?? null),
            previa: grupoMaisNovo ? g!.previa : (n?.previa ?? null),
            grupo: Boolean(conversa),
            conversa,
            aba: grupoMaisNovo || !n ? "" : "interno",
          },
        ];
      })
    : [];
  const tarefas = useContextoTarefas((view === "tarefas" || naTudo || tarefaDoAviso !== null) && !semAcesso && liberado("tarefas"));
  const veGestao = me.profiles.includes("gerente") || me.profiles.includes("diretoria");
  const revisao = useQuery({ queryKey: ["revisao"], queryFn: () => revisaoSemanal(), enabled: view === "revisao" && veGestao, refetchInterval: 5 * 60_000 });
  const revisaoDados = view === "revisao" && veGestao ? revisao.data : undefined;
  const abrirMissao = (id: string, aba = "") => {
    setView("missoes");
    setMissaoNaCaixa(null);
    setMissaoId(id);
    setAbaMissao(aba);
    setBusca("");
  };
  // Tocar numa missão em "Tudo" abre a missão ali mesmo: o filtro continua em Tudo.
  const abrirMissaoNaCaixa = (id: string, aba: string) => {
    // Fora da lista (grupo arquivado, aberto pela favorita): abre do mesmo jeito.
    const fora = missoesTudo.data?.find((m) => m.id === id);
    const item = missoesComNovidade.find((m) => m.missao.id === id) ?? (fora ? { missao: fora, dePessoas: 0, daIa: 0, ultimaEm: null, previa: null, grupo: true, conversa: gruposDasMissoes.get(id), aba } : null);
    if (!item) return;
    setCentroEmail(null);
    setContatoUnico(null);
    setAbaMissao(aba);
    setMissaoNaCaixa(item);
  };
  // Em Tudo, abrir uma conversa pelo id (nova conversa, novo grupo, mensagem favorita): o grupo de
  // uma missão abre a missão ali mesmo; o resto, o contato (a chave "w:" acha a conversa, também
  // quando ela ainda vai chegar na lista).
  const abrirConversaNaCaixa = (chatId: string) => {
    const m = comMissoes ? conversas.data?.find((c) => c.id === chatId)?.missoes.find((x) => missoesTudo.data?.some((y) => y.id === x.id)) : undefined;
    if (m) return abrirMissaoNaCaixa(m.id, "whatsapp");
    selecionarContato(`w:${chatId}`);
  };
  // O grupo de uma missão aberto de fora (aviso, link, ligação) por quem não está nas Conversas: abre
  // a missão, no grupo. Nas Conversas (clicar na lista, arquivar e abrir a próxima, atalhos, a lista se
  // atualizar), a conversa abre ali mesmo e o app nunca troca de aba sozinho (01/12/2026).
  useEffect(() => {
    if (!deFora || !conversas.data || (comMissoes && missoes.isPending)) return;
    setDeFora(null);
    // Só uma missão da lista: o grupo de uma missão encerrada fica na conversa (abrir a missão não abria nada).
    const m = comMissoes ? conversas.data.find((c) => c.id === deFora)?.missoes.find((x) => missoes.data?.some((y) => y.id === x.id)) : undefined;
    if (m) abrirMissao(m.id, "whatsapp");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deFora, conversas.data, comMissoes, missoes.isPending, missoes.data]);
  const tarefasCtx = view === "tarefas" && !semAcesso ? tarefas.data : undefined;
  // No celular, a lista some quando algo está aberto no centro.
  const centroAberto =
    Boolean(missao) ||
    Boolean(conversa) ||
    (Boolean(tarefasCtx) && vistaTarefas !== null) ||
    Boolean(revisaoDados) ||
    ((view === "emails" || view === "tudo") && centroEmail !== null) ||
    Boolean(unico);
  useEffect(() => setPainelLado(null), [view, conversaId, missaoId, contatoUnico, missaoNaCaixa?.missao.id]);
  const escreverEmail = (para: string) => setCentroEmail({ tipo: "escrever", rascunho: { id: novoId(), para, cc: "", cco: "", assunto: "", texto: "" } });
  const trocarView = (v: View) => {
    setView(v);
    setMissaoId(null);
    setMissaoNaCaixa(null);
    setConversaId(null);
    setContatoUnico(null);
    setCentroEmail(null);
    setVistaTarefas(null);
    setBusca("");
  };

  // Pesquisa: na conversa aberta (na missão, no grupo dela).
  const conversaDaBusca = painelLado === "busca" ? (missao ? (gruposDasMissoes.get(missao.id) ?? null) : conversa) : null;
  // Som de notificação (WhatsApp, e-mail novo e sino), com a conversa aberta como já lida.
  useSomDasNotificacoes(conversas.data, conversa?.id ?? (missao ? (gruposDasMissoes.get(missao.id)?.id ?? null) : null), !semAcesso);
  // Quem escreveu no grupo (tocar no nome ou na foto na conversa).
  const pessoaDoLado = painelLado && typeof painelLado === "object" && (missao || conversa) ? painelLado.pessoa : null;
  const temDados = (painelLado === "dados" && Boolean(missao || conversa || unico)) || Boolean(conversaDaBusca) || Boolean(pessoaDoLado);
  // relative + overflow-hidden: nada posicionado lá dentro (ex.: rótulo sr-only no fim de um
  // painel comprido) pode aumentar a página e criar uma rolagem da página inteira.
  return (
    // Fixa na janela inteira (no app instalado do iPhone, 100dvh vinha mais curto que a tela e sobrava
    // uma faixa embaixo), com as áreas seguras: o relógio em cima (faixa verde) e as laterais deitado.
    <AbrirDadosContexto.Provider value={missao || conversa || unico ? abrirDados : null}>
    <ProvedorDeStatus dados={status.data?.contatos}>
    <div
      className={`fixed inset-0 grid overflow-hidden bg-floresta pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] grid-cols-[minmax(0,1fr)] grid-rows-[1fr_auto] md:grid-cols-[64px_340px_minmax(0,1fr)] md:grid-rows-1 ${
        // A 4ª coluna só com o contexto das tarefas, a revisão (tabela larga) ou os dados abertos.
        tarefasCtx || revisaoDados || temDados ? "xl:grid-cols-[64px_340px_minmax(0,1fr)_370px]" : "xl:grid-cols-[64px_340px_minmax(0,1fr)]"
      }`}
    >
      <AvisoIconeAntigo />
      {verAtalhos && <DialogoAtalhos fechar={() => setVerAtalhos(false)} />}
      <Trilho
        me={me}
        ativa={view}
        onVista={(v) => trocarView(v === "tudo" && NA_CAIXA.includes(view) && view !== "tudo" ? view : v)}
        onAbrirTarefa={setTarefaDoAviso}
        onAbrirMissao={(id) => abrirMissao(id, "interno")}
        onNotificacoes={() => setNotificacoesAbertas(true)}
      />

      {/* Lista */}
      <aside
        aria-label={current.label}
        className={`${centroAberto ? "hidden md:flex" : "flex"} min-h-0 flex-col border-linha bg-superficie md:border-r`}
      >
        <header className="px-4 pb-3 pt-4">
          <h1 className="text-xl font-semibold">{NA_CAIXA.includes(view) ? "Caixa" : current.label}</h1>
          {NA_CAIXA.includes(view) && !semAcesso && (
            <FiltrosDaCaixa
              // As missões ficam dentro do WhatsApp (subaba "Missões").
              atual={(view === "missoes" ? "conversas" : view) as FiltroCaixa}
              onFiltro={(f) => trocarView(f === "conversas" && !vistaLiberada("conversas") ? "missoes" : f)}
              visiveis={
                [...NA_CAIXA.filter((v) => v !== "missoes" && vistaLiberada(v)), ...(!vistaLiberada("conversas") && vistaLiberada("missoes") ? ["conversas" as const] : [])] as FiltroCaixa[]
              }
            />
          )}
          {(view === "conversas" || view === "missoes") && !semAcesso && vistaLiberada("conversas") && vistaLiberada("missoes") && (
            <AbasDoWhatsApp
              atual={view}
              onAba={(v) => trocarView(v)}
              conversas={(conversas.data ?? []).filter((c) => !c.concluida && (c.naoLidas > 0 || c.marcadaNaoLida)).length}
              missoes={
                new Set([
                  ...[...gruposDasMissoes.entries()].filter(([, c]) => c.naoLidas > 0 || c.marcadaNaoLida).map(([id]) => id),
                  ...Object.entries(naoLidas.data ?? {}).filter(([, n]) => n.interno + n.gerencial > 0).map(([id]) => id),
                ]).size
              }
            />
          )}
          {view !== "revisao" && view !== "status" && (
          <label className="mt-3 flex items-center gap-2 rounded-md bg-superficie-2 px-3 py-2 text-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-azul focus-within:outline-solid">
            <Search size={16} aria-hidden />
            <input
              ref={campoBusca}
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={
                view === "missoes" ? "Buscar missão ou cliente…" : view === "tarefas" ? "Buscar projeto…" : view === "emails" ? "Buscar nos e-mails desta pasta…" : view === "tudo" ? "Buscar pessoa, e-mail, telefone…" : "Buscar cliente, missão, e-mail…"
              }
              aria-label="Buscar"
              className="w-full bg-transparent text-ink outline-none placeholder:text-muted"
            />
          </label>
          )}
        </header>
        {(naTudo || view === "emails") && !semAcesso && liberado("emails") && (
          <RascunhosDeEmail
            aberto={centroEmail?.tipo === "escrever" ? (centroEmail.rascunho.id ?? null) : null}
            onAbrir={(rascunho) => setCentroEmail({ tipo: "escrever", rascunho })}
          />
        )}
        {view === "status" && !semAcesso ? (
          <ListaDeStatus />
        ) : naTudo ? (
          <ListaUnica
            contatos={contatosUnicos}
            carregando={conversas.isPending || correspondentes.isPending}
            falha={conversas.isError ? conversas : correspondentes.isError ? correspondentes : null}
            selecionado={unico?.chave ?? null}
            onSelecionar={selecionarContato}
            busca={busca}
            missoesComNovidade={missoesComNovidade}
            missaoSelecionada={missao?.id ?? null}
            onAbrirMissao={abrirMissaoNaCaixa}
            tarefas={tarefas.data ? { minhas: tarefas.data.minhas, atrasadas: tarefas.data.atrasadas } : null}
            onAbrirTarefas={() => trocarView("tarefas")}
            comWhatsApp={liberado("whatsapp")}
            conversas={conversas.data ?? []}
            onAbrirConversa={abrirConversaNaCaixa}
          />
        ) : view === "emails" && !semAcesso ? (
          <EmailsLista
            busca={busca}
            selecionado={centroEmail?.tipo === "ler" ? centroEmail.id : null}
            onSelecionar={(id, o) => setCentroEmail({ tipo: "ler", id, lixeira: o?.lixeira })}
            onEscrever={() => setCentroEmail({ tipo: "escrever", rascunho: { id: novoId(), para: "", cc: "", cco: "", assunto: "", texto: "" } })}
          />
        ) : revisaoDados ? (
          <RevisaoNav dados={revisaoDados} filtro={filtroRevisao} onFiltro={setFiltroRevisao} />
        ) : view === "revisao" && veGestao && revisao.isError ? (
          <FalhaAoCarregar mensagem="Não foi possível carregar a revisão." consulta={revisao} className="px-6 py-10" />
        ) : view === "revisao" && veGestao ? (
          <p className="px-6 py-10 text-center text-muted">Montando a revisão…</p>
        ) : tarefasCtx ? (
          <TarefasNav ctx={tarefasCtx} vista={vistaTarefas} onVista={setVistaTarefas} busca={busca} />
        ) : view === "tarefas" && !semAcesso && tarefas.isError ? (
          <FalhaAoCarregar mensagem="Não foi possível carregar as tarefas." consulta={tarefas} className="px-6 py-10" />
        ) : view === "tarefas" && !semAcesso ? (
          <Carregando rotulo="Carregando tarefas" className="px-6 py-10" />
        ) : view === "missoes" && !semAcesso && missoes.data ? (
          <MissionList
            missoes={missoes.data}
            selecionada={missaoId}
            onSelecionar={(id) => {
              setAbaMissao("");
              setMissaoId(id);
            }}
            busca={busca}
            naoLidas={naoLidas.data ?? {}}
            grupos={gruposDasMissoes}
          />
        ) : view === "missoes" && !semAcesso && missoes.isError ? (
          <FalhaAoCarregar mensagem="Não foi possível carregar as missões." consulta={missoes} className="px-6 py-10" />
        ) : view === "missoes" && !semAcesso ? (
          <Carregando rotulo="Carregando missões" className="px-6 py-10" />
        ) : view === "conversas" && !semAcesso && conversas.data ? (
          // Conversas mostra tudo, inclusive os grupos das missões; "Missões" é só um filtro.
          <ListaConversas
            conversas={conversas.data}
            selecionada={conversaId}
            onSelecionar={selecionarConversa}
            busca={busca}
          />
        ) : view === "conversas" && !semAcesso && conversas.isError ? (
          <FalhaAoCarregar mensagem="Não foi possível carregar as conversas." consulta={conversas} className="px-6 py-10" />
        ) : view === "conversas" && !semAcesso ? (
          <Carregando rotulo="Carregando conversas" className="px-6 py-10" />
        ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center text-muted">
          {semAcesso ? (
            <p>
              Seu acesso ainda não foi liberado.
              <br />A diretoria define o seu perfil no Omni.
            </p>
          ) : (
            <>
              <current.icon size={32} strokeWidth={1.6} aria-hidden />
              <p>{current.empty}</p>
            </>
          )}
        </div>
        )}
      </aside>

      {/* Conversa */}
      {revisaoDados ? (
        // A revisão usa também a coluna do contexto (tabela larga).
        <main className="flex min-h-0 flex-col bg-fundo xl:col-span-2">
          <RevisaoPainel dados={revisaoDados} filtro={filtroRevisao} onFiltro={setFiltroRevisao} onAbrirMissao={abrirMissao} />
        </main>
      ) : tarefasCtx ? (
        <main className={`${vistaTarefas ? "flex" : "hidden md:flex"} min-h-0 flex-col bg-fundo`}>
          <TarefasPainel
            ctx={tarefasCtx}
            vista={vistaTarefas ?? { tipo: "minhas" }}
            meuId={me.id}
            onVoltar={() => setVistaTarefas(null)}
          />
        </main>
      ) : (view === "emails" || view === "tudo" || (view === "conversas" && conversa)) && centroEmail ? (
        <main className="flex min-h-0 flex-col bg-fundo">
          <EmailsCentro
            estado={centroEmail}
            onFechar={() => setCentroEmail(null)}
            onEscrever={(rascunho) => setCentroEmail({ tipo: "escrever", rascunho })}
            onAbrirMissao={(id) => abrirMissao(id, "emails")}
            sugestoes={[]}
            voltarSempre={view === "tudo" || view === "conversas"}
          />
        </main>
      ) : conversa ? (
        <main className="flex min-h-0 flex-col bg-fundo">
          <PainelConversa
            key={conversa.id}
            conversa={conversa}
            contato={
              contatoDaConversa
                ? {
                    id: contatoDaConversa.contatoId,
                    enderecos: contatoDaConversa.enderecos,
                    onAbrirEmail: (id) => setCentroEmail({ tipo: "ler", id }),
                    onEscreverEmail: escreverEmail,
                  }
                : undefined
            }
            onVoltar={() => {
              setConversaId(null);
              setContatoUnico(null);
            }}
            onConcluida={() => {
              // Celular: volta para a lista. Tela larga: abre a próxima conversa aberta.
              const lista = (conversas.data ?? []).filter((c) => !c.concluida && c.id !== conversa.id);
              const atual = (conversas.data ?? []).findIndex((c) => c.id === conversa.id);
              const proxima = lista.find((c) => (conversas.data ?? []).indexOf(c) > atual) ?? lista[0];
              if (view === "tudo") setContatoUnico(null);
              else setConversaId(window.innerWidth >= 768 ? (proxima?.id ?? null) : null);
            }}
          />
        </main>
      ) : unico ? (
        <main className="flex min-h-0 flex-col bg-fundo">
          <PainelContatoEmail
            key={unico.chave}
            contato={unico}
            onVoltar={() => setContatoUnico(null)}
            onAbrirEmail={(id) => setCentroEmail({ tipo: "ler", id })}
            onEscreverEmail={escreverEmail}
          />
        </main>
      ) : missao ? (
        <main className="flex min-h-0 flex-col bg-fundo">
          <MissionDetail
            key={`${missao.id}-${missaoDoGrupo ? "conversas" : abaMissao}`}
            abaInicial={missaoDoGrupo ? "whatsapp" : abaMissao}
            missao={missao}
            onVoltar={() => (missaoDoGrupo ? setConversaId(null) : naTudo ? setMissaoNaCaixa(null) : setMissaoId(null))}
            meuId={me.id}
            souDiretoria={me.profiles.includes("diretoria")}
          />
        </main>
      ) : (
        <main className="hidden min-h-0 flex-col items-center justify-center gap-2 bg-fundo text-muted md:flex">
          {view === "status" ? (
            <>
              <CircleDashed size={36} strokeWidth={1.4} aria-hidden />
              <p>Toque num contato para ver o status.</p>
            </>
          ) : (
            <>
              <Target size={36} strokeWidth={1.4} aria-hidden />
              <p>Escolha uma conversa ou missão.</p>
            </>
          )}
        </main>
      )}

      {(view === "conversas" || view === "tudo") && <AvisoConversas />}
      {!semAcesso && <AvisoDeNovidade />}
      {notificacoesAbertas && <NotificacoesApp fechar={() => setNotificacoesAbertas(false)} />}

      {tarefaDoAviso && tarefas.data && (
        <DetalheTarefa id={tarefaDoAviso} ctx={tarefas.data} meuId={me.id} onFechar={() => setTarefaDoAviso(null)} />
      )}

      {/* Coluna da direita: o contexto das tarefas, ou os dados da conversa/missão quando abertos
          (como no WhatsApp Web; fora da tela larga, por cima da conversa). A revisão usa este espaço. */}
      {!revisaoDados && tarefasCtx ? (
        <aside aria-label="Contexto" className="hidden border-l border-linha bg-superficie xl:block">
          <TarefasContexto ctx={tarefasCtx} vista={vistaTarefas ?? { tipo: "minhas" }} />
        </aside>
      ) : !revisaoDados && temDados ? (
        <aside
          aria-label="Dados"
          className="fixed inset-0 z-40 flex flex-col border-linha bg-superficie pt-[env(safe-area-inset-top)] sm:left-auto sm:w-[400px] sm:border-l sm:shadow-xl xl:static xl:z-auto xl:w-auto xl:pt-0 xl:shadow-none"
        >
          {pessoaDoLado ? (
            <PainelDaPessoa key={pessoaDoLado.jid} pessoa={pessoaDoLado} onFechar={fecharLado} />
          ) : conversaDaBusca ? (
            <PainelDeBusca key={conversaDaBusca.id} conversa={conversaDaBusca} onFechar={fecharLado} />
          ) : missao ? (
            <PainelDeDados
              titulo="Dados da missão"
              conversa={gruposDasMissoes.get(missao.id) ?? null}
              cabecalho={{ nome: tituloMissao(missao.code, missao.clientName), subtitulo: etapaResumo(missao.stage) }}
              extra={<MissionContext missao={missao} />}
              onFechar={fecharLado}
            />
          ) : conversa ? (
            <PainelDeDados
              titulo={conversa.grupo ? "Dados do grupo" : "Dados do contato"}
              conversa={conversa}
              extra={
                !conversa.grupo && conversa.telefone ? (
                  <div className="space-y-3 p-4">
                    {contatoDaConversa?.contatoId && contatoDaConversa.nome !== conversa.nome && <p className="font-medium">{contatoDaConversa.nome}</p>}
                    {contatoDaConversa?.empresa && <p className="text-sm text-muted">{contatoDaConversa.empresa}</p>}
                    {contatoDaConversa && contatoDaConversa.enderecos.length > 0 && (
                      <ul className="space-y-0.5 text-sm">
                        {contatoDaConversa.enderecos.map((e) => (
                          <li key={e} className="truncate text-muted">
                            {e}
                          </li>
                        ))}
                      </ul>
                    )}
                    {contatoDaConversa && <ContatoEPrisma contato={contatoDaConversa} />}
                    <NoPrismaInfo telefone={conversa.telefone} email={contatoDaConversa?.enderecos[0] ?? null} />
                  </div>
                ) : null
              }
              onFechar={fecharLado}
            />
          ) : unico ? (
            <PainelDeDados
              titulo="Dados do contato"
              cabecalho={{ nome: unico.nome, subtitulo: unico.empresa ?? unico.enderecos[0] ?? null }}
              extra={
                <div className="space-y-3 p-4">
                  <ContatoEPrisma contato={unico} />
                  <NoPrismaInfo email={unico.enderecos[0] ?? null} telefone={unico.telefones[0] ?? null} />
                </div>
              }
              onFechar={fecharLado}
            />
          ) : null}
        </aside>
      ) : null}
    </div>
    </ProvedorDeStatus>
    </AbrirDadosContexto.Provider>
  );
}

/**
 * "(3) Omni" no título da aba, como o WhatsApp Web: quantas conversas têm mensagem não lida
 * (sem as arquivadas). O título de cada tela muda na navegação; o prefixo volta sozinho. No app
 * instalado, o número também aparece no ícone (Badging API, onde houver).
 */
function useNaoLidasNoTitulo(conversas: { naoLidas: number; marcadaNaoLida: boolean; concluida: boolean }[] | undefined) {
  const n = (conversas ?? []).filter((c) => !c.concluida && (c.naoLidas > 0 || c.marcadaNaoLida)).length;
  useEffect(() => {
    const aplicar = () => {
      const base = document.title.replace(/^\(\d+\+?\)\s*/, "");
      const novo = n > 0 ? `(${n > 99 ? "99+" : n}) ${base}` : base;
      if (document.title !== novo) document.title = novo;
    };
    aplicar();
    const titulo = document.querySelector("title");
    const mo = titulo ? new MutationObserver(aplicar) : null;
    if (titulo) mo!.observe(titulo, { childList: true, characterData: true, subtree: true });
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => undefined);
    return () => mo?.disconnect();
  }, [n]);
}

/** Dentro do WhatsApp: as conversas e as missões (cada missão com o grupo dela), com quantas têm novidade. */
function AbasDoWhatsApp({ atual, onAba, conversas, missoes }: { atual: View; onAba: (v: "conversas" | "missoes") => void; conversas: number; missoes: number }) {
  const abas = [
    { id: "conversas" as const, rotulo: "Conversas", n: conversas },
    { id: "missoes" as const, rotulo: "Missões", n: missoes },
  ];
  return (
    <div role="tablist" aria-label="Conversas e missões" className="mt-2 flex gap-4 border-b border-linha">
      {abas.map((a) => (
        <button
          key={a.id}
          type="button"
          role="tab"
          aria-selected={atual === a.id}
          onClick={() => onAba(a.id)}
          className={`-mb-px flex items-center gap-1.5 border-b-2 px-1 pb-1.5 text-sm font-medium ${
            atual === a.id ? "border-floresta text-floresta-texto" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {a.rotulo}
          {a.n > 0 && (
            <span className="min-w-5 rounded-full bg-contador px-1.5 text-center text-xs font-semibold leading-5 text-contador-texto" aria-label={`${a.n} com novidade`}>
              {a.n > 99 ? "99+" : a.n}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * Ícone do iPhone instalado com a barra de status translúcida antiga: a tela fica por baixo do relógio
 * e cortada embaixo, e só reinstalar o ícone resolve (ele guarda o estilo de quando foi instalado).
 */
function AvisoIconeAntigo() {
  const [mostrar, setMostrar] = useState(false);
  useEffect(() => {
    let fechado = false;
    try {
      fechado = sessionStorage.getItem("omni-aviso-icone") === "fechado";
    } catch {
      // sem armazenamento: o aviso volta a cada abertura
    }
    if (!fechado && iconeComBarraAntiga()) setMostrar(true);
  }, []);
  if (!mostrar) return null;
  return (
    <div role="alert" className="absolute inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 rounded-lg bg-amber-100 p-3 text-sm text-amber-950 shadow-lg">
      <p className="font-semibold">Reinstale o Omni na Tela de Início</p>
      <p className="mt-1">
        Este ícone foi instalado com uma configuração antiga, e a tela fica cortada. Apague o ícone do Omni e, no Safari, toque em <b>Compartilhar</b> →{" "}
        <b>Adicionar à Tela de Início</b>. Depois, reative as notificações.
      </p>
      <button
        type="button"
        onClick={() => {
          setMostrar(false);
          try {
            sessionStorage.setItem("omni-aviso-icone", "fechado");
          } catch {
            // sem armazenamento: só nesta tela
          }
        }}
        className="mt-2 font-medium underline"
      >
        Fechar
      </button>
    </div>
  );
}

