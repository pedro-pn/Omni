import { dddDoTelefone, formatarTelefone, semFormatacao } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  AlertCircle,
  Check,
  Ban,
  CheckCheck,
  Clock,
  Forward,
  Pin,
  PinOff,
  Star,
  Heart,
  HeartOff,
  Keyboard,
  Bell,
  BellOff,
  Trash2,
  Tag,
  UserPlus,
  Download,
  FileText,
  Image,
  Lightbulb,
  Link2,
  Mail,
  MessageSquarePlus,
  Mic,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  QrCode,
  Search,
  Smartphone,
  UserRound,
  Users,
  Video,
  X,
  User,
  LoaderCircle,
} from "lucide-react";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  concluirConversa,
  renomearContato,
  marcarConversaLida,
  conversasDaMissao,
  ligarConversaMissao,
  listarConversas,
  mensagensDaConversa,
  recusarSugestaoMissao,
  type ConversaResumo,
  type MensagemWhatsApp,
} from "../../lib/conversas-fns.ts";
import { listMissoes } from "../../lib/missions-fns.ts";
import { abrirConversaNova, contatosDoWhatsApp, telefoneComDdi } from "../../lib/whatsapp-aparelho-fns.ts";
import { contatoBate, contatosParaABusca, semAcento } from "../../lib/contatos-whatsapp.ts";
import { PreviaDaConversa, usePresencaDoAlto, usePresencaNaConversa } from "./Presenca.tsx";
import { comRascunhosNoLugar, useHorasDosRascunhos } from "../../lib/rascunhos.ts";
import { nomeDaImagem, pedirEdicaoDaImagem } from "../../lib/editar-imagem.ts";
import { anexosEsperando, avisarAtalho, irDepoisDeAbrir, irParaFeito, irParaPendente, ordemDaLista, ouvirAnexos, ouvirAtalho, respostaPendente } from "../../lib/whatsapp-tela.ts";
import { LinhaQueRecebeArquivos, soltarSoNasLinhas } from "./SoltarNaLista.tsx";
import { AudioComVelocidade, CartaoDeContato, Enquete, Gif, Localizacao, SomDaFigurinha, VisualizacaoUnica } from "./MidiaEspecial.tsx";
import { OpcoesDeEmpresa, RodapeDeEmpresa, TituloDeEmpresa } from "./OpcoesDeEmpresa.tsx";
import { AvisoDaMetaAi, FontesDaMetaAi } from "./RespostaDaMetaAi.tsx";
import { AvisoDeBloqueio, DialogoSilenciar, silenciadaAgora, useApagarConversa, useBloquearContato } from "./ControleDaConversa.tsx";
import { DialogoEtiquetas, EtiquetasNaLinha, useContaComercial } from "./Comercial.tsx";
import { AnelDeStatus, useStatusDaConversa } from "./Status.tsx";
import { FiguraLottie } from "./FiguraLottie.tsx";
import { FalhaAoBaixar } from "./FalhaAoBaixar.tsx";
import { baixarMidia, useEstadoDoDownload } from "../../lib/baixar-midia.ts";
import { corDaEtiqueta } from "../../lib/comercial.ts";
import { CaixaDeEscrever, useSoltarNaConversa, type AnexarNaCaixa } from "./CaixaDeEscrever.tsx";
import { CLASSE_DO_FUNDO, EscolherFundo, estiloDoFundo, useFundoDaConversa } from "./FundoConversa.tsx";
import {
  mensagensDoAparelho,
  pessoaDoAparelho,
  sincronizarHistorico,
  useProgressoDoHistorico,
} from "../../lib/whatsapp-aparelho.ts";
import {
  conectarMeuWhatsApp,
  type MeuWhatsApp,
} from "../../lib/meu-whatsapp-fns.ts";
import { reconectando } from "../../lib/whatsapp-conexao.ts";
import { useMeuWhatsApp } from "./useMeuWhatsApp.ts";
import {
  AbasOrganizacao,
  filtrarPorAba,
  MenuOrganizar,
  useAbaOrganizacao,
  useOrganizacao,
} from "../organizacao/Organizacao.tsx";
import { abrirChamada } from "../chamadas/Chamadas.tsx";
import { ItemDeLigacao } from "../chamadas/ItemDeLigacao.tsx";
import { ligacoesDaConversa } from "../../lib/chamadas-fns.ts";
import { ResumoChamada } from "../chamadas/ResumoChamada.tsx";
import { FalhaAoCarregar, TentarDeNovo } from "../comum/TentarDeNovo.tsx";
import { emailsDoContato, type EmailDoContato } from "../../lib/unica-fns.ts";
import { CartaoEmail } from "../unica/CartaoEmail.tsx";
import { acaoLida, BotaoLida, useDeslizarLados, useMenuDeContexto, type AcaoDeslize, type ItemDeMenu } from "../comum/MarcarLida.tsx";
import { AvisoNaoLidas, SetaParaBaixo, useRolagemDoChat } from "../comum/RolagemDoChat.tsx";
import { VincularContato } from "../unica/Vincular.tsx";
import { ImagemComPrevia } from "../comum/ImagemComPrevia.tsx";
import { NovoGrupo, useAbrirDados } from "./DadosDaConversa.tsx";
import { PreviaDoLink, primeiroLink, TextoComLinks } from "./Links.tsx";
import { horaSP, quandoCurto, separadorDoDia } from "../../lib/datas-sp.ts";
import { blocosDaConversa } from "../../lib/sequencias.ts";
import { copiaMelhor } from "../../lib/missoes-whatsapp.ts";
import { favoritarConversa, fixarConversa, mensagensFavoritas, salvarContatoWhatsApp } from "../../lib/whatsapp-acoes-fns.ts";
import { corDoAutor, FotoDoAutor } from "./AutorDoGrupo.tsx";
import { BotaoDoTopo, TopoClicavel } from "../comum/TopoClicavel.tsx";
import { JID_DE_PESSOA, telefoneDoJid } from "../../lib/nomes-whatsapp.ts";
import { ATRIBUTO_SELECIONAVEL, useArrastarParaSelecionar } from "./ArrastarParaSelecionar.ts";
import {
  BarraDeFixadas,
  BarraDeSelecao,
  CitacaoNoBalao,
  DialogoEncaminhar,
  MenuDaMensagem,
  ProvedorDeAcoes,
  ReacoesDoBalao,
  useAcoes,
  useDetalhesDaConversa,
} from "./AcoesDaMensagem.tsx";
import { useListaProgressiva } from "../comum/ListaProgressiva.tsx";
import { Carregando } from "../comum/Carregando.tsx";
import { Avatar, fotoDoContato } from "./Avatar.tsx";
import { avisar, confirmar } from "../comum/Confirmacao.tsx";

/**
 * Conversas do WhatsApp (Fase 7). As conversas e as mensagens vêm do webhook da
 * Evolution do Omni (e do histórico dos grupos escolhidos), só do que a pessoa vê.
 * Responde quem acompanha o número; o envio segue WHATSAPP_ENVIO (ensaio fora da produção).
 */

const TZ = { timeZone: "America/Sao_Paulo" } as const;

// Datas com formatadores criados uma vez (lib/datas-sp.ts): formatar em cada item travava a troca de conversa.
export { quandoCurto };

/** Com o Omni aberto, baixa para este aparelho o histórico do WhatsApp da pessoa (continua de onde parou). */
export function useSincronizarHistoricoDoWhatsApp(personId: string) {
  const qc = useQueryClient();
  const meu = useMeuWhatsApp();
  const n = meu.data?.disponivel ? meu.data.numero : null;
  const numberId = n && n.status !== "removido" && n.status !== "criado" ? n.id : null;
  useEffect(() => {
    if (numberId) sincronizarHistorico(personId, numberId, () => void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }));
  }, [personId, numberId, qc]);
}

/** Mensagens desta conversa guardadas no aparelho (histórico), relidas quando a cópia grava algo dela. */
function useMensagensDoAparelho(chatId: string, numberId: string, ativo: boolean, apagadaAte: string | null) {
  const [limite, setLimite] = useState(500);
  const [dados, setDados] = useState<{ chatId: string; mensagens: MensagemWhatsApp[]; haMais: boolean } | null>(null);
  const progresso = useProgressoDoHistorico();
  const tocou = progresso.tocadas.has(chatId) ? progresso.versao : 0;
  useEffect(() => setLimite(500), [chatId]);
  useEffect(() => {
    const personId = pessoaDoAparelho();
    if (!ativo || !personId) return;
    let vivo = true;
    mensagensDoAparelho(personId, chatId, limite, apagadaAte)
      .then((r) => {
        if (!vivo) return;
        setDados({
          chatId,
          haMais: r.haMais,
          mensagens: r.mensagens.map(({ chatId: _c, ...m }) => ({
            ...m,
            status: m.status ?? null,
            midia: `/api/whatsapp/historico/${numberId}/${m.waId}${m.arquivo ? `?nome=${encodeURIComponent(m.arquivo)}` : ""}`,
          })),
        });
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [chatId, numberId, limite, ativo, tocou, apagadaAte]);
  const atual = dados?.chatId === chatId ? dados : null;
  return { mensagens: atual?.mensagens ?? [], haMais: atual?.haMais ?? false, mais: () => setLimite((l) => l + 500) };
}

/** Marca a conversa como lida ou não lida (0075) e atualiza a lista. */
export function useMarcarConversaLida() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { chatId: string; lida: boolean }) => marcarConversaLida({ data: v }),
    onMutate: (v) => {
      // Na hora, na lista (sem esperar o servidor).
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (l) =>
        l?.map((c) => (c.id === v.chatId ? { ...c, naoLidas: v.lida ? 0 : c.naoLidas, marcadaNaoLida: !v.lida, lidaAte: v.lida ? new Date().toISOString() : c.lidaAte } : c)),
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
  });
}

export function useConversas(ativo: boolean) {
  return useQuery({
    queryKey: ["whatsapp", "conversas"],
    queryFn: () => listarConversas(),
    enabled: ativo,
    refetchInterval: 60_000,
  });
}

// ---------------------------------------------------------------- inbox zero (concluir)

type AvisoConclusao = { chatId: string; nome: string } | null;
let avisoAtual: AvisoConclusao = null;
const ouvintesAviso = new Set<() => void>();
function mostrarAviso(a: AvisoConclusao) {
  avisoAtual = a;
  for (const f of ouvintesAviso) f();
}

/** Arquivar ou desarquivar uma conversa (só para esta pessoa; volta sozinha com mensagem nova). Some da lista na hora; o servidor confirma. */
export function useConcluirConversa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { conversa: ConversaResumo; concluir: boolean }) =>
      concluirConversa({
        data: { chatId: v.conversa.id, concluir: v.concluir },
      }),
    onMutate: ({ conversa, concluir }) => {
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (lista) =>
        lista?.map((c) =>
          c.id === conversa.id ? { ...c, concluida: concluir } : c,
        ),
      );
      mostrarAviso(
        concluir ? { chatId: conversa.id, nome: conversa.nome } : null,
      );
    },
    onError: () => mostrarAviso(null),
    onSettled: () =>
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
  });
}

/** Aviso "Conversa concluída" com Desfazer (montado uma vez pela tela principal). */
export function AvisoConversas() {
  const aviso = useSyncExternalStore(
    (f) => {
      ouvintesAviso.add(f);
      return () => ouvintesAviso.delete(f);
    },
    () => avisoAtual,
    () => null,
  );
  const qc = useQueryClient();
  const reabrir = useConcluirConversa();
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => mostrarAviso(null), 6000);
    return () => clearTimeout(t);
  }, [aviso]);
  if (!aviso) return null;
  const conversa = qc
    .getQueryData<ConversaResumo[]>(["whatsapp", "conversas"])
    ?.find((c) => c.id === aviso.chatId);
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-md items-center gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-fundo shadow-lg md:bottom-6"
    >
      <Archive size={18} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">
        <b className="block truncate">{aviso.nome}</b>
        Conversa arquivada. Volta sozinha quando chegar mensagem nova.
      </span>
      {conversa && (
        <button
          type="button"
          onClick={() => reabrir.mutate({ conversa, concluir: false })}
          className="shrink-0 rounded-md px-2 py-1 font-semibold underline-offset-2 hover:underline"
        >
          Desfazer
        </button>
      )}
    </div>
  );
}

/** Topo da lista (do WhatsApp e de Tudo): andamento da cópia do histórico para este aparelho, nova conversa, novo grupo, favoritas, atalhos e meu perfil. O Status fica no trilho (07/12/2026). */
export function BarraDoWhatsApp({ numero, onSelecionar, onFavoritas }: { numero: MeuWhatsApp["numero"]; onSelecionar: (id: string) => void; onFavoritas?: () => void }) {
  const [nova, setNova] = useState(false);
  const [novoGrupo, setNovoGrupo] = useState(false);
  // Ctrl+Alt+N e Ctrl+Alt+Shift+N (como no WhatsApp Web).
  const conectado = numero?.status === "conectado";
  useEffect(
    () =>
      ouvirAtalho((a) => {
        if (!conectado) return;
        if (a === "nova-conversa") setNova(true);
        if (a === "novo-grupo") setNovoGrupo(true);
      }),
    [conectado],
  );
  const p = useProgressoDoHistorico();
  if (!numero || numero.status === "removido" || numero.status === "criado") return null;
  const deste = p.numberId === numero.id;
  const pct = deste && p.paginas ? Math.min(100, Math.round((p.pagina / p.paginas) * 100)) : null;
  const andamento = !deste
    ? null
    : p.fase === "baixando"
      ? `Baixando o histórico para este aparelho… ${pct ?? 0}%`
      : p.fase === "erro"
        ? "Histórico: sem resposta, tentando de novo…"
        : p.fase === "outraAba"
          ? "Histórico: baixando em outra aba"
          : null;
  return (
    <>
      <div className="@container flex items-center gap-2 border-b border-linha px-4 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted" aria-live="polite" title={p.erro ?? undefined}>
          {andamento}
        </span>
        <button
          type="button"
          onClick={() => setNova(true)}
          disabled={numero.status !== "conectado"}
          title={numero.status === "conectado" ? "Conversar com um contato ou um número" : "Conecte o seu WhatsApp primeiro"}
          aria-label="Nova conversa"
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-linha p-1.5 text-sm font-medium hover:bg-superficie-2 disabled:opacity-50 @md:px-2.5 @md:py-1"
        >
          <MessageSquarePlus size={16} aria-hidden /> <span className="hidden @md:inline">Nova conversa</span>
        </button>
        <button
          type="button"
          onClick={() => setNovoGrupo(true)}
          disabled={numero.status !== "conectado"}
          title={numero.status === "conectado" ? "Criar um grupo pelo meu WhatsApp" : "Conecte o seu WhatsApp primeiro"}
          aria-label="Novo grupo"
          className="flex shrink-0 items-center justify-center rounded-md border border-linha p-1.5 hover:bg-superficie-2 disabled:opacity-50"
        >
          <Users size={16} aria-hidden />
        </button>
        {onFavoritas && (
          <button
            type="button"
            onClick={onFavoritas}
            title="Mensagens favoritas"
            aria-label="Mensagens favoritas"
            className="flex shrink-0 items-center justify-center rounded-md border border-linha p-1.5 hover:bg-superficie-2"
          >
            <Star size={16} aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={() => avisarAtalho("ajuda")}
          title="Atalhos do teclado (Ctrl+/)"
          aria-label="Atalhos do teclado"
          className="hidden shrink-0 items-center justify-center rounded-md border border-linha p-1.5 hover:bg-superficie-2 lg:flex"
        >
          <Keyboard size={16} aria-hidden />
        </button>
        <a
          href="/conta/whatsapp#perfil"
          title="Meu perfil no WhatsApp (foto, nome, recado)"
          aria-label="Meu perfil no WhatsApp"
          className="flex shrink-0 items-center justify-center rounded-md border border-linha p-1.5 hover:bg-superficie-2"
        >
          <UserRound size={16} aria-hidden />
        </a>
      </div>
      {pct !== null && p.fase === "baixando" && (
        <div className="h-0.5 bg-superficie-2" aria-hidden>
          <div className="h-full bg-floresta transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      {novoGrupo && (
        <NovoGrupo
          numberId={numero.id}
          fechar={() => setNovoGrupo(false)}
          onCriado={(id) => {
            setNovoGrupo(false);
            onSelecionar(id);
          }}
        />
      )}
      {nova && (
        <NovaConversa
          numberId={numero.id}
          fechar={() => setNova(false)}
          onAberta={(id) => {
            setNova(false);
            onSelecionar(id);
          }}
        />
      )}
    </>
  );
}

const LETRAS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
/** Letra do contato na agenda: a primeira do nome sem acento; sem nome ou com número/símbolo, "#". */
function letraDoContato(nome: string | null) {
  const l = (nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(l) ? l : "#";
}

/** Conversa nova: um contato do WhatsApp ou qualquer número (conferido no WhatsApp antes de abrir). */
function NovaConversa({ numberId, fechar, onAberta }: { numberId: string; fechar: () => void; onAberta: (chatId: string) => void }) {
  const qc = useQueryClient();
  const [texto, setTexto] = useState("");
  const contatos = useQuery({
    queryKey: ["whatsapp", "contatos", numberId],
    queryFn: () => contatosDoWhatsApp({ data: { numberId } }),
    staleTime: 10 * 60_000,
  });
  const abrir = useMutation({
    mutationFn: (c: { telefone: string; nome: string | null }) => abrirConversaNova({ data: { numberId, telefone: c.telefone, nome: c.nome } }),
    onSuccess: async ({ chatId }) => {
      await qc.refetchQueries({ queryKey: ["whatsapp", "conversas"] });
      onAberta(chatId);
    },
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  const termo = texto.trim().toLowerCase();
  // Todos os contatos, por ordem alfabética e agrupados pela letra (sem nome vão para "#").
  const grupos = useMemo(() => {
    const lista = (contatos.data ?? []).filter((c) => contatoBate(c, termo));
    const porLetra = new Map<string, typeof lista>();
    for (const c of lista) {
      const l = letraDoContato(c.nome);
      porLetra.set(l, [...(porLetra.get(l) ?? []), c]);
    }
    for (const [l, cs] of porLetra)
      porLetra.set(
        l,
        cs.sort((a, b) => (a.nome && b.nome ? a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }) : a.nome ? -1 : b.nome ? 1 : a.telefone.localeCompare(b.telefone))),
      );
    return { porLetra, total: lista.length };
  }, [contatos.data, termo]);
  const numero = telefoneComDdi(texto);
  const ehContato = Boolean(numero && (contatos.data ?? []).some((c) => c.telefone === numero));
  const rolagem = useRef<HTMLDivElement>(null);
  const irParaLetra = (letra: string) => {
    // Letra sem contatos: a próxima que tem.
    const alvo = LETRAS.slice(LETRAS.indexOf(letra)).find((l) => grupos.porLetra.has(l)) ?? [...grupos.porLetra.keys()].at(-1);
    const sec = alvo ? rolagem.current?.querySelector<HTMLElement>(`[data-secao="${alvo}"]`) : null;
    if (sec && rolagem.current) rolagem.current.scrollTop = sec.offsetTop;
  };
  const arrastando = useRef(false);
  const letraNoPonto = (e: { clientX: number; clientY: number }) =>
    (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-letra]")?.dataset.letra;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-nova-conversa"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[10dvh]"
      onClick={(e) => e.target === e.currentTarget && fechar()}
    >
      <div className="flex h-[min(80dvh,44rem)] w-full max-w-md flex-col gap-3 rounded-lg bg-superficie p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 id="titulo-nova-conversa" className="text-lg font-semibold">
            Nova conversa
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded-md p-1.5 hover:bg-superficie-2">
            <X size={18} />
          </button>
        </div>
        <input
          autoFocus
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && numero && !abrir.isPending) abrir.mutate({ telefone: numero, nome: null });
          }}
          placeholder="Nome ou número (ex.: 47 99999-0000)"
          aria-label="Nome ou número"
          className="w-full rounded-md border border-linha bg-superficie px-3 py-2 outline-none focus:border-floresta"
        />
        {abrir.isError && (
          <p role="alert" className="text-sm text-vermelho">
            {abrir.error instanceof Error && abrir.error.message ? abrir.error.message : "Não foi possível abrir a conversa."}
          </p>
        )}
        <div className="relative flex min-h-0 flex-1">
          <div ref={rolagem} className="relative min-h-0 flex-1 overflow-y-auto pr-6">
            {numero && !ehContato && (
              <div>
                <button
                  type="button"
                  disabled={abrir.isPending}
                  onClick={() => abrir.mutate({ telefone: numero, nome: null })}
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-superficie-2 disabled:opacity-60"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-floresta-clara text-floresta-texto">
                    <Phone size={16} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <b className="block">Conversar com {formatarTelefone(numero) ?? numero}</b>
                    <span className="text-sm text-muted">{abrir.isPending ? "Conferindo no WhatsApp…" : "Número fora dos seus contatos"}</span>
                  </span>
                </button>
              </div>
            )}
            {LETRAS.filter((l) => grupos.porLetra.has(l)).map((letra) => (
              <section key={letra} data-secao={letra} aria-label={letra === "#" ? "Sem nome ou outros" : `Letra ${letra}`}>
                <h3 className="sticky top-0 z-10 bg-superficie px-2 py-1 text-xs font-semibold text-floresta-texto">{letra}</h3>
                <ul>
                  {grupos.porLetra.get(letra)!.map((c) => (
                    <li key={c.jid} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 52px" }}>
                      <button
                        type="button"
                        disabled={abrir.isPending}
                        onClick={() => abrir.mutate({ telefone: c.telefone, nome: c.nome })}
                        className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-superficie-2 disabled:opacity-60"
                      >
                        <Avatar src={fotoDoContato(numberId, c.telefone)} nome={c.nome ?? ""} />
                        <span className="min-w-0">
                          <span className="block truncate">{c.nome ?? formatarTelefone(c.telefone) ?? c.telefone}</span>
                          {c.nome && <span className="block text-sm text-muted">{formatarTelefone(c.telefone) ?? c.telefone}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {contatos.isPending && <Carregando rotulo="Carregando os contatos" className="px-2 py-3" />}
            {contatos.isError && <p className="px-2 py-3 text-sm text-vermelho">Não foi possível carregar os contatos. Ainda dá para digitar um número.</p>}
            {contatos.data && !grupos.total && !numero && <p className="px-2 py-3 text-sm text-muted">Nenhum contato com esse nome. Digite o número.</p>}
          </div>
          {grupos.total > 0 && (
            // Índice das letras: tocar ou arrastar leva à letra (como na agenda do celular).
            <nav
              aria-label="Ir para a letra"
              className="absolute inset-y-0 right-0 flex w-5 touch-none select-none flex-col items-center justify-between py-1 text-[10px] font-semibold leading-none"
              onPointerDown={(e) => {
                arrastando.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                const l = letraNoPonto(e);
                if (l) irParaLetra(l);
              }}
              onPointerMove={(e) => {
                if (!arrastando.current) return;
                const l = letraNoPonto(e);
                if (l) irParaLetra(l);
              }}
              onPointerUp={() => (arrastando.current = false)}
              onPointerCancel={() => (arrastando.current = false)}
            >
              {LETRAS.map((l) => (
                <button
                  key={l}
                  type="button"
                  data-letra={l}
                  tabIndex={-1}
                  aria-label={l === "#" ? "Sem nome ou outros" : `Letra ${l}`}
                  onClick={() => irParaLetra(l)}
                  className={grupos.porLetra.has(l) ? "text-floresta-texto" : "text-muted opacity-40"}
                >
                  {l}
                </button>
              ))}
            </nav>
          )}
        </div>
        {grupos.total > 0 && (
          <p className="text-right text-xs text-muted">
            {grupos.total.toLocaleString("pt-BR")} contato{grupos.total === 1 ? "" : "s"}
          </p>
        )}
      </div>
    </div>
  );
}

export function ListaConversas({
  conversas,
  selecionada,
  onSelecionar,
  busca,
}: {
  conversas: ConversaResumo[];
  selecionada: string | null;
  onSelecionar: (id: string) => void;
  busca: string;
}) {
  // Arquivadas (como no WhatsApp Web): as que a pessoa arquivou (voltam com mensagem nova)
  // e as que mantém arquivadas (menu ⋮, não voltam), numa linha no topo da lista.
  const [verArquivadas, setVerArquivadas] = useState(false);
  const [mostrarQr, setMostrarQr] = useState(false);
  const meu = useMeuWhatsApp();
  // Queda de segundos (a Evolution reconecta sozinha): "Reconectando…", não "desconectado" (09/12/2026).
  const voltando = Boolean(meu.data?.disponivel && meu.data.numero?.reconectando);
  const precisaConectar = Boolean(
    meu.data?.disponivel &&
    meu.data.podeConectar &&
    meu.data.numero?.status !== "conectado" &&
    !voltando,
  );
  const termo = busca.trim().toLowerCase();
  // Contatos salvos na busca (como no WhatsApp Web): começar a conversa com quem ainda não está na lista.
  const qc = useQueryClient();
  const meuNumero = meu.data?.numero?.status === "conectado" ? meu.data.numero.id : null;
  const buscaContatos = Boolean(meuNumero && semAcento(termo).length >= 2);
  const contatos = useQuery({
    queryKey: ["whatsapp", "contatos", meuNumero],
    queryFn: () => contatosDoWhatsApp({ data: { numberId: meuNumero! } }),
    enabled: buscaContatos,
    staleTime: 10 * 60_000,
  });
  const contatosDaBusca = useMemo(
    () =>
      buscaContatos && contatos.data
        ? contatosParaABusca(contatos.data, termo, new Set(conversas.flatMap((c) => (!c.grupo && c.numero.id === meuNumero && c.telefone ? [c.telefone] : []))))
        : [],
    [buscaContatos, contatos.data, termo, conversas, meuNumero],
  );
  const abrirContato = useMutation({
    mutationFn: (c: { telefone: string; nome: string | null }) => abrirConversaNova({ data: { numberId: meuNumero!, telefone: c.telefone, nome: c.nome } }),
    onSuccess: async ({ chatId }) => {
      await qc.refetchQueries({ queryKey: ["whatsapp", "conversas"] });
      onSelecionar(chatId);
    },
  });
  const org = useOrganizacao("conversa");
  const [aba, setAba] = useAbaOrganizacao("conversa");
  // A aba "Arquivadas" das pastas (0059) passou para a linha do topo.
  useEffect(() => {
    if (aba === "arquivadas") {
      setAba("todas");
      setVerArquivadas(true);
    }
  }, [aba, setAba]);
  const mantida = (c: ConversaResumo) => Boolean(org.data?.itens[c.id]?.arquivado);
  const arquivada = (c: ConversaResumo) => c.concluida || mantida(c);
  const arquivadas = conversas.filter(arquivada);
  // Filtros como no WhatsApp Web (a aberta continua em "Não lidas" até sair dela); no WhatsApp
  // Business, uma por etiqueta.
  const comercial = useContaComercial();
  const filtros = [
    ...FILTROS_DA_LISTA,
    ...(comercial.data?.etiquetas ?? []).map((e) => ({
      id: `etiqueta:${e.id}`,
      rotulo: e.nome,
      cor: corDaEtiqueta(e.cor),
      vale: (c: ConversaResumo) => Boolean(comercial.data?.porConversa[c.id]?.includes(e.id)),
      vazio: `Nenhuma conversa com a etiqueta "${e.nome}".`,
    })),
  ];
  const filtro = filtros.find((f) => f.id === aba);
  const daAba = filtro
    ? conversas.filter((c) => !mantida(c) && (filtro.vale(c) || (filtro.id === "nao-lidas" && c.id === selecionada)))
    : filtrarPorAba(conversas, (c) => c.id, org.data, aba === "arquivadas" ? "todas" : aba);
  const [verFavoritas, setVerFavoritas] = useState(false);
  // Conversa com rascunho sobe pela hora do rascunho; sem ele, volta ao lugar (como no WhatsApp Web).
  const horasDosRascunhos = useHorasDosRascunhos();
  // A busca acha tudo, inclusive as arquivadas; sem busca, vale a aba (ou a lista das arquivadas).
  const filtradas = termo
    ? conversas.filter((c) => [c.nome, c.telefone ?? "", c.numero.rotulo, c.previa ?? ""].some((x) => semAcento(x).includes(semAcento(termo))))
    : verArquivadas
      ? arquivadas
      : fixadasNoTopo(comRascunhosNoLugar(daAba.filter((c) => !c.concluida), horasDosRascunhos));
  const progressiva = useListaProgressiva(filtradas.length, `${termo}|${aba}|${verArquivadas}`);
  // Para os atalhos de próxima/anterior: a ordem que está na tela.
  ordemDaLista.ids = filtradas.map((c) => c.id);
  // Sem conversas e sem o WhatsApp conectado: o QR code já fica na tela.
  if (!conversas.length && precisaConectar) return <ConectarWhatsApp />;
  if (!conversas.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <BarraDoWhatsApp numero={meu.data?.numero ?? null} onSelecionar={onSelecionar} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center text-muted">
          <Smartphone size={32} strokeWidth={1.6} aria-hidden />
          <p>
            Nenhuma conversa ainda. As mensagens que chegarem nos números de
            WhatsApp que você acompanha aparecem aqui.
          </p>
        </div>
      </div>
    );
  }
  if (verFavoritas)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ListaDeFavoritas conversas={conversas} onVoltar={() => setVerFavoritas(false)} onSelecionar={onSelecionar} />
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <BarraDoWhatsApp numero={meu.data?.numero ?? null} onSelecionar={onSelecionar} onFavoritas={() => setVerFavoritas(true)} />
      {!termo && !verArquivadas && <AbasOrganizacao tipo="conversa" aba={aba} onAba={setAba} semArquivadas filtros={filtros} />}
      <ul className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" {...soltarSoNasLinhas}>
        {voltando && (
          <li role="status" className="flex items-center gap-2 border-b border-linha bg-superficie-2 px-4 py-2 text-sm text-muted">
            <LoaderCircle size={16} aria-hidden className="shrink-0 animate-spin text-floresta-texto" />
            Reconectando ao WhatsApp… leva só alguns segundos.
          </li>
        )}
        {precisaConectar && (
          <li className="border-b border-linha bg-superficie-2">
            {mostrarQr ? (
              <ConectarWhatsApp automatico onFechar={() => setMostrarQr(false)} />
            ) : (
              <button
                type="button"
                onClick={() => setMostrarQr(true)}
                className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm"
              >
                <QrCode
                  size={18}
                  aria-hidden
                  className="shrink-0 text-floresta-texto"
                />
                <span className="min-w-0 flex-1">
                  <b className="block">Seu WhatsApp está desconectado</b>
                  <span className="text-muted">
                    {meu.data?.numero?.erro ??
                      "As mensagens novas não chegam ao Omni. Toque para conectar de novo."}
                  </span>
                </span>
              </button>
            )}
          </li>
        )}
        {!termo && verArquivadas && (
          <li className="flex items-center gap-2 border-b border-linha bg-superficie-2 px-3 py-2 text-sm">
            <button
              type="button"
              onClick={() => setVerArquivadas(false)}
              aria-label="Voltar às conversas"
              className="flex size-8 items-center justify-center rounded-full hover:bg-superficie"
            >
              <ArrowLeft size={18} aria-hidden />
            </button>
            <span className="font-medium">Arquivadas</span>
          </li>
        )}
        {!termo && !verArquivadas && arquivadas.length > 0 && (
          <li className="border-b border-linha">
            <button
              type="button"
              onClick={() => setVerArquivadas(true)}
              className="flex w-full items-center gap-4 px-6 py-3 text-left text-sm hover:bg-superficie-2"
            >
              <Archive size={18} aria-hidden className="text-floresta-texto" />
              <span className="flex-1 font-medium">Arquivadas</span>
              <span className="text-xs font-semibold text-floresta-texto">{arquivadas.length}</span>
            </button>
          </li>
        )}
        {filtradas.slice(0, progressiva.limite).map((c) => (
          <ItemConversa
            key={c.id}
            c={c}
            selecionada={c.id === selecionada}
            onSelecionar={onSelecionar}
          />
        ))}
        {progressiva.faltam > 0 && <li ref={progressiva.sentinela} className="h-8" aria-hidden />}
        {contatosDaBusca.length > 0 && (
          <li aria-label="Contatos">
            <h3 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-floresta-texto">Contatos</h3>
            <ul>
              {contatosDaBusca.map((c) => (
                <li key={c.jid}>
                  <button
                    type="button"
                    disabled={abrirContato.isPending}
                    onClick={() => abrirContato.mutate({ telefone: c.telefone, nome: c.nome })}
                    title="Começar a conversa"
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-superficie-2 disabled:opacity-60"
                  >
                    <Avatar src={fotoDoContato(meuNumero!, c.telefone)} nome={c.nome ?? ""} tamanho="size-11" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.nome}</span>
                      <span className="block truncate text-sm text-muted">
                        {abrirContato.isPending && abrirContato.variables?.telefone === c.telefone ? "Abrindo a conversa…" : (formatarTelefone(c.telefone) ?? c.telefone)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {abrirContato.isError && (
              <p role="alert" className="px-4 pb-2 text-sm text-vermelho">
                {abrirContato.error instanceof Error && abrirContato.error.message ? abrirContato.error.message : "Não foi possível abrir a conversa."}
              </p>
            )}
          </li>
        )}
        {buscaContatos && contatos.isPending && !filtradas.length && <li className="px-4 py-3"><Carregando rotulo="Procurando nos contatos" /></li>}
        {!filtradas.length && !contatosDaBusca.length && !(buscaContatos && contatos.isPending) && (
          <li className="px-6 py-8 text-center text-muted">
            {termo
              ? "Nada encontrado."
              : verArquivadas
                ? "Nenhuma conversa arquivada."
                : filtro
                  ? filtro.vazio
                  : aba !== "todas" && !daAba.length
                    ? "Nenhuma conversa nesta pasta. Use o menu ⋮ de uma conversa para pôr aqui."
                    : "Tudo em dia. As conversas voltam sozinhas quando chegar algo novo."}
          </li>
        )}
      </ul>
    </div>
  );
}

/** Filtros da lista, como no WhatsApp Web. */
const FILTROS_DA_LISTA: Array<{ id: string; rotulo: string; vale: (c: ConversaResumo) => boolean; vazio: string }> = [
  { id: "nao-lidas", rotulo: "Não lidas", vale: (c) => c.naoLidas > 0 || c.marcadaNaoLida, vazio: "Nenhuma conversa não lida." },
  { id: "favoritas", rotulo: "Favoritas", vale: (c) => Boolean(c.favorita), vazio: "Nenhuma favorita. Toque com o botão direito numa conversa e escolha “Adicionar às favoritas”." },
  { id: "grupos", rotulo: "Grupos", vale: (c) => c.grupo, vazio: "Nenhum grupo." },
];

/** Adicionar ou tirar das favoritas (na hora, na lista). */
export function useFavoritarConversa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { chatId: string; favorita: boolean }) => favoritarConversa({ data: v }),
    onMutate: (v) => {
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (l) => l?.map((c) => (c.id === v.chatId ? { ...c, favorita: v.favorita } : c)));
    },
    onError: (e) => void avisar(e instanceof Error ? e.message : "Não foi possível mudar as favoritas."),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
  });
}

/** Mensagens favoritas (todas as conversas), como no WhatsApp Web: tocar abre a conversa nela. */
export function ListaDeFavoritas({ conversas, onVoltar, onSelecionar }: { conversas: ConversaResumo[]; onVoltar: () => void; onSelecionar: (id: string) => void }) {
  const q = useQuery({ queryKey: ["whatsapp", "favoritas"], queryFn: () => mensagensFavoritas({ data: {} }), staleTime: 30_000 });
  const nomes = new Map(conversas.map((c) => [c.id, c.nome]));
  return (
    <>
      <div className="flex items-center gap-2 border-b border-linha bg-superficie-2 px-3 py-2 text-sm">
        <button type="button" onClick={onVoltar} aria-label="Voltar às conversas" className="flex size-8 items-center justify-center rounded-full hover:bg-superficie">
          <ArrowLeft size={18} aria-hidden />
        </button>
        <span className="font-medium">Mensagens favoritas</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending ? (
          <li>
            <Carregando className="py-8" />
          </li>
        ) : q.isError ? (
          <li className="px-6 py-8 text-center text-vermelho">Não foi possível carregar as favoritas.</li>
        ) : !q.data.length ? (
          <li className="px-6 py-8 text-center text-muted">Nenhuma mensagem favorita. No menu de uma mensagem, escolha “Favoritar” para guardar aqui.</li>
        ) : (
          q.data.map((f) => (
            <li key={`${f.chatId}:${f.waId}`} className="border-b border-linha">
              <button
                type="button"
                onClick={() => {
                  irDepoisDeAbrir(f.chatId, f.waId);
                  onSelecionar(f.chatId);
                }}
                className="block w-full px-4 py-2.5 text-left hover:bg-superficie-2"
              >
                <span className="flex items-baseline justify-between gap-2 text-xs text-muted">
                  <span className="truncate font-medium text-ink">{nomes.get(f.chatId) ?? "Conversa"}</span>
                  <span className="shrink-0">{quandoCurto(f.em)}</span>
                </span>
                <span className="mt-0.5 flex items-start gap-1.5 text-sm">
                  <Star size={13} aria-hidden className="mt-1 shrink-0 fill-current text-amber-500" />
                  <span className="line-clamp-2">
                    <b className="font-medium">{f.deMim ? "Você" : (f.autor ?? "Contato")}:</b>{" "}
                    {semFormatacao(f.texto) ?? (f.tipo ? `${ROTULO_TIPO[f.tipo as MensagemWhatsApp["tipo"]] ?? "Mensagem"}${f.arquivo ? `: ${f.arquivo}` : ""}` : "Mensagem do histórico deste aparelho")}
                  </span>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </>
  );
}

/** Fixadas no topo (a fixada por último primeiro); o resto na ordem de sempre (mais recente). */
function fixadasNoTopo(lista: ConversaResumo[]): ConversaResumo[] {
  const fixadas = lista.filter((c) => c.fixadaEm).sort((a, b) => b.fixadaEm!.localeCompare(a.fixadaEm!));
  return [...fixadas, ...lista.filter((c) => !c.fixadaEm)];
}

function prefetchMensagens(qc: ReturnType<typeof useQueryClient>, chatId: string) {
  void qc.prefetchQuery({ queryKey: ["whatsapp", "mensagens", chatId], queryFn: () => mensagensDaConversa({ data: { chatId } }), staleTime: 15_000 });
}

/** Status da minha última mensagem na lista (como no WhatsApp Web): ✓ enviada, ✓✓ entregue, ✓✓ azul lida. */
export function TiqueDaLista({ status }: { status: ConversaResumo["minhaUltima"] | undefined }) {
  if (!status) return null;
  if (status === "erro") return <AlertCircle size={14} aria-label="Não enviada" className="shrink-0 text-vermelho" />;
  if (status === "lida") return <CheckCheck size={15} strokeWidth={2.4} aria-label="Lida" className="shrink-0 text-sky-500" />;
  if (status === "entregue") return <CheckCheck size={15} aria-label="Entregue" className="shrink-0 text-muted" />;
  return <Check size={15} aria-label="Enviada" className="shrink-0 text-muted" />;
}

/**
 * Ações de uma conversa no botão direito, as mesmas na lista do WhatsApp e em Tudo (03/12/2026):
 * lida/não lida (quem chama passa a dela: em Tudo vale também para os e-mails do contato),
 * silenciar, etiquetar (WhatsApp Business), fixar (até 3, 0087), favorita, arquivar e, na conversa com
 * pessoa do próprio número, bloquear e apagar (23/12/2026). Sem
 * conversa (contato só de e-mail), só a lida. `dialogos` vai junto do item na tela.
 */
export function useAcoesDaConversa(c: ConversaResumo | null, lida?: AcaoDeslize) {
  const qc = useQueryClient();
  const concluir = useConcluirConversa();
  const fixar = useMutation({
    mutationFn: (v: { chatId: string; fixar: boolean }) => fixarConversa({ data: v }),
    onMutate: (v) =>
      qc.setQueryData<ConversaResumo[]>(["whatsapp", "conversas"], (l) => l?.map((x) => (x.id === v.chatId ? { ...x, fixadaEm: v.fixar ? new Date().toISOString() : null } : x))),
    onError: (e) => void avisar(e instanceof Error ? e.message : "Não foi possível fixar."),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
  });
  const favoritar = useFavoritarConversa();
  const [silenciar, setSilenciar] = useState(false);
  const [etiquetar, setEtiquetar] = useState(false);
  const bloquear = useBloquearContato(c);
  const apagar = useApagarConversa(c);
  // WhatsApp Business: etiquetar pela lista.
  const comercial = useContaComercial(Boolean(c?.podeResponder));
  if (!c) return { itens: lida ? [lida] : [], arquivar: undefined, dialogos: null };
  const silenciada = silenciadaAgora(c);
  const arquivar: AcaoDeslize = { rotulo: c.concluida ? "Desarquivar" : "Arquivar", icone: c.concluida ? ArchiveRestore : Archive, acao: () => concluir.mutate({ conversa: c, concluir: !c.concluida }) };
  const itens: ItemDeMenu[] = [
    ...(lida ? [lida] : []),
    ...(c.podeResponder ? [{ rotulo: silenciada ? "Ativar notificações" : "Silenciar notificações", icone: silenciada ? Bell : BellOff, acao: () => setSilenciar(true) }] : []),
    ...(c.podeResponder && comercial.data?.disponivel && comercial.data.etiquetas.length ? [{ rotulo: "Etiquetar conversa", icone: Tag, acao: () => setEtiquetar(true) }] : []),
    { rotulo: c.fixadaEm ? "Desafixar conversa" : "Fixar conversa", icone: c.fixadaEm ? PinOff : Pin, acao: () => fixar.mutate({ chatId: c.id, fixar: !c.fixadaEm }) },
    { rotulo: c.favorita ? "Tirar das favoritas" : "Adicionar às favoritas", icone: c.favorita ? HeartOff : Heart, acao: () => favoritar.mutate({ chatId: c.id, favorita: !c.favorita }) },
    arquivar,
    // Só com pessoa: do grupo se sai, pelos dados dele.
    ...(c.podeResponder && !c.grupo
      ? [
          { rotulo: c.bloqueada ? "Desbloquear contato" : "Bloquear contato", icone: Ban, perigo: !c.bloqueada, acao: () => void bloquear.alternar((m) => void avisar(m)) },
          { rotulo: "Apagar conversa", icone: Trash2, perigo: true, acao: () => void apagar.apagar() },
        ]
      : []),
  ];
  const dialogos = (
    <>
      {silenciar && <DialogoSilenciar conversa={c} fechar={() => setSilenciar(false)} />}
      {etiquetar && <DialogoEtiquetas conversa={c} fechar={() => setEtiquetar(false)} />}
    </>
  );
  return { itens, arquivar, dialogos };
}

const ItemConversa = memo(function ItemConversa({
  c,
  selecionada,
  onSelecionar,
}: {
  c: ConversaResumo;
  selecionada: boolean;
  onSelecionar: (id: string) => void;
}) {
  const qc = useQueryClient();
  const marcar = useMarcarConversaLida();
  // Não lida: mensagens do contato depois da leitura, ou marcada como não lida (0075).
  const lida = c.naoLidas === 0 && !c.marcadaNaoLida;
  const alternarLida = () => marcar.mutate({ chatId: c.id, lida: !lida });
  const acoes = useAcoesDaConversa(c, c.podeResponder ? acaoLida(lida, alternarLida) : undefined);
  const { dx, moveu, fundo, handlers } = useDeslizarLados({ direita: c.podeResponder ? acaoLida(lida, alternarLida) : undefined, esquerda: acoes.arquivar });
  const silenciada = silenciadaAgora(c);
  const menu = useMenuDeContexto(acoes.itens);
  return (
    <LinhaQueRecebeArquivos conversa={c} onAbrir={() => onSelecionar(c.id)} className="group relative border-b border-linha" onContextMenu={menu.abrir}>
      {fundo}
      <button
        type="button"
        {...handlers}
        onClick={() => {
          if (moveu.current) return; // foi um deslize, não um toque
          onSelecionar(c.id);
        }}
        // Busca as mensagens antes do clique (passar o mouse ou focar): a conversa abre na hora.
        onMouseEnter={() => prefetchMensagens(qc, c.id)}
        onFocus={() => prefetchMensagens(qc, c.id)}
        aria-current={selecionada ? "true" : undefined}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        className={`relative flex w-full touch-pan-y items-center gap-3 bg-superficie py-3 pl-4 pr-10 text-left hover:bg-superficie-2 ${selecionada ? "bg-superficie-2" : ""}`}
      >
        <FotoConversa c={c} tamanho="size-11" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`truncate ${lida ? "font-medium" : "font-semibold"}`}>{c.nome}</span>
            <span className={`flex shrink-0 items-center gap-1 text-xs ${lida || silenciada ? "text-muted" : "font-semibold text-contador"}`}>
              <EtiquetasNaLinha chatId={c.id} />
              {silenciada && <BellOff size={12} aria-label="Silenciada" className="text-muted" />}
              {c.fixadaEm && <Pin size={12} aria-label="Fixada" className="rotate-45 text-muted" />}
              {quandoCurto(c.ultimaEm)}
            </span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className={`flex min-w-0 items-center gap-1 text-sm ${lida ? "text-muted" : "text-ink"}`}>
              <TiqueDaLista status={c.minhaUltima} />
              <PreviaDaConversa chatId={c.id} grupo={c.grupo} previa={c.previa} />
            </span>
            {!lida &&
              (c.naoLidas ? (
                <span
                  className={`shrink-0 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 ${silenciada ? "bg-muted text-superficie" : "bg-contador text-contador-texto"}`}
                  style={{ minWidth: "1.25rem" }}
                  aria-label={`${c.naoLidas} mensagens não lidas`}
                >
                  {c.naoLidas > 98 ? "99+" : c.naoLidas}
                </span>
              ) : (
                <span className="size-3 shrink-0 rounded-full bg-contador" aria-label="Marcada como não lida" />
              ))}
          </span>
          <span className="block truncate text-xs text-muted">
            WhatsApp · {c.numero.rotulo}
            {c.concluida ? " · Arquivada" : ""}
          </span>
        </span>
      </button>
      {dx === 0 && (
        <div className="absolute bottom-2 right-2 flex items-center gap-1">
          {c.podeResponder && <BotaoLida lida={lida} alternar={alternarLida} />}
          <MenuOrganizar tipo="conversa" itemId={c.id} nome={c.nome} rotulos={{ arquivar: "Manter arquivada", desarquivar: "Tirar das arquivadas" }} />
        </div>
      )}
      {menu.menu}
      {acoes.dialogos}
    </LinhaQueRecebeArquivos>
  );
});

const ICONE_TIPO: Partial<Record<MensagemWhatsApp["tipo"], typeof Image>> = {
  imagem: Image,
  video: Video,
  audio: Mic,
  documento: FileText,
};
const ROTULO_TIPO: Record<MensagemWhatsApp["tipo"], string> = {
  texto: "",
  imagem: "Imagem",
  video: "Vídeo",
  audio: "Áudio",
  documento: "Arquivo",
  figurinha: "Figurinha",
  localizacao: "Localização",
  contato: "Contato",
  enquete: "Enquete",
  aviso: "",
  outro: "Mensagem que o Omni ainda não mostra",
};

function Midia({ m }: { m: MensagemWhatsApp }) {
  const url = m.midia ?? `/api/whatsapp/midia/${m.id}`;
  // Editar a foto (minha ou recebida) e mandar a versão editada, como no WhatsApp.
  const acoes = useAcoes();
  const deMim = m.deMim && !m.ensaio;
  // Visualização única: o WhatsApp só abre no celular (nada é baixado aqui).
  if (m.detalhe?.visualizacaoUnica) return <VisualizacaoUnica tipo={m.tipo} deMim={deMim} />;
  if (m.tipo === "video" && m.detalhe?.gif) return <Gif src={url} />;
  if (m.tipo === "figurinha" && m.detalhe?.lottie) return <FiguraLottie src={url} />;
  if (m.tipo === "imagem" || m.tipo === "figurinha") {
    const imagem = (
      <ImagemComPrevia
        src={url}
        alt={m.texto ?? "Imagem do WhatsApp"}
        nome={nomeDaImagem(m)}
        aoEditar={
          m.tipo === "imagem" && !m.pendente && acoes?.conversa.podeResponder
            ? () => pedirEdicaoDaImagem({ chatId: acoes.conversa.id, url, nome: nomeDaImagem(m) })
            : undefined
        }
        className="max-h-72 rounded-md object-contain"
      />
    );
    // Figurinha com som: chega muda, com o alto-falante; o som vem pela mesma rota, com ?som=1.
    if (m.tipo !== "figurinha" || !m.detalhe?.som) return imagem;
    return (
      <div className="relative w-fit">
        {imagem}
        <SomDaFigurinha src={`${url}${url.includes("?") ? "&" : "?"}som=1`} segundos={m.detalhe.som.segundos ?? null} />
      </div>
    );
  }
  if (m.tipo === "audio") return <AudioComVelocidade src={url} deMim={deMim} m={m} />;
  if (m.tipo === "video")
    return (
      <video
        controls
        preload="none"
        src={url}
        className="mb-1 max-h-72 max-w-full rounded-md"
      />
    );
  if (m.tipo === "documento") return <Documento m={m} url={url} />;
  return null;
}

/**
 * Documento no balão: baixa sem sair do Omni. Se o WhatsApp não tem mais o arquivo, o motivo aparece
 * no balão vermelho embaixo da mensagem (`FalhaAoBaixar`), não numa página de erro.
 */
function Documento({ m, url }: { m: MensagemWhatsApp; url: string }) {
  const estado = useEstadoDoDownload(m.id);
  const baixando = estado?.baixando === true;
  return (
    <a
      href={url}
      download={m.arquivo ?? true}
      onClick={(e) => {
        e.preventDefault();
        void baixarMidia(url, m.id, m.arquivo);
      }}
      aria-busy={baixando}
      className="mb-1 flex items-center gap-2 rounded-md border border-current/20 px-2 py-1.5 underline-offset-2 hover:underline"
    >
      <FileText size={16} aria-hidden /> {m.arquivo ?? "Arquivo"}{" "}
      {baixando ? <LoaderCircle size={14} className="animate-spin" aria-label="Baixando" /> : <Download size={14} aria-hidden />}
    </a>
  );
}

/** Ligação com o contato, na linha do tempo da conversa (com a gravação, se houver). */
function LinhaDeChamada({ m }: { m: MensagemWhatsApp }) {
  const c = m.chamada!;
  // Atendida no celular ou em outro aparelho da conta enquanto tocava no Omni: não é perdida (18/12/2026).
  const perdida = c.direcao === "entrada" && !c.atendida && !c.emOutroAparelho;
  const Icone = perdida
    ? PhoneMissed
    : c.direcao === "entrada"
      ? PhoneIncoming
      : PhoneOutgoing;
  const quando = horaSP(new Date(m.em));
  const texto = perdida
    ? "Chamada perdida"
    : c.emOutroAparelho
      ? "Ligação atendida em outro aparelho"
      : !c.atendida
        ? "Chamada não atendida"
        : c.direcao === "entrada"
          ? "Ligação recebida"
          : "Ligação feita";
  return (
    <div className="my-1 flex flex-col items-center gap-1">
      <p
        className={`flex items-center gap-1.5 rounded-full bg-superficie px-3 py-1 text-xs shadow-sm ${perdida ? "text-vermelho" : "text-muted"}`}
      >
        <Icone size={14} aria-hidden /> {texto}
        {c.segundos !== null &&
          ` · ${Math.floor(c.segundos / 60)}:${String(c.segundos % 60).padStart(2, "0")}`}{" "}
        · {quando}
      </p>
      {c.gravacao && (
        <audio
          controls
          preload="none"
          src={`/api/chamadas/gravacoes/${c.id}`}
          className="h-8 max-w-full"
        />
      )}
      <ResumoChamada
        callId={c.id}
        resumo={c.resumo}
        situacao={c.resumoSituacao}
        temTranscricao={c.temTranscricao}
        compacto
        podePedir={c.minha && c.gravacao}
        podeRegistrar={c.minha}
      />
    </div>
  );
}

/** Marcação clicada: abre (ou cria) a conversa com a pessoa no mesmo número. */
/**
 * Marcação ou telefone escrito na mensagem: abre a conversa com o número (o servidor confere se ele
 * tem WhatsApp; sem, avisa). `telefone`: dígitos com o DDI — o "+" na frente não deixa o DDI de
 * outro país virar DDD do Brasil.
 */
async function abrirConversaComTelefone(numberId: string, telefone: string) {
  try {
    const r = await abrirConversaNova({ data: { numberId, telefone: `+${telefone}`, nome: null } });
    window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId }));
  } catch (e) {
    void avisar(e instanceof Error && e.message ? e.message : "Não deu para abrir a conversa. Tente de novo.");
  }
}

/** Aviso do WhatsApp no meio da conversa ("Fulano adicionou você ao grupo"): não é mensagem de ninguém. */
function LinhaDeAviso({ texto }: { texto: string | null }) {
  return (
    <p className="my-1 text-center">
      <span className="inline-block max-w-full break-words rounded-lg bg-superficie px-2.5 py-1 text-xs text-muted shadow-sm">{texto}</span>
    </p>
  );
}

function Balao({
  m,
  grupo,
  numberId,
  meuTelefone = null,
  inicio = true,
  onAutor,
}: {
  m: MensagemWhatsApp;
  grupo: boolean;
  /** Meu número em que abre a conversa da marcação ou do telefone clicado; sem ele, ficam como texto. */
  numberId?: string;
  /** Telefone do meu número (o DDD do número escrito sem DDD). */
  meuTelefone?: string | null;
  /** Primeira de uma sequência da mesma pessoa (grupo: o nome; a foto fica ao lado da sequência). */ inicio?: boolean;
  /** Grupo: tocar no nome de quem escreveu abre os dados da pessoa ao lado. */
  onAutor?: () => void;
}) {
  if (m.chamada) return <LinhaDeChamada m={m} />;
  if (m.tipo === "aviso") return <LinhaDeAviso texto={m.texto} />;
  const comAutor = grupo && !m.deMim;
  const acoes = useAcoes();
  // Número escrito sem DDD: o DDD de quem escreveu (eu, o contato ou o autor no grupo); sem ele, o meu.
  const conversaDoBalao = acoes?.conversa;
  const telefoneDeQuemEscreveu = m.deMim
    ? conversaDoBalao?.podeResponder
      ? meuTelefone
      : null
    : grupo
      ? telefoneDoJid(m.autorId)
      : (conversaDoBalao?.telefone ?? null);
  const dddPadrao = dddDoTelefone(telefoneDeQuemEscreveu) ?? dddDoTelefone(meuTelefone);
  const selecionando = Boolean(acoes?.selecionadas);
  const marcada = Boolean(m.waId && acoes?.selecionadas?.has(m.waId));
  const favorita = Boolean(m.waId && acoes?.detalhes?.favoritas.includes(m.waId));
  const Icone = ICONE_TIPO[m.tipo];
  const temMidia =
    ["imagem", "figurinha", "audio", "video", "documento"].includes(m.tipo) &&
    !m.ensaio;
  const empresa = m.detalhe?.empresa;
  const metaAi = m.detalhe?.metaAi;
  // Localização e cartão de contato com o que vieram (0097): o cartão no lugar do rótulo e do texto.
  const cartao =
    m.tipo === "localizacao" && m.detalhe?.localizacao ? (
      <Localizacao l={m.detalhe.localizacao} deMim={m.deMim && !m.ensaio} />
    ) : m.tipo === "contato" && m.detalhe?.contatos?.length ? (
      <CartaoDeContato contatos={m.detalhe.contatos} deMim={m.deMim && !m.ensaio} />
    ) : m.tipo === "enquete" && m.detalhe?.enquete ? (
      <Enquete pergunta={m.texto} e={m.detalhe.enquete} votos={m.votos ?? []} deMim={m.deMim && !m.ensaio} mensagemId={/^[0-9a-f-]{36}$/i.test(m.id) ? m.id : undefined} />
    ) : null;
  return (
    <div
      className={`group/linha flex gap-2 ${m.deMim ? "justify-end" : "justify-start"} ${m.pendente ? "motion-safe:animate-[omni-entrar_160ms_ease-out]" : ""} ${selecionando && m.waId ? "cursor-pointer" : ""} ${marcada ? "rounded-md bg-azul/10" : ""}`}
      onClick={selecionando && m.waId ? () => acoes?.alternarSelecao(m) : undefined}
      // Arrastar de uma mensagem a outra seleciona as do caminho (ArrastarParaSelecionar.ts).
      {...(m.waId ? { [ATRIBUTO_SELECIONAVEL]: m.waId } : {})}
    >
      {selecionando && m.waId && <input type="checkbox" readOnly checked={marcada} aria-label="Selecionar mensagem" className={`mt-2 ${m.deMim ? "order-first mr-auto" : ""}`} />}
      <div className={`flex min-w-0 max-w-[80%] flex-col ${m.deMim ? "items-end" : "items-start"}`}>
      <MenuDaMensagem m={m}>
      <div
        className={`max-w-full rounded-lg px-3 py-2 text-sm shadow-sm ${
          m.ensaio
            ? "border border-dashed border-floresta bg-superficie"
            : m.deMim
              ? "bg-floresta text-white"
              : "bg-superficie"
        }`}
      >
        {comAutor && inicio && m.autor && (
          <p className="mb-0.5 flex text-xs font-semibold" style={{ color: corDoAutor(m.autorId ?? m.autor) }}>
            {onAutor ? (
              <button type="button" onClick={onAutor} title={`Dados de ${m.autor}`} className="group/autor flex min-w-0 cursor-pointer items-baseline gap-2 text-left">
                <span className="underline-offset-2 group-hover/autor:underline">{m.autor}</span>
                {m.autorPerfil && <span className="truncate font-normal text-muted">~ {m.autorPerfil}</span>}
              </button>
            ) : (
              <span className="flex min-w-0 items-baseline gap-2">
                <span>{m.autor}</span>
                {m.autorPerfil && <span className="truncate font-normal text-muted">~ {m.autorPerfil}</span>}
              </span>
            )}
          </p>
        )}
        {m.ensaio && (
          <p className="mb-0.5 text-xs font-semibold text-floresta-texto">
            Ensaio: registrada no Omni, não enviada
          </p>
        )}
        {m.encaminhada && !m.apagada && (
          <p className={`mb-0.5 flex items-center gap-1 text-xs italic ${m.deMim ? "text-white/75" : "text-muted"}`}>
            <Forward size={12} aria-hidden /> Encaminhada
          </p>
        )}
        {!m.apagada && metaAi && <AvisoDaMetaAi deMim={m.deMim && !m.ensaio} />}
        {!m.apagada && <CitacaoNoBalao m={m} />}
        {m.apagada && (
          <p className={`flex items-center gap-1.5 italic ${m.deMim ? "text-white/80" : "text-muted"}`}>
            <Ban size={14} aria-hidden /> {m.deMim ? "Você apagou esta mensagem" : "Mensagem apagada"}
          </p>
        )}
        {!m.apagada && temMidia && <Midia m={m} />}
        {!m.apagada && cartao}
        {!m.apagada && m.tipo !== "texto" && !temMidia && !cartao && (
          <p
            className={`flex items-center gap-1 text-xs ${m.deMim ? "text-white/80" : "text-muted"}`}
          >
            {Icone && <Icone size={14} aria-hidden />} {ROTULO_TIPO[m.tipo]}
            {m.arquivo ? `: ${m.arquivo}` : ""}
          </p>
        )}
        {!m.apagada && m.tipo === "texto" && primeiroLink(m.texto) && <PreviaDoLink url={primeiroLink(m.texto)!} deMim={m.deMim && !m.ensaio} />}
        {/* Mensagem de empresa (robô de atendimento): título, texto, rodapé e, depois da hora, os botões ou a lista. */}
        {!m.apagada && empresa && <TituloDeEmpresa e={empresa} />}
        {!m.apagada && m.texto && !cartao && (
          <TextoComLinks
            texto={m.texto}
            deMim={m.deMim && !m.ensaio}
            mencoes={m.mencoes}
            onMencao={numberId ? (x) => {
                    if (x.telefone) void abrirConversaComTelefone(numberId, x.telefone);
                  } : undefined}
            onTelefone={numberId ? (t) => abrirConversaComTelefone(numberId, t) : undefined}
            dddPadrao={dddPadrao}
          />
        )}
        {!m.apagada && empresa && <RodapeDeEmpresa e={empresa} deMim={m.deMim && !m.ensaio} />}
        {!m.apagada && metaAi?.fontes && <FontesDaMetaAi fontes={metaAi.fontes} deMim={m.deMim && !m.ensaio} />}
        <p
          className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${m.deMim && !m.ensaio ? "text-white/70" : "text-muted"}`}
        >
          {favorita && <Star size={11} aria-label="Favorita" className="fill-current" />}
          {m.editada && !m.apagada && <span className="italic">Editada</span>}
          {horaSP(new Date(m.em))}
          {m.deMim && m.status === "lida" && (
            // Azul como no WhatsApp (claro, para ler sobre o verde do balão).
            <CheckCheck size={15} strokeWidth={2.4} aria-label="Lida" className="text-sky-300" />
          )}
          {m.deMim && m.status === "entregue" && (
            <CheckCheck
              size={14}
              aria-label="Entregue"
              className="opacity-60"
            />
          )}
          {m.pendente && <Clock size={13} aria-label="Enviando" className="opacity-70" />}
          {m.deMim && m.status === "enviada" && (
            <Check size={14} aria-label="Enviada" className="opacity-60" />
          )}
        </p>
        {!m.apagada && empresa && (empresa.botoes?.length || empresa.lista) ? <OpcoesDeEmpresa m={m} e={empresa} /> : null}
      </div>
      </MenuDaMensagem>
      {!m.apagada && <FalhaAoBaixar chave={m.id} className="mt-1" />}
      <ReacoesDoBalao m={m} />
      </div>
    </div>
  );
}

export function PainelConversa({
  conversa,
  onVoltar,
  naMissao = false,
  onConcluida,
  contato,
}: {
  conversa: ConversaResumo;
  onVoltar: () => void;
  naMissao?: boolean;
  /** Depois de concluir: a tela principal passa para a próxima conversa. */
  onConcluida?: () => void;
  /**
   * Caixa única: o contato da agenda da empresa (e-mails ligados a este telefone).
   * Os e-mails da própria caixa com ele entram na linha do tempo, entre as mensagens.
   */
  contato?: { id: string | null; enderecos: string[]; onAbrirEmail: (graphId: string) => void; onEscreverEmail: (para: string) => void };
}) {
  const concluir = useConcluirConversa();
  const abrirDados = useAbrirDados();
  const fundo = useFundoDaConversa(conversa.id);
  // Marcação ou telefone clicado nas mensagens abre a conversa no meu número: o desta conversa, se
  // é meu; senão (grupo visto pela missão), o meu, se houver.
  const meu = useMeuWhatsApp();
  const meuNumero = meu.data?.disponivel ? meu.data.numero : null;
  const numeroParaConversar = conversa.podeResponder ? conversa.numero.id : meuNumero?.id;
  const meuTelefone = meuNumero?.telefone ?? null;
  // Ligações com o contato (conversa com pessoa, com número): aba à parte.
  const temLigacoes = !conversa.grupo && Boolean(conversa.telefone);
  const [aba, setAba] = useState<"mensagens" | "ligacoes">("mensagens");
  useEffect(() => setAba("mensagens"), [conversa.id]);
  // Arquivos soltos sobre esta conversa na lista: volta às mensagens (a caixa abre a prévia do envio).
  useEffect(() => ouvirAnexos((chatId) => chatId === conversa.id && setAba("mensagens")), [conversa.id]);
  const ligacoes = useLigacoesDaConversa(conversa.id, temLigacoes);
  const q = useQuery({
    queryKey: ["whatsapp", "mensagens", conversa.id],
    queryFn: () => mensagensDaConversa({ data: { chatId: conversa.id } }),
    // Já vista: aparece na hora; o tempo real (e esta releitura) trazem o que mudou.
    staleTime: 15_000,
    // Rede de segurança do tempo real, como na lista (só com a janela à vista).
    refetchInterval: 30_000,
  });
  // Histórico baixado neste aparelho (só o dono do número): junta com o servidor sem repetir.
  const aparelho = useMensagensDoAparelho(conversa.id, conversa.numero.id, conversa.podeResponder, conversa.apagadaAte ?? null);
  const doServidor = new Set((q.data ?? []).map((m) => m.waId).filter(Boolean));
  // Reações, favoritas, fixadas e as apagadas só para mim (0087).
  const detalhes = useDetalhesDaConversa(conversa.id);
  const ocultas = new Set(detalhes.data?.ocultas ?? []);
  // Temporárias vencidas não aparecem (o histórico do aparelho pode ainda tê-las).
  const agoraISO = new Date().toISOString();
  const mensagens = q.data
    ? [...q.data, ...aparelho.mensagens.filter((m) => !doServidor.has(m.waId))]
        .filter((m) => (!m.waId || !ocultas.has(m.waId)) && (!m.expiraEm || m.expiraEm > agoraISO))
        .sort((a, b) => a.em.localeCompare(b.em))
    : undefined;
  // Presença (online, digitando, visto por último) de quem está na conversa, como no WhatsApp Web.
  usePresencaNaConversa(conversa.id);
  // Quem já escreveu no grupo: o nome da agenda, senão o de perfil (quem não está salvo).
  const autores = new Map((mensagens ?? []).flatMap((m) => (m.autorId && m.autor ? [[m.autorId, { nome: m.autor, perfil: m.autorPerfil ?? null }] as const] : [])));
  const presenca = usePresencaDoAlto(conversa.id, conversa.grupo, (jid) => {
    const a = autores.get(jid);
    return a ? (a.perfil ?? a.nome) : null;
  });
  // Arrastar arquivos para a conversa: vão para a caixa de escrever.
  const anexar: AnexarNaCaixa = useRef(null);
  const soltar = useSoltarNaConversa(conversa.podeResponder, anexar);
  // Ações nas mensagens (como no WhatsApp Web).
  const [respondendo, setRespondendo] = useState<MensagemWhatsApp | null>(null);
  const [editando, setEditando] = useState<MensagemWhatsApp | null>(null);
  const [encaminhando, setEncaminhando] = useState<MensagemWhatsApp[] | null>(null);
  const [selecionadas, setSelecionadas] = useState<Set<string> | null>(null);
  // Clicar numa mensagem e arrastar até outra seleciona as do caminho (como num gerenciador de arquivos).
  const arrastar = useArrastarParaSelecionar({ ativo: aba === "mensagens", selecionadas, definir: setSelecionadas });
  // Grupo: tocar no nome ou na foto de quem escreveu abre os dados da pessoa ao lado (17/12/2026). Com a
  // seleção aberta, o toque marca a mensagem, como no resto do balão.
  const abrirPessoa = (jid: string | null | undefined) => {
    if (!conversa.grupo || !abrirDados || selecionadas || !jid || !JID_DE_PESSOA.test(jid)) return undefined;
    const a = autores.get(jid);
    return () =>
      abrirDados({ pessoa: { chatId: conversa.id, jid, nome: a?.nome ?? null, perfil: a?.perfil ?? null, numberId: conversa.numero.id, numeroParaConversar: numeroParaConversar ?? null } });
  };
  // Esc desfaz a seleção, como no WhatsApp Web — depois do que estiver por cima dela: diálogo, menu da
  // mensagem ou a caixa de escrever, que trata o Esc dela (sair da edição) antes.
  useEffect(() => {
    if (!selecionadas) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open], [role='menu']")) return;
      e.preventDefault();
      setSelecionadas(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [selecionadas]);
  const [avisoAcao, setAvisoAcao] = useState<string | null>(null);
  useEffect(() => {
    // "Responder em particular" (mensagem do grupo): a conversa abre já respondendo.
    setRespondendo(respostaPendente(conversa.id));
    setEditando(null);
    setSelecionadas(null);
  }, [conversa.id]);
  useEffect(() => {
    if (!avisoAcao) return;
    const t = setTimeout(() => setAvisoAcao(null), 4000);
    return () => clearTimeout(t);
  }, [avisoAcao]);
  const todasAsConversas = useConversas(Boolean(encaminhando));
  const acoes = {
    conversa,
    detalhes: detalhes.data,
    mensagens: mensagens ?? [],
    // Responder e editar (na caixa de escrever) não vão juntos: um tira o outro.
    responder: (m: MensagemWhatsApp) => (setEditando(null), setRespondendo(m)),
    editar: (m: MensagemWhatsApp) => (setRespondendo(null), setEditando(m)),
    encaminhar: (ms: MensagemWhatsApp[]) => setEncaminhando(ms),
    selecionadas,
    alternarSelecao: (m: MensagemWhatsApp) => {
      if (!m.waId) return;
      const nova = new Set(selecionadas ?? []);
      if (nova.has(m.waId)) nova.delete(m.waId);
      else nova.add(m.waId);
      setSelecionadas(nova);
    },
    irPara: (waId: string) => {
      const alvo = mensagens?.find((m) => m.waId === waId);
      const el = alvo ? document.querySelector<HTMLElement>(`[data-msg="${CSS.escape(alvo.id)}"]`) : null;
      if (!el) return setAvisoAcao("Essa mensagem não está carregada.");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.animate([{ backgroundColor: "rgba(56,139,253,0.25)" }, { backgroundColor: "transparent" }], { duration: 1600 });
    },
    aviso: setAvisoAcao,
  };
  // Pesquisar mensagens (painel ao lado): tocar no resultado traz a mensagem para a vista.
  const irParaRef = useRef(acoes.irPara);
  irParaRef.current = acoes.irPara;
  // Aberta a partir das mensagens favoritas: vai até a mensagem quando ela carregar.
  const totalCarregado = mensagens?.length ?? 0;
  // (A do histórico do aparelho pode chegar depois: espera um pouco antes de dizer que não achou.)
  useEffect(() => {
    const waId = irParaPendente(conversa.id);
    if (!waId || !q.data) return;
    const achou = mensagens?.some((m) => m.waId === waId);
    const t = setTimeout(() => {
      irParaFeito(conversa.id);
      irParaRef.current(waId);
    }, achou ? 250 : 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa.id, q.data, totalCarregado]);
  // Atalhos do teclado na conversa aberta (como no WhatsApp Web).
  const [silenciarAberto, setSilenciarAberto] = useState(false);
  const marcarPorAtalho = useMarcarConversaLida();
  const qcAtalhos = useQueryClient();
  const atalhoRef = useRef<(acao: string) => void>(() => undefined);
  atalhoRef.current = (acao) => {
    if (acao === "arquivar") {
      concluir.mutate({ conversa, concluir: !conversa.concluida });
      if (!conversa.concluida) onConcluida?.();
    } else if (acao === "nao-lida" && conversa.podeResponder) {
      marcarPorAtalho.mutate({ chatId: conversa.id, lida: false });
      onVoltar(); // fechada, para não voltar a lida na hora
    } else if (acao === "silenciar" && conversa.podeResponder) {
      setSilenciarAberto(true);
    } else if (acao === "fixar") {
      void fixarConversa({ data: { chatId: conversa.id, fixar: !conversa.fixadaEm } })
        .catch((e: unknown) => setAvisoAcao(e instanceof Error ? e.message : "Não foi possível fixar."))
        .finally(() => void qcAtalhos.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }));
    }
  };
  useEffect(() => ouvirAtalho((a) => atalhoRef.current(a)), []);
  useEffect(() => {
    const ir = (e: Event) => {
      const d = (e as CustomEvent<{ chatId: string; waId: string }>).detail;
      if (d?.chatId === conversa.id) irParaRef.current(d.waId);
    };
    window.addEventListener("omni:ir-para-mensagem", ir);
    return () => window.removeEventListener("omni:ir-para-mensagem", ir);
  }, [conversa.id]);
  const enderecos = contato?.enderecos ?? [];
  const emails = useQuery({
    queryKey: ["unica", "emails", enderecos.join(",")],
    queryFn: () => emailsDoContato({ data: { enderecos } }),
    enabled: enderecos.length > 0,
  });
  const [vincular, setVincular] = useState(false);
  // Linha do tempo: WhatsApp e e-mail por data. Com mensagens antigas ainda por carregar,
  // os e-mails mais antigos que a primeira mensagem esperam (não ficam fora de ordem).
  const primeira = mensagens?.[0]?.em;
  const itens: Array<{ k: "wa"; em: string; id: string; m: MensagemWhatsApp } | { k: "email"; em: string; id: string; e: EmailDoContato }> | undefined = mensagens
    ? [
        ...mensagens.map((m) => ({ k: "wa" as const, em: m.em, id: m.id, m })),
        ...(emails.data ?? []).filter((e) => !aparelho.haMais || !primeira || e.em >= primeira).map((e) => ({ k: "email" as const, em: e.em, id: `email-${e.id}`, e })),
      ].sort((a, b) => a.em.localeCompare(b.em))
    : undefined;
  // Como no WhatsApp: abre na primeira não lida; seta para as novas ou para o fim.
  // Lida (0075): abrir e ler até o fim marcam a conversa como lida para esta pessoa.
  const marcarLida = useMarcarConversaLida();
  // Até onde estava lida quando a conversa foi aberta (abrir já marca como lida).
  const lidaNaAbertura = useRef(conversa.lidaAte);
  const lidaAte = lidaNaAbertura.current ? Date.parse(lidaNaAbertura.current) : -Infinity;
  const ultimaMarcacao = useRef(0);
  const lerTudo = () => {
    if (!conversa.podeResponder || Date.now() - ultimaMarcacao.current < 5_000) return;
    ultimaMarcacao.current = Date.now();
    marcarLida.mutate({ chatId: conversa.id, lida: true });
  };
  useEffect(() => {
    if (conversa.podeResponder && (conversa.naoLidas > 0 || conversa.marcadaNaoLida)) lerTudo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa.id]);
  const rolagem = useRolagemDoChat(
    `wa:${conversa.id}`,
    itens?.map((i) => ({
      id: i.id,
      em: i.em,
      deMim: i.k === "wa" ? i.m.deMim : i.e.pasta === "sentitems",
      // Não lida: do contato depois da última leitura; e-mail recebido não lido no Outlook.
      naoLida: i.k === "wa" ? !i.m.deMim && conversa.podeResponder && Date.parse(i.m.em) > lidaAte : i.e.pasta === "inbox" && !i.e.lido,
    })),
    { aoLerTudo: () => (conversa.naoLidas > 0 || conversa.marcadaNaoLida ? lerTudo() : undefined) },
  );
  return (
    <ProvedorDeAcoes value={acoes}>
    <div className="relative flex min-h-0 flex-1 flex-col" {...soltar.props}>
      {soltar.sobre && (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-floresta bg-superficie/90 text-lg font-semibold text-floresta-texto">
          Solte para anexar à mensagem
        </div>
      )}
      {avisoAcao && (
        <p role="status" className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-3 py-2 text-sm text-fundo shadow-lg">
          {avisoAcao}
        </p>
      )}
      {encaminhando && todasAsConversas.data && (
        <DialogoEncaminhar mensagens={encaminhando} conversas={todasAsConversas.data} deChatId={conversa.id} fechar={() => (setEncaminhando(null), setSelecionadas(null))} />
      )}
      {silenciarAberto && <DialogoSilenciar conversa={conversa} fechar={() => setSilenciarAberto(false)} />}
      <header className="flex items-center gap-3 border-b border-linha bg-superficie px-5 py-3">
        <button
          type="button"
          onClick={onVoltar}
          aria-label="Voltar para a lista"
          className="-ml-2 flex size-9 items-center justify-center rounded-md hover:bg-superficie-2 md:hidden"
        >
          <ArrowLeft size={20} />
        </button>
        {/* Como no WhatsApp Web: tocar na foto ou no nome abre os dados da conversa ao lado. */}
        <TopoClicavel foto={<FotoConversa c={conversa} tamanho="size-10" />}>
          <NomeDaConversa conversa={conversa} onAbrir={abrirDados ? () => abrirDados("dados") : undefined} />
          <p aria-live="polite" className={`truncate text-sm ${presenca?.escrevendo ? "font-medium text-floresta-texto" : "text-muted"}`}>
            {presenca ? (
              presenca.texto
            ) : (
              <>
                {conversa.grupo ? "Grupo" : (formatarTelefone(conversa.telefone) ?? "Contato")} · WhatsApp · {conversa.numero.rotulo}
              </>
            )}
          </p>
        </TopoClicavel>
        <div className="ml-auto flex items-center">
          {abrirDados && (
            <button
              type="button"
              onClick={() => abrirDados("busca")}
              aria-label="Pesquisar mensagens"
              title="Pesquisar mensagens"
              className="mr-1 inline-flex rounded-md p-2 text-muted hover:bg-superficie-2 hover:text-ink"
            >
              <Search size={18} />
            </button>
          )}
          <EscolherFundo chatId={conversa.id} />
        </div>
        {contato && enderecos.length > 0 && (
          <button
            type="button"
            title={`Escrever e-mail para ${enderecos[0]}`}
            aria-label={`Escrever e-mail para ${enderecos[0]}`}
            onClick={() => contato.onEscreverEmail(enderecos[0]!)}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-linha px-3 py-1.5 text-sm font-medium hover:bg-superficie-2"
          >
            <Mail size={18} aria-hidden /> <span className="hidden lg:inline">E-mail</span>
          </button>
        )}
        {!naMissao && !conversa.grupo && conversa.telefone && (
          <button
            type="button"
            aria-label="Vincular e-mail a este contato"
            title={enderecos.length ? `E-mails vinculados: ${enderecos.join(", ")}. Vincular outro` : "Vincular o e-mail deste contato (e-mails e WhatsApp juntos)"}
            onClick={() => setVincular(true)}
            className="flex items-center justify-center rounded-md border border-linha p-1.5 hover:bg-superficie-2"
          >
            <Link2 size={18} aria-hidden />
          </button>
        )}
        {!conversa.grupo && conversa.telefone && conversa.podeLigar && (
          <button
            type="button"
            aria-label="Ligar pelo meu WhatsApp"
            title="Ligar pelo meu WhatsApp"
            onClick={() => abrirChamada(conversa.numero.id, conversa.telefone!)}
            className="flex items-center gap-1.5 rounded-md border border-linha px-3 py-1.5 text-sm font-medium text-floresta-texto hover:bg-superficie-2"
          >
            <Phone size={18} /> <span className="hidden sm:inline">Ligar</span>
          </button>
        )}
        {!naMissao && (
          <button
            type="button"
            title={
              conversa.concluida
                ? "Reabrir: volta para a sua lista"
                : "Arquivar: sai da sua lista até chegar mensagem nova"
            }
            onClick={() => {
              concluir.mutate({ conversa, concluir: !conversa.concluida });
              if (!conversa.concluida) onConcluida?.();
            }}
            className="flex items-center gap-1.5 rounded-md border border-linha px-3 py-1.5 text-sm font-medium hover:bg-superficie-2"
          >
            {conversa.concluida ? (
              <ArchiveRestore size={18} aria-hidden />
            ) : (
              <Check size={18} aria-hidden />
            )}
            <span className="hidden sm:inline">
              {conversa.concluida ? "Desarquivar" : "Arquivar"}
            </span>
          </button>
        )}
      </header>
      {naMissao ? <VinculoNaMissao conversa={conversa} /> : <MissoesDaConversa conversa={conversa} />}
      {aba === "mensagens" && selecionadas && <BarraDeSelecao fechar={() => setSelecionadas(null)} />}
      {aba === "mensagens" && !selecionadas && <BarraDeFixadas />}
      {temLigacoes && (
        <div role="tablist" aria-label="Conversa" className="flex gap-1 border-b border-linha bg-superficie px-5">
          {(["mensagens", "ligacoes"] as const).map((a) => (
            <button
              key={a}
              type="button"
              role="tab"
              aria-selected={aba === a}
              onClick={() => setAba(a)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${aba === a ? "border-floresta text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {a === "mensagens" ? "Mensagens" : `Ligações${ligacoes.data?.ligacoes.length ? ` (${ligacoes.data.ligacoes.length})` : ""}`}
            </button>
          ))}
        </div>
      )}
      {aba === "ligacoes" && temLigacoes ? (
        <LigacoesDaConversa conversa={conversa} q={ligacoes} />
      ) : (
      <>
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={rolagem.caixa} onScroll={rolagem.aoRolar} onPointerDown={arrastar.onPointerDown} className={`min-h-0 flex-1 space-y-2 overflow-y-auto p-5 ${CLASSE_DO_FUNDO}`} style={estiloDoFundo(fundo)}>
        {q.isPending && <Carregando />}
        {q.isError && (
          <p className="text-center text-vermelho">
            Não foi possível carregar a conversa.
          </p>
        )}
        {aparelho.haMais && (
          <div className="text-center">
            <button type="button" onClick={aparelho.mais} className="rounded-md border border-linha bg-superficie px-3 py-1.5 text-sm hover:bg-superficie-2">
              Mostrar mensagens anteriores
            </button>
          </div>
        )}
        {itens &&
          blocosDaConversa(itens, { grupo: conversa.grupo, divisor: rolagem.divisor?.id ?? null, diaDe: separadorDoDia }).map(({ autor, itens: doBloco }) => {
            const [primeiro, ...resto] = doBloco;
            const item = primeiro!.item;
            const cabeca = (
              <>
                {primeiro!.novoDia && (
                  <p className="my-3 text-center">
                    <span className="rounded-full bg-superficie px-2.5 py-0.5 text-xs text-muted shadow-sm">{primeiro!.dia}</span>
                  </p>
                )}
                {rolagem.divisor?.id === item.id && <AvisoNaoLidas n={rolagem.divisor.n} />}
              </>
            );
            const balao = (x: (typeof itens)[number], inicio: boolean) =>
              x.k === "wa" ? (
                <Balao m={x.m} grupo={conversa.grupo} numberId={numeroParaConversar} meuTelefone={meuTelefone} inicio={inicio} onAutor={abrirPessoa(x.m.autorId)} />
              ) : (
                <CartaoEmail e={x.e} onAbrir={(id) => contato?.onAbrirEmail(id)} />
              );
            if (!autor)
              return (
                <div key={item.id} data-msg={item.id}>
                  {cabeca}
                  {balao(item, true)}
                </div>
              );
            // Grupo: a sequência da mesma pessoa num bloco, com a foto ao lado acompanhando a rolagem
            // até a última mensagem dela (lib/sequencias.ts).
            const foto = <FotoDoAutor chatId={conversa.id} autorId={autor.id} nome={autor.nome} />;
            const abrirAutor = abrirPessoa(autor.id);
            return (
              <div key={item.id} data-msg={item.id}>
                {cabeca}
                <div className="flex gap-2">
                  <div className="w-8 shrink-0">
                    <div className="sticky top-2">
                      {abrirAutor ? (
                        // Só pelo mouse ou toque: no teclado, o mesmo botão é o nome, no balão.
                        <button type="button" tabIndex={-1} onClick={abrirAutor} aria-label={`Dados de ${autor.nome ?? "quem escreveu"}`} className="foto-clicavel mt-0.5 block cursor-pointer rounded-full">
                          {foto}
                        </button>
                      ) : (
                        <div className="mt-0.5">{foto}</div>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {balao(item, true)}
                    {resto.map((x) => (
                      <div key={x.item.id} data-msg={x.item.id}>
                        {balao(x.item, false)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
      </div>
      <SetaParaBaixo visivel={!rolagem.noFim || rolagem.naoLidasAbaixo > 0} naoLidas={rolagem.naoLidasAbaixo} onClick={rolagem.descer} />
      </div>
      {conversa.podeResponder ? (
        conversa.bloqueada ? (
          <AvisoDeBloqueio conversa={conversa} />
        ) : (
        <CaixaDeEscrever
          conversa={conversa}
          respondendo={respondendo}
          onResposta={() => setRespondendo(null)}
          editando={editando}
          onEdicao={() => setEditando(null)}
          anexar={anexar}
          conhecidos={conversa.grupo ? [...autores].map(([jid, a]) => ({ jid, nome: a.nome, perfil: a.perfil, telefone: /^(\d{8,15})@s\.whatsapp\.net$/.exec(jid)?.[1] ?? null })) : []}
        />
        )
      ) : (
        <footer className="border-t border-linha bg-superficie px-5 py-3 text-sm text-muted">
          {conversa.numeroRemovido === "meu"
            ? "Esta conversa é do seu número antigo, que foi removido do Omni. Fica só para leitura."
            : conversa.numeroRemovido
              ? `Esta conversa é de um número removido do Omni (${conversa.numero.rotulo}). Fica só para leitura.`
              : `Você acompanha esta conversa pela missão. Responde quem acompanha o número ${conversa.numero.rotulo}.`}
        </footer>
      )}
      </>
      )}
      {vincular && conversa.telefone && (
        <VincularContato nome={conversa.nome} telefone={conversa.telefone} contatoId={contato?.id ?? null} fechar={() => setVincular(false)} />
      )}
    </div>
    </ProvedorDeAcoes>
  );
}

/** Aba Ligações da conversa: as ligações com este contato, com gravação, resumo e transcrição. */
function LigacoesDaConversa({ conversa, q }: { conversa: ConversaResumo; q: ReturnType<typeof useLigacoesDaConversa> }) {
  if (q.isPending) return <Carregando className="p-5" />;
  if (q.isError) return <FalhaAoCarregar mensagem="Não foi possível carregar as ligações." consulta={q} />;
  if (!q.data.ligacoes.length)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted">
        <Phone size={28} strokeWidth={1.6} aria-hidden />
        <p>Nenhuma ligação com este contato ainda.</p>
      </div>
    );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <ul className="divide-y divide-linha rounded-xl border border-linha bg-superficie">
        {q.data.ligacoes.map((c) => (
          <ItemDeLigacao
            key={c.id}
            c={c}
            pessoas={q.data.pessoas}
            naConversa
            podeLigar={conversa.podeLigar}
            aoLigar={() => abrirChamada(c.numeroId, c.telefone)}
          />
        ))}
      </ul>
    </div>
  );
}

function useLigacoesDaConversa(chatId: string, ativo: boolean) {
  return useQuery({ queryKey: ["chamadas", "conversa", chatId], queryFn: () => ligacoesDaConversa({ data: { chatId } }), enabled: ativo, refetchInterval: 60_000 });
}

const confirmarDesvincular = (grupo: string, missao: string) =>
  confirmar(`Desvincular "${grupo}" da ${missao.replace(/\.+$/, "")}?`, {
    detalhe: 'O grupo sai da aba WhatsApp da missão e não volta a se ligar sozinho pelo nome. Dá para ligar de novo em "Ligar à missão".',
    confirmar: "Desvincular",
    perigo: true,
  });

/**
 * Dentro da missão (aba WhatsApp, também aberta pelas Conversas): desvincular o grupo da missão,
 * para quem responde pelo número (o banco só deixa ele). Fora da missão, a barra MissoesDaConversa.
 */
function VinculoNaMissao({ conversa }: { conversa: ConversaResumo }) {
  const qc = useQueryClient();
  const desligar = useMutation({
    mutationFn: (missionId: string) => ligarConversaMissao({ data: { chatId: conversa.id, missionId, ligar: false } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp"] }),
  });
  if (!conversa.podeResponder || !conversa.missoes.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-linha bg-superficie px-5 py-1.5 text-xs text-muted">
      <Link2 size={13} aria-hidden />
      {conversa.missoes.map((m) => (
        <span key={m.id} className="flex items-center gap-1.5">
          Ligado à {m.titulo}
          <button
            type="button"
            disabled={desligar.isPending}
            onClick={async () => (await confirmarDesvincular(conversa.nome, m.titulo)) && desligar.mutate(m.id)}
            className="rounded border border-linha px-1.5 py-0.5 font-medium text-ink hover:border-vermelho hover:text-vermelho disabled:opacity-60"
          >
            Desvincular
          </button>
        </span>
      ))}
      {desligar.isError && <span className="text-vermelho">{(desligar.error as Error).message}</span>}
    </div>
  );
}

/** Missões ligadas à conversa (normalmente o grupo da missão); liga e desliga quem acompanha o número. */
function MissoesDaConversa({ conversa }: { conversa: ConversaResumo }) {
  const qc = useQueryClient();
  const [escolhendo, setEscolhendo] = useState(false);
  const missoes = useQuery({
    queryKey: ["missoes"],
    queryFn: () => listMissoes(),
    enabled: escolhendo,
  });
  const ligar = useMutation({
    mutationFn: (v: { missionId: string; ligar: boolean }) =>
      ligarConversaMissao({ data: { chatId: conversa.id, ...v } }),
    onSuccess: () => {
      setEscolhendo(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp"] });
    },
  });
  const recusar = useMutation({
    mutationFn: (missionId: string) =>
      recusarSugestaoMissao({ data: { chatId: conversa.id, missionId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp"] }),
  });
  if (!conversa.missoes.length && !conversa.podeResponder) return null;
  return (
    <>
      {conversa.sugestoes.map((m) => (
        <div
          key={m.id}
          className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie-2 px-5 py-2 text-sm"
        >
          <Lightbulb size={14} aria-hidden className="text-floresta-texto" />
          <span>
            O nome do grupo cita a <b>{m.titulo}</b>. Ligar este grupo à missão?
          </span>
          <button
            type="button"
            disabled={ligar.isPending}
            onClick={() => ligar.mutate({ missionId: m.id, ligar: true })}
            className="rounded-md bg-floresta px-2 py-0.5 text-white"
          >
            Ligar
          </button>
          <button
            type="button"
            disabled={recusar.isPending}
            onClick={() => recusar.mutate(m.id)}
            className="rounded-md border border-linha px-2 py-0.5 hover:bg-superficie"
          >
            Não é
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie px-5 py-2 text-sm">
        <Link2 size={14} aria-hidden className="text-muted" />
        {conversa.missoes.map((m) => (
          <span
            key={m.id}
            className="flex items-center gap-1 rounded-full bg-superficie-2 px-2 py-0.5"
          >
            {m.titulo}
            {conversa.podeResponder && (
              <button
                type="button"
                aria-label={`Desvincular de ${m.titulo}`}
                title="Desvincular da missão"
                onClick={async () => (await confirmarDesvincular(conversa.nome, m.titulo)) && ligar.mutate({ missionId: m.id, ligar: false })}
                className="text-muted hover:text-vermelho"
              >
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!conversa.missoes.length && (
          <span className="text-muted">Não ligada a nenhuma missão.</span>
        )}
        {conversa.podeResponder &&
          (escolhendo ? (
            <select
              autoFocus
              aria-label="Escolher a missão"
              defaultValue=""
              onChange={(e) =>
                e.target.value &&
                ligar.mutate({ missionId: e.target.value, ligar: true })
              }
              className="max-w-72 rounded-md border border-linha bg-superficie-2 px-2 py-1"
            >
              <option value="">
                {missoes.isPending ? "Carregando missões…" : "Escolha a missão"}
              </option>
              {missoes.data
                ?.filter((m) => !conversa.missoes.some((x) => x.id === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} - {m.clientName}
                  </option>
                ))}
            </select>
          ) : (
            <button
              type="button"
              onClick={() => setEscolhendo(true)}
              className="rounded-md border border-linha px-2 py-0.5 hover:bg-superficie-2"
            >
              Ligar à missão
            </button>
          ))}
        {ligar.isError && (
          <span className="text-vermelho">
            {(ligar.error as Error).message}
          </span>
        )}
      </div>
    </>
  );
}

export function useWhatsAppDaMissao(missionId: string) {
  return useQuery({
    queryKey: ["whatsapp", "missao", missionId],
    queryFn: () => conversasDaMissao({ data: { missionId } }),
  });
}

/** Aba WhatsApp da missão: os grupos ligados a ela (quem vê o Interno lê; responde quem acompanha o número). */
export function WhatsAppDaMissao({ missionId }: { missionId: string }) {
  const q = useWhatsAppDaMissao(missionId);
  const [aberta, setAberta] = useState<string | null>(null);
  // Arquivos soltos sobre um grupo desta missão na lista: abre nele (a caixa abre a prévia do envio),
  // também quando a missão tem mais de um grupo.
  useEffect(() => {
    const doGrupo = q.data?.find((c) => anexosEsperando(c.id));
    if (doGrupo) setAberta(doGrupo.id);
  }, [q.data]);
  useEffect(() => ouvirAnexos((chatId) => q.data?.some((c) => c.id === chatId) && setAberta(chatId)), [q.data]);
  if (q.isPending) return <Carregando className="p-5" />;
  if (q.isError)
    return (
      <p className="p-5 text-sm text-vermelho">
        Não foi possível carregar o WhatsApp da missão.
      </p>
    );
  // O mesmo grupo aparece uma vez por número de quem está nele: fica um só, de preferência o meu
  // (posso responder), de um número não removido, e o mais recente.
  const porGrupo = new Map<string, ConversaResumo>();
  for (const c of q.data) {
    if (copiaMelhor(c, porGrupo.get(c.jid))) porGrupo.set(c.jid, c);
  }
  const conversas = [...porGrupo.values()];
  const atual =
    conversas.find((c) => c.id === aberta) ??
    (conversas.length === 1 ? conversas[0] : undefined);
  if (atual)
    return (
      <PainelConversa
        key={atual.id}
        conversa={atual}
        naMissao
        onVoltar={() => setAberta(null)}
      />
    );
  return (
    <div className="flex-1 overflow-y-auto p-5">
      <p className="mb-3 text-sm text-muted">
        Grupos do WhatsApp ligados a esta missão.
      </p>
      <ListaConversas
        conversas={conversas}
        selecionada={null}
        onSelecionar={setAberta}
        busca=""
      />
    </div>
  );
}

/**
 * Foto do contato ou do grupo (pelo servidor do Omni); sem foto ou se falhar, iniciais ou o ícone do grupo.
 * Quem tem status nas últimas 24 h ganha o anel verde, como no WhatsApp (07/12/2026).
 */
export function FotoConversa({
  c,
  tamanho,
}: {
  c: { id?: string; foto: string | null; grupo: boolean; nome: string };
  tamanho: string;
}) {
  const status = useStatusDaConversa(c.grupo ? null : c.id);
  if (!status) return <Avatar src={c.foto} nome={c.nome} grupo={c.grupo} tamanho={tamanho} />;
  return (
    <AnelDeStatus naoVistos={status.naoVistos} tamanho={tamanho}>
      <Avatar src={c.foto} nome={c.nome} grupo={c.grupo} tamanho="size-full" />
    </AnelDeStatus>
  );
}

/**
 * Conectar o próprio WhatsApp (0055): cria o número da pessoa, se ainda não houver,
 * e mostra o QR code, que se renova sozinho até o celular conectar.
 * Só depois de a pessoa pedir (botão, ou `automatico` quando ela já clicou para
 * conectar): abrir Conversas não pode criar o número de quem não usa WhatsApp.
 */
export function ConectarWhatsApp({ onFechar, automatico = false }: { onFechar?: () => void; automatico?: boolean }) {
  const qc = useQueryClient();
  const [pediu, setPediu] = useState(automatico);
  const q = useQuery({
    queryKey: ["whatsapp", "conectar"],
    queryFn: () => conectarMeuWhatsApp(),
    enabled: pediu,
    refetchInterval: (consulta) =>
      consulta.state.data?.estado === "conectado" || consulta.state.error
        ? false
        : 5_000,
    refetchIntervalInBackground: false,
    retry: false,
    gcTime: 0,
  });
  const conectado = q.data?.estado === "conectado";
  useEffect(() => {
    if (!conectado) return;
    void qc.invalidateQueries({ queryKey: ["whatsapp", "meu"] });
    void qc.invalidateQueries({ queryKey: ["whatsapp", "meus"] });
    void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
  }, [conectado, qc]);
  return (
    <section
      aria-labelledby="titulo-conectar"
      className="flex flex-1 flex-col items-center gap-4 px-5 py-6 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-floresta text-white">
        <Smartphone size={22} aria-hidden />
      </span>
      <div className="space-y-1">
        <h2 id="titulo-conectar" className="text-lg font-semibold">
          {conectado ? "WhatsApp conectado" : "Conecte seu WhatsApp"}
        </h2>
        <p className="text-sm text-muted">
          {conectado
            ? `Pronto${q.data?.telefone ? `: ${formatarTelefone(q.data.telefone) ?? q.data.telefone}` : ""}. As mensagens novas passam a aparecer aqui.`
            : "As conversas do seu número aparecem aqui, e só você as vê."}
        </p>
      </div>
      {!conectado && !pediu && (
        <>
          <p className="max-w-xs text-sm text-muted">
            Use o WhatsApp do seu celular pelo Omni: ler e responder as conversas, ligar e atender. Se você não usa o WhatsApp no trabalho, pode
            ignorar.
          </p>
          <button
            type="button"
            onClick={() => setPediu(true)}
            className="flex items-center gap-2 rounded-md bg-floresta px-4 py-2 font-medium text-white hover:bg-floresta-escura"
          >
            <QrCode size={18} aria-hidden /> Conectar meu WhatsApp
          </button>
        </>
      )}
      {!conectado && pediu && (
        <>
          <ol className="max-w-xs list-decimal space-y-1 pl-5 text-left text-sm">
            <li>No seu celular, abra o WhatsApp.</li>
            <li>
              Toque em <b>⋮ → Dispositivos conectados → Conectar dispositivo</b>{" "}
              (no iPhone: <b>Configurações → Dispositivos conectados</b>).
            </li>
            <li>Aponte a câmera para o código abaixo.</li>
          </ol>
          <div className="flex size-60 items-center justify-center rounded-md bg-white p-2">
            {q.isPending && (
              <p className="text-sm text-neutral-600">Gerando o QR code…</p>
            )}
            {q.data?.imagem && (
              <img
                src={q.data.imagem}
                alt="QR code para conectar o seu WhatsApp"
                className="size-full"
              />
            )}
            {q.data && !q.data.imagem && (
              <p className="text-sm text-neutral-600">
                Gerando um novo código…
              </p>
            )}
            {q.isError && (
              <p className="px-2 text-sm text-vermelho">
                {q.error instanceof Error
                  ? q.error.message
                  : "Não foi possível gerar o QR code."}
              </p>
            )}
          </div>
          {q.isError && <TentarDeNovo tentar={() => q.refetch()} tentando={q.isFetching} falhou={q.isError} />}
          <p className="max-w-xs text-xs text-muted">
            O código muda sozinho a cada poucos segundos. Não mostre esta tela a
            ninguém: quem ler o código conecta o seu número.
          </p>
        </>
      )}
      {onFechar && (
        <button
          type="button"
          onClick={onFechar}
          className="text-sm text-muted hover:underline"
        >
          {conectado ? "Fechar" : "Agora não"}
        </button>
      )}
    </section>
  );
}

/** Nome no cabeçalho; em conversa com pessoa, o dono do número pode dar ou trocar o nome (0057). */
function NomeDaConversa({ conversa, onAbrir }: { conversa: ConversaResumo; /** Tocar no nome abre os dados da conversa. */ onAbrir?: () => void }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // Adicionar/editar contato (0088): com o número, salva na agenda do celular (como no WhatsApp Web).
  const salvar = useMutation({
    mutationFn: async (nome: string) =>
      conversa.telefone
        ? salvarContatoWhatsApp({ data: { numberId: conversa.numero.id, telefone: conversa.telefone, nome, chatId: conversa.id } })
        : renomearContato({ data: { chatId: conversa.id, nome } }).then(() => ({ noCelular: false, aviso: null as string | null })),
    onSuccess: (r) => {
      setEditando(false);
      setAviso(r.noCelular ? null : (r.aviso ?? "Salvo no Omni (não foi para a agenda do celular neste ambiente)."));
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
  if (!editando)
    return (
      <div className="min-w-0">
        <h2 className="flex min-w-0 items-center gap-1.5 font-semibold">
          <BotaoDoTopo onAbrir={onAbrir} titulo={conversa.grupo ? "Dados do grupo" : "Dados do contato"}>
            {conversa.nome}
          </BotaoDoTopo>
          {!conversa.salvo && conversa.perfil && <span className="truncate text-xs font-normal text-muted">~ {conversa.perfil}</span>}
          {!conversa.grupo && conversa.podeResponder && (conversa.salvo || !conversa.telefone) && (
            <button
              type="button"
              onClick={() => setEditando(true)}
              aria-label="Editar contato"
              title="Editar contato"
              className="relative z-10 shrink-0 rounded p-0.5 text-muted hover:text-ink"
            >
              <Pencil size={14} aria-hidden />
            </button>
          )}
          {!conversa.grupo && conversa.podeResponder && !conversa.salvo && conversa.telefone && (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="relative z-10 flex shrink-0 items-center gap-1 rounded-md border border-linha bg-superficie px-2 py-0.5 text-xs font-medium text-floresta-texto hover:bg-superficie-2"
            >
              <UserPlus size={13} aria-hidden /> Adicionar contato
            </button>
          )}
        </h2>
        {aviso && <p className="text-xs text-muted">{aviso}</p>}
      </div>
    );
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate(String(new FormData(e.currentTarget).get("nome") ?? ""));
      }}
    >
      <input
        name="nome"
        autoFocus
        maxLength={120}
        defaultValue={conversa.salvo ? conversa.nome : (conversa.perfil ?? "")}
        placeholder="Nome do contato"
        aria-label="Nome do contato"
        className="min-w-0 rounded-md border border-linha bg-superficie px-2 py-0.5 text-sm"
        onKeyDown={(e) => e.key === "Escape" && setEditando(false)}
      />
      <button
        type="submit"
        disabled={salvar.isPending}
        className="rounded-md bg-floresta px-2 py-0.5 text-sm text-white"
      >
        Salvar
      </button>
      {salvar.isError && (
        <span className="text-xs text-vermelho">
          {salvar.error instanceof Error
            ? salvar.error.message
            : "Não foi possível."}
        </span>
      )}
    </form>
  );
}
