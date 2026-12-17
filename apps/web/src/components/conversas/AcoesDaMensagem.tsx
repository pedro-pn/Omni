import { formatarTelefone, semFormatacao } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, CheckCheck, Sticker, SquarePen,
  Ban,
  CheckSquare,
  ChevronDown,
  Copy,
  Download,
  Forward,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  SmilePlus,
  Star,
  StarOff,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent as EventoDeMouse, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { ConversaResumo, DetalhesDaConversa, MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { detalhesDaConversa } from "../../lib/conversas-fns.ts";
import { responderDepoisDeAbrir } from "../../lib/whatsapp-tela.ts";
import { nomeDaImagem, pedirEdicaoDaImagem, urlDaMidia } from "../../lib/editar-imagem.ts";
import { baixarMidia } from "../../lib/baixar-midia.ts";
import { guardarFigurinha } from "../../lib/figurinhas-fns.ts";
import { abrirConversaNova } from "../../lib/whatsapp-aparelho-fns.ts";
import { podeEditarMensagem } from "../../lib/edicao-mensagem.ts";
import { carregarEmojis, FAMILIA_EMOJI, guardarReacao, lerReacoes } from "../../lib/emojis.ts";
import {
  apagarMensagem,
  dadosDaMensagem,
  encaminharMensagens,
  favoritarMensagem,
  fixarMensagem,
  reagirMensagem,
  salvarContatoWhatsApp,
} from "../../lib/whatsapp-acoes-fns.ts";
import { PainelDeEmojis } from "./Emojis.tsx";
import { EscolherConversas } from "./EscolherConversas.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Ações nas mensagens do WhatsApp, como no WhatsApp Web: o menu de cada mensagem (seta ao passar
 * o mouse ou botão direito), reagir, responder citando, encaminhar, copiar, fixar, favoritar,
 * selecionar várias, baixar, conversar em particular (grupo), editar e apagar. O botão do meio do mouse
 * (a rodinha) sobre a mensagem responde a ela (09/12/2026); editar é na própria caixa de escrever.
 * Reagir abre a fileira com as últimas reações usadas na frente e o +, que abre o painel com todos os
 * emojis e a pesquisa, o mesmo da caixa de escrever (15/12/2026).
 */

const erroDe = (e: unknown) => (e instanceof Error && e.message ? e.message : "Não foi possível concluir. Tente de novo.");
const chaveDetalhes = (chatId: string) => ["whatsapp", "detalhes", chatId];

export function useDetalhesDaConversa(chatId: string) {
  return useQuery({ queryKey: chaveDetalhes(chatId), queryFn: () => detalhesDaConversa({ data: { chatId } }), staleTime: 15_000 });
}

type Acoes = {
  conversa: ConversaResumo;
  detalhes: DetalhesDaConversa | undefined;
  /** Mensagens carregadas (para achar a citada e o nome de quem escreveu). */
  mensagens: MensagemWhatsApp[];
  responder: (m: MensagemWhatsApp) => void;
  editar: (m: MensagemWhatsApp) => void;
  encaminhar: (ms: MensagemWhatsApp[]) => void;
  selecionadas: Set<string> | null;
  alternarSelecao: (m: MensagemWhatsApp) => void;
  irPara: (waId: string) => void;
  aviso: (texto: string) => void;
};
const Contexto = createContext<Acoes | null>(null);
export const ProvedorDeAcoes = Contexto.Provider;
export const useAcoes = () => useContext(Contexto);

const chaveDe = (m: MensagemWhatsApp) => m.waId ?? null;

/** Nome de quem escreveu a citada: "Você", o nome que veio nas mensagens ou o telefone. */
export function nomeDaCitada(citada: NonNullable<MensagemWhatsApp["citada"]>, mensagens: MensagemWhatsApp[], meuJid: string | null): string {
  const original = mensagens.find((m) => m.waId === citada.waId);
  if (original) return original.deMim ? "Você" : (original.autor ?? "Contato");
  if (!citada.autorId || citada.autorId === meuJid) return "Você";
  return mensagens.find((m) => m.autorId === citada.autorId)?.autor ?? formatarTelefone(citada.autorId.match(/^(\d{8,15})@/)?.[1] ?? null) ?? "Contato";
}

/** Bloco da mensagem citada dentro do balão (tocar leva até ela). */
export function CitacaoNoBalao({ m }: { m: MensagemWhatsApp }) {
  const a = useAcoes();
  if (!m.citada || !a) return null;
  return (
    <button
      type="button"
      onClick={() => a.irPara(m.citada!.waId)}
      className={`mb-1 block w-full rounded-md border-l-4 border-azul px-2 py-1 text-left text-xs ${m.deMim ? "bg-black/15" : "bg-superficie-2"}`}
    >
      <span className="block font-semibold text-azul">{nomeDaCitada(m.citada, a.mensagens, null)}</span>
      <span className={`line-clamp-2 ${m.deMim ? "text-white/85" : "text-muted"}`}>{semFormatacao(m.citada.texto) ?? "Mensagem"}</span>
    </button>
  );
}

/** Reações embaixo do balão (cada emoji com quantos; tocar no meu tira a reação). */
export function ReacoesDoBalao({ m }: { m: MensagemWhatsApp }) {
  const a = useAcoes();
  const reagir = useReagir();
  const lista = (m.waId && a?.detalhes?.reacoes[m.waId]) || [];
  if (!lista.length || !a) return null;
  return (
    <div className={`-mt-1.5 mb-1 flex ${m.deMim ? "justify-end pr-2" : "justify-start pl-2"}`}>
      <div className="flex gap-1 rounded-full border border-linha bg-superficie px-1.5 py-0.5 text-sm shadow-sm">
        {lista.map((r) => (
          <button
            key={r.emoji}
            type="button"
            title={r.quem.join(", ")}
            disabled={!a.conversa.podeResponder}
            onClick={() => r.minha && reagir.mutate({ m, emoji: "", conversa: a.conversa })}
            className={`flex items-center gap-0.5 rounded-full px-1 ${r.minha ? "bg-floresta-clara" : ""}`}
          >
            {r.emoji}
            {r.quantos > 1 && <span className="text-[11px] text-muted">{r.quantos}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function useInvalidar(chatId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: chaveDetalhes(chatId) });
    void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", chatId] });
    void qc.invalidateQueries({ queryKey: ["whatsapp", "favoritas"] });
  };
}

function useReagir() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ m, emoji, conversa }: { m: MensagemWhatsApp; emoji: string; conversa: ConversaResumo }) =>
      reagirMensagem({ data: { chatId: conversa.id, waId: m.waId!, deMim: m.deMim, autorId: m.autorId ?? null, emoji } }),
    onSettled: (_r, _e, v) => void qc.invalidateQueries({ queryKey: chaveDetalhes(v.conversa.id) }),
  });
}

/** Seta do menu (ao passar o mouse) + menu; o botão direito no balão abre o mesmo menu. */
export function MenuDaMensagem({ m, children }: { m: MensagemWhatsApp; children: ReactNode }) {
  const a = useAcoes();
  const qc = useQueryClient();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [emojis, setEmojis] = useState<"fileira" | "todos" | null>(null);
  const [contato, setContato] = useState(false);
  const [dadosAbertos, setDadosAbertos] = useState(false);
  const reagir = useReagir();
  const invalidar = useInvalidar(a?.conversa.id ?? "");
  const acao = useMutation({
    mutationFn: async (f: () => Promise<unknown>) => f(),
    onSuccess: invalidar,
    onError: (e) => a?.aviso(erroDe(e)),
  });
  useEffect(() => {
    if (!pos) return;
    const fechar = () => (setPos(null), setEmojis(null));
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("click", fechar);
    // O painel com todos os emojis rola por dentro, e mensagem nova chegando (a conversa rola sozinha)
    // não o fecha no meio da pesquisa.
    if (emojis !== "todos") window.addEventListener("scroll", fechar, true);
    window.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("click", fechar);
      window.removeEventListener("scroll", fechar, true);
      window.removeEventListener("keydown", tecla);
    };
  }, [pos, emojis]);
  if (!a || !m.waId || m.pendente || m.ensaio || m.chamada) return <>{children}</>;
  const c = a.conversa;
  const waId = m.waId;
  const responde = c.podeResponder;
  const temMidia = ["imagem", "video", "audio", "documento", "figurinha"].includes(m.tipo) && !m.apagada;
  const favorita = a.detalhes?.favoritas.includes(waId) ?? false;
  const fixada = a.detalhes?.fixadas.includes(waId) ?? false;
  const recente = Date.now() - Date.parse(m.em);
  // Botão do meio (a rodinha) sobre a mensagem: responde a ela (09/12/2026). Num link, segue abrindo
  // o link em outra aba, como no navegador.
  const respondePeloMeio = (e: EventoDeMouse) => e.button === 1 && responde && !m.apagada && !(e.target as HTMLElement).closest("a[href]");
  const telefoneDoAutor = m.autorId?.match(/^(\d{8,15})@s\.whatsapp\.net$/)?.[1] ?? null;
  const abrir = (x: number, y: number) => setPos({ x: Math.min(x, window.innerWidth - 250), y: Math.min(y, window.innerHeight - 420) });
  const mostrarFileira = () => {
    setEmojis("fileira");
    void carregarEmojis().catch(() => undefined); // o + abre o painel já com a lista (a falha aparece lá)
  };
  const reagirCom = (emoji: string) => {
    setPos(null);
    setEmojis(null);
    guardarReacao(emoji);
    reagir.mutate({ m, emoji, conversa: c }, { onError: (err) => a.aviso(erroDe(err)) });
  };
  // A fileira de reações (só ela, ~48 px) abre ao lado do botão, na altura da mensagem: à direita
  // da recebida, à esquerda da minha. O ajuste à tela usa a altura dela, não a do menu inteiro.
  const abrirReacoes = (r: DOMRect) => {
    const largura = 288;
    const x = m.deMim ? r.left - 8 - largura : r.right + 8;
    setPos({ x: Math.max(8, Math.min(x, window.innerWidth - largura - 8)), y: Math.max(8, Math.min(r.top + r.height / 2 - 24, window.innerHeight - 56)) });
    mostrarFileira();
  };
  const itens: Array<{ rotulo: string; icone: typeof Reply; fazer: () => void; perigo?: boolean; dica?: string } | null> = [
    responde && !m.apagada ? { rotulo: "Responder", icone: Reply, fazer: () => a.responder(m), dica: "Botão do meio" } : null,
    responde && !m.apagada ? { rotulo: "Reagir", icone: SmilePlus, fazer: mostrarFileira } : null,
    !m.apagada ? { rotulo: "Encaminhar", icone: Forward, fazer: () => a.encaminhar([m]) } : null,
    m.texto && !m.apagada ? { rotulo: "Copiar", icone: Copy, fazer: () => void navigator.clipboard.writeText(m.texto!).then(() => a.aviso("Copiada.")) } : null,
    // Baixa sem sair do Omni; a falha aparece no balão vermelho embaixo da mensagem.
    temMidia ? { rotulo: "Baixar", icone: Download, fazer: () => void baixarMidia(urlDaMidia(m), m.id, m.tipo === "imagem" || m.tipo === "figurinha" ? nomeDaImagem(m) : m.arquivo) } : null,
    responde && !m.apagada
      ? { rotulo: fixada ? "Desafixar" : "Fixar", icone: fixada ? PinOff : Pin, fazer: () => acao.mutate(() => fixarMensagem({ data: { chatId: c.id, waId, fixar: !fixada, deMim: m.deMim, autorId: m.autorId ?? null } })) }
      : null,
    { rotulo: favorita ? "Desfavoritar" : "Favoritar", icone: favorita ? StarOff : Star, fazer: () => acao.mutate(() => favoritarMensagem({ data: { chatId: c.id, waId, favorita: !favorita, deMim: m.deMim } })) },
    { rotulo: "Selecionar", icone: CheckSquare, fazer: () => a.alternarSelecao(m) },
    // "Dados da mensagem" (como no WhatsApp): quem recebeu e quem leu uma mensagem minha.
    m.deMim && responde && !m.apagada && /^[0-9a-f-]{36}$/i.test(m.id) ? { rotulo: "Dados da mensagem", icone: Info, fazer: () => setDadosAbertos(true) } : null,
    // Figurinha recebida (guardada no Omni): vira uma das minhas, para mandar de novo.
    m.tipo === "figurinha" && !m.apagada && /^[0-9a-f-]{36}$/i.test(m.id)
      ? {
          rotulo: "Adicionar às minhas figurinhas",
          icone: Sticker,
          fazer: () =>
            acao.mutate(() =>
              guardarFigurinha({ data: { mensagemId: m.id } }).then(() => {
                void qc.invalidateQueries({ queryKey: ["whatsapp", "figurinhas"] });
                a.aviso("Figurinha guardada nas suas.");
              }),
            ),
        }
      : null,
    // Responder em particular (como no WhatsApp): abre a conversa com quem escreveu, já citando.
    c.grupo && !m.deMim && telefoneDoAutor && responde && !m.apagada
      ? {
          rotulo: "Responder em particular",
          icone: Reply,
          fazer: () =>
            acao.mutate(async () => {
              const r = await abrirConversaNova({ data: { numberId: c.numero.id, telefone: telefoneDoAutor, nome: m.autor ?? null } });
              responderDepoisDeAbrir(r.chatId, { ...m, deOutraConversa: { jid: c.jid, nome: c.nome } });
              window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId }));
            }),
        }
      : null,
    c.grupo && !m.deMim && telefoneDoAutor && responde
      ? {
          rotulo: `Conversar com ${m.autor ?? "esta pessoa"}`,
          icone: MessageCircle,
          fazer: () =>
            acao.mutate(async () => {
              const r = await abrirConversaNova({ data: { numberId: c.numero.id, telefone: telefoneDoAutor, nome: m.autor ?? null } });
              window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId }));
            }),
        }
      : null,
    // Grupo: quem escreveu e não está salvo na agenda (aparece pelo número e "~ Nome").
    c.grupo && !m.deMim && telefoneDoAutor && responde && m.autorPerfil !== undefined && m.autorPerfil !== null
      ? { rotulo: "Adicionar contato", icone: UserPlus, fazer: () => setContato(true) }
      : null,
    // Editar a foto (minha ou recebida) e mandar a versão editada como mensagem nova.
    responde && m.tipo === "imagem" && !m.apagada && !m.detalhe?.visualizacaoUnica
      ? { rotulo: "Editar imagem", icone: SquarePen, fazer: () => pedirEdicaoDaImagem({ chatId: c.id, url: urlDaMidia(m), nome: nomeDaImagem(m) }) }
      : null,
    // Texto e, como no WhatsApp, a legenda da foto ou do vídeo (a Evolution só edita esses tipos).
    responde && podeEditarMensagem(m)
      ? { rotulo: m.tipo === "texto" ? "Editar" : "Editar legenda", icone: Pencil, fazer: () => a.editar(m) }
      : null,
    { rotulo: "Apagar para mim", icone: Trash2, perigo: true, fazer: async () => (await confirmar("Apagar esta mensagem só para você?", { confirmar: "Apagar", perigo: true })) && acao.mutate(() => apagarMensagem({ data: { chatId: c.id, waId, deMim: m.deMim, autorId: m.autorId ?? null, paraTodos: false } })) },
    responde && m.deMim && !m.apagada && recente < 2 * 24 * 3600_000
      ? {
          rotulo: "Apagar para todos",
          icone: Ban,
          perigo: true,
          fazer: async () =>
            (await confirmar("Apagar esta mensagem para todos na conversa?", { confirmar: "Apagar para todos", perigo: true })) &&
            acao.mutate(() => apagarMensagem({ data: { chatId: c.id, waId, deMim: true, autorId: null, paraTodos: true, em: m.em } })),
        }
      : null,
  ];
  return (
    <div
      className="group/msg relative min-w-0 max-w-full"
      onContextMenu={(e) => {
        e.preventDefault();
        abrir(e.clientX, e.clientY);
      }}
      // Sem a rolagem automática do Windows nem o colar da seleção do Linux, que o botão do meio faria.
      onMouseDown={(e) => respondePeloMeio(e) && e.preventDefault()}
      onAuxClick={(e) => {
        if (!respondePeloMeio(e)) return;
        e.preventDefault();
        a.responder(m);
      }}
    >
      {children}
      {dadosAbertos && <DialogoDadosDaMensagem chatId={c.id} m={m} fechar={() => setDadosAbertos(false)} />}
      {contato && telefoneDoAutor && (
        <DialogoContato numberId={c.numero.id} telefone={telefoneDoAutor} sugestao={m.autorPerfil ?? ""} fechar={() => setContato(false)} aoSalvar={(texto) => (a.aviso(texto), invalidar())} />
      )}
      <button
        type="button"
        aria-label="Opções da mensagem"
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          abrir(r.left - 200, r.bottom);
        }}
        className={`absolute right-1 top-1 hidden size-6 items-center justify-center rounded-full bg-black/20 text-white shadow-sm group-hover/msg:flex focus-visible:flex`}
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      {/* Reagir ao lado do balão, como no WhatsApp Web: à direita da recebida, à esquerda da minha
          (encostada na borda). Aparece com o mouse em qualquer ponto da linha da mensagem (group/linha,
          em Conversas.tsx) — chegando perto, já está lá; invisível, não recebe clique. */}
      {responde && !m.apagada && (
        <span className={`absolute inset-y-0 flex items-center ${m.deMim ? "right-full pr-1.5" : "left-full pl-1.5"}`}>
          <button
            type="button"
            aria-label="Reagir"
            title="Reagir"
            onClick={(e) => {
              e.stopPropagation();
              abrirReacoes(e.currentTarget.getBoundingClientRect());
            }}
            className="pointer-events-none flex size-7 items-center justify-center rounded-full bg-superficie text-muted opacity-0 shadow-sm ring-1 ring-linha transition-opacity hover:text-ink focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover/linha:pointer-events-auto group-hover/linha:opacity-100 group-hover/msg:pointer-events-auto group-hover/msg:opacity-100"
          >
            <SmilePlus size={16} aria-hidden />
          </button>
        </span>
      )}
      {pos &&
        createPortal(
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            // No painel, o botão direito e o do meio são os do navegador, não os da mensagem (os eventos
            // do portal sobem pela árvore do React).
            onContextMenu={(e) => emojis && e.stopPropagation()}
            onAuxClick={(e) => emojis && e.stopPropagation()}
            onMouseDown={(e) => emojis && e.stopPropagation()}
            className={`fixed z-50 rounded-md border border-linha bg-superficie text-sm shadow-xl ${emojis ? "" : "w-60 py-1"}`}
            style={
              // A fileira e o painel são mais largos que o menu: cabem na tela pela largura de cada um.
              emojis === "todos"
                ? { left: `max(8px, min(${pos.x}px, 100vw - 22rem - 10px))`, top: `max(8px, min(${pos.y}px, 100dvh - 23rem))` }
                : { left: emojis ? `max(8px, min(${pos.x}px, 100vw - 18rem - 10px))` : pos.x, top: pos.y }
            }
          >
            {emojis === "todos" ? (
              <PainelDeEmojis aoEscolher={reagirCom} />
            ) : emojis === "fileira" ? (
              <div style={{ fontFamily: FAMILIA_EMOJI }} className="flex w-72 items-center justify-between px-2 py-1.5">
                {lerReacoes().map((e) => (
                  <button key={e} type="button" aria-label={`Reagir com ${e}`} onClick={() => reagirCom(e)} className="flex size-9 items-center justify-center rounded-md text-2xl leading-none hover:bg-superficie-2">
                    {e}
                  </button>
                ))}
                <button type="button" aria-label="Todos os emojis" title="Todos os emojis" onClick={() => setEmojis("todos")} className="flex size-8 items-center justify-center rounded-full bg-superficie-2 text-muted hover:text-ink">
                  <Plus size={18} aria-hidden />
                </button>
              </div>
            ) : (
              itens.filter((i): i is NonNullable<typeof i> => i !== null).map((i) => (
                <button
                  key={i.rotulo}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (i.rotulo !== "Reagir") setPos(null);
                    i.fazer();
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-superficie-2 ${i.perigo ? "text-vermelho" : ""}`}
                >
                  <i.icone size={16} aria-hidden className={i.perigo ? "" : "text-muted"} /> {i.rotulo}
                  {/* O atalho do mouse, só onde há mouse. */}
                  {i.dica && <span className="ml-auto hidden text-xs text-muted [@media(pointer:fine)]:inline">{i.dica}</span>}
                </button>
              ))
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Barra das mensagens fixadas no topo da conversa (tocar leva até ela; a seta passa para a próxima). */
export function BarraDeFixadas() {
  const a = useAcoes();
  const [i, setI] = useState(0);
  const fixadas = (a?.detalhes?.fixadas ?? []).map((w) => a?.mensagens.find((m) => m.waId === w)).filter((m): m is MensagemWhatsApp => Boolean(m));
  if (!a || !fixadas.length) return null;
  const atual = fixadas[i % fixadas.length]!;
  return (
    <div className="flex items-center gap-2 border-b border-linha bg-superficie px-5 py-1.5 text-sm">
      <Pin size={15} aria-hidden className="shrink-0 text-muted" />
      <button type="button" onClick={() => a.irPara(atual.waId!)} className="min-w-0 flex-1 truncate text-left hover:underline">
        {semFormatacao(atual.texto) ?? (atual.arquivo ? `[${atual.arquivo}]` : "Mensagem fixada")}
      </button>
      {fixadas.length > 1 && (
        <button type="button" onClick={() => setI(i + 1)} className="shrink-0 text-xs text-muted hover:text-ink">
          {(i % fixadas.length) + 1}/{fixadas.length}
        </button>
      )}
    </div>
  );
}

/** Barra da resposta, acima da caixa de digitar. */
export function RespondendoA({ m, onFechar }: { m: MensagemWhatsApp; onFechar: () => void }) {
  const a = useAcoes();
  return (
    <div className="mb-2 flex items-start gap-2 rounded-md border-l-4 border-azul bg-superficie-2 px-3 py-1.5 text-sm">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-azul">
          {m.deMim ? "Você" : (m.autor ?? a?.conversa.nome ?? "Contato")}
          {m.deOutraConversa && <span className="font-normal text-muted"> · {m.deOutraConversa.nome}</span>}
        </p>
        <p className="line-clamp-2 text-muted">{semFormatacao(m.texto) ?? (m.arquivo ? `[${m.arquivo}]` : "Mensagem")}</p>
      </div>
      <button type="button" onClick={onFechar} aria-label="Cancelar a resposta" className="rounded p-0.5 text-muted hover:text-ink">
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

/** Barra da seleção (várias mensagens): encaminhar, copiar, favoritar e apagar para mim. */
export function BarraDeSelecao({ fechar }: { fechar: () => void }) {
  const a = useAcoes();
  const invalidar = useInvalidar(a?.conversa.id ?? "");
  const acao = useMutation({ mutationFn: async (f: () => Promise<unknown>) => f(), onSuccess: () => (invalidar(), fechar()), onError: (e) => a?.aviso(erroDe(e)) });
  if (!a?.selecionadas) return null;
  const ms = a.mensagens.filter((m) => m.waId && a.selecionadas!.has(m.waId));
  const c = a.conversa;
  const botao = "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium hover:bg-superficie-2 disabled:opacity-50";
  return (
    <div className="flex items-center gap-2 border-b border-linha bg-superficie px-4 py-2">
      <button type="button" onClick={fechar} aria-label="Cancelar a seleção" title="Cancelar a seleção (Esc)" className="rounded p-1 hover:bg-superficie-2">
        <X size={18} aria-hidden />
      </button>
      <span className="flex-1 text-sm font-medium">
        {ms.length} {ms.length === 1 ? "selecionada" : "selecionadas"}
      </span>
      <button type="button" disabled={!ms.length || ms.length > 10} onClick={() => a.encaminhar(ms)} className={botao}>
        <Forward size={16} aria-hidden /> Encaminhar
      </button>
      <button
        type="button"
        disabled={!ms.some((m) => m.texto)}
        onClick={() => void navigator.clipboard.writeText(ms.filter((m) => m.texto).map((m) => m.texto).join("\n")).then(() => (a.aviso("Copiadas."), fechar()))}
        className={botao}
      >
        <Copy size={16} aria-hidden /> Copiar
      </button>
      <button type="button" disabled={!ms.length} onClick={() => acao.mutate(() => Promise.all(ms.map((m) => favoritarMensagem({ data: { chatId: c.id, waId: m.waId!, favorita: true, deMim: m.deMim } }))))} className={botao}>
        <Star size={16} aria-hidden /> Favoritar
      </button>
      <button
        type="button"
        disabled={!ms.length}
        onClick={async () =>
          (await confirmar(`Apagar ${ms.length} ${ms.length === 1 ? "mensagem" : "mensagens"} só para você?`, { confirmar: "Apagar", perigo: true })) &&
          acao.mutate(() => Promise.all(ms.map((m) => apagarMensagem({ data: { chatId: c.id, waId: m.waId!, deMim: m.deMim, autorId: m.autorId ?? null, paraTodos: false } }))))
        }
        className={`${botao} text-vermelho`}
      >
        <Trash2 size={16} aria-hidden /> Apagar
      </button>
    </div>
  );
}

/** Encaminhar: escolher até 5 conversas. */
export function DialogoEncaminhar({ mensagens, conversas, deChatId, fechar }: { mensagens: MensagemWhatsApp[]; conversas: ConversaResumo[]; deChatId: string; fechar: () => void }) {
  const qc = useQueryClient();
  const enviar = useMutation({
    mutationFn: (paraChatIds: string[]) =>
      encaminharMensagens({
        data: { deChatId, mensagens: mensagens.map((m) => ({ waId: m.waId!, tipo: m.tipo, texto: m.texto, arquivo: m.arquivo })), paraChatIds },
      }),
    onSuccess: (_r, paraChatIds) => {
      for (const id of paraChatIds) void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", id] });
      fechar();
    },
  });
  return (
    <EscolherConversas
      titulo={`Encaminhar ${mensagens.length > 1 ? `${mensagens.length} mensagens` : "mensagem"}`}
      conversas={conversas}
      botao={{ rotulo: "Encaminhar", ocupado: "Enviando…", icone: Forward }}
      ocupado={enviar.isPending}
      erro={enviar.isError ? erroDe(enviar.error) : null}
      onEnviar={(ids) => enviar.mutate(ids)}
      fechar={fechar}
    />
  );
}

/** Barra da edição, acima da caixa de escrever (o texto da mensagem fica na caixa; Esc ou ✕ cancela). */
export function EditandoMensagem({ m, onFechar }: { m: MensagemWhatsApp; onFechar: () => void }) {
  return (
    <div className="mb-2 flex items-start gap-2 rounded-md border-l-4 border-floresta bg-superficie-2 px-3 py-1.5 text-sm">
      <Pencil size={15} aria-hidden className="mt-0.5 shrink-0 text-floresta-texto" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-floresta-texto">{m.tipo === "texto" ? "Editando mensagem" : "Editando legenda"}</p>
        <p className="line-clamp-2 text-muted">{semFormatacao(m.texto) ?? "Mensagem"}</p>
      </div>
      <span className="hidden shrink-0 self-center text-xs text-muted [@media(pointer:fine)]:inline">Enter salva · Esc cancela</span>
      <button type="button" onClick={onFechar} aria-label="Cancelar a edição" className="rounded p-0.5 text-muted hover:text-ink">
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

/** Adicionar contato (pessoa de um grupo): salva na agenda do celular do número, como no WhatsApp Web. */
export function DialogoContato({ numberId, telefone, sugestao, fechar, aoSalvar }: { numberId: string; telefone: string; sugestao: string; fechar: () => void; aoSalvar: (aviso: string) => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [nome, setNome] = useState(sugestao);
  const qc = useQueryClient();
  const salvar = useMutation({
    mutationFn: () => salvarContatoWhatsApp({ data: { numberId, telefone, nome } }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["whatsapp"] });
      aoSalvar(r.noCelular ? "Contato salvo na agenda do celular." : (r.aviso ?? "Contato salvo no Omni (não foi para a agenda do celular neste ambiente)."));
      fechar();
    },
  });
  useEffect(() => dialogo.current?.showModal(), []);
  return createPortal(
    <dialog
      ref={dialogo}
      onCancel={(e) => (e.preventDefault(), fechar())}
      onClick={(e) => e.stopPropagation()}
      aria-label="Adicionar contato"
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-linha bg-superficie p-0 text-ink backdrop:bg-black/50"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          salvar.mutate();
        }}
        className="space-y-3 p-4"
      >
        <h2 className="font-semibold">Adicionar contato</h2>
        <p className="text-sm text-muted">{formatarTelefone(telefone) ?? telefone}</p>
        <label className="block">
          <span className="text-sm font-medium">Nome</span>
          <input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus maxLength={120} className="mt-1 w-full rounded-md border border-linha bg-superficie-2 px-3 py-2" />
        </label>
        {salvar.isError && <p role="alert" className="text-sm text-vermelho">{erroDe(salvar.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={fechar} className="rounded-md px-3 py-1.5 text-sm hover:bg-superficie-2">
            Cancelar
          </button>
          <button type="submit" disabled={!nome.trim() || salvar.isPending} className="rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-60">
            Salvar
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

/** "Dados da mensagem": no grupo, quem leu e a quem foi entregue (com a hora); com pessoa, o status. */
function DialogoDadosDaMensagem({ chatId, m, fechar }: { chatId: string; m: MensagemWhatsApp; fechar: () => void }) {
  const q = useQuery({ queryKey: ["whatsapp", "dados-da-mensagem", m.id], queryFn: () => dadosDaMensagem({ data: { chatId, mensagemId: m.id } }), staleTime: 10_000 });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  const quando = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—";
  const STATUS: Record<string, string> = { enviada: "Enviada", entregue: "Entregue", lida: "Lida", erro: "Não enviada" };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-dados-msg" onClick={(e) => e.stopPropagation()} className="max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 id="titulo-dados-msg" className="flex-1 text-lg font-semibold">
            Dados da mensagem
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <p className="mb-3 line-clamp-3 rounded-md bg-superficie-2 px-3 py-2 text-sm">{semFormatacao(m.texto) ?? m.arquivo ?? "Mensagem"}</p>
        {q.isPending ? (
          <p className="text-sm text-muted">Carregando…</p>
        ) : q.isError ? (
          <p className="text-sm text-vermelho">{erroDe(q.error)}</p>
        ) : !q.data.grupo ? (
          <p className="flex items-center gap-2 text-sm">
            <CheckCheck size={16} aria-hidden className={q.data.status === "lida" ? "text-sky-500" : "text-muted"} /> {STATUS[q.data.status ?? "enviada"] ?? "Enviada"}
          </p>
        ) : q.data.semRecibos ? (
          <p className="text-sm text-muted">Quem leu esta mensagem não está disponível: o Omni guarda isso das mensagens enviadas desde que o WhatsApp do número foi conectado pela última vez.</p>
        ) : (
          <div className="space-y-4 text-sm">
            <section>
              <h3 className="mb-1 flex items-center gap-1.5 font-medium">
                <CheckCheck size={16} aria-hidden className="text-sky-500" /> Lida por
              </h3>
              {q.data.lidaPor.length ? (
                <ul className="space-y-1">
                  {q.data.lidaPor.map((x, i) => (
                    <li key={`${x.nome}-${i}`} className="flex justify-between gap-2">
                      <span className="truncate">{x.nome}</span>
                      <span className="shrink-0 text-xs text-muted">{quando(x.em)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted">Ninguém ainda.</p>
              )}
            </section>
            <section>
              <h3 className="mb-1 flex items-center gap-1.5 font-medium">
                <CheckCheck size={16} aria-hidden className="text-muted" /> Entregue a
              </h3>
              {q.data.entregueA.length ? (
                <ul className="space-y-1">
                  {q.data.entregueA.map((x, i) => (
                    <li key={`${x.nome}-${i}`} className="flex justify-between gap-2">
                      <span className="truncate">{x.nome}</span>
                      <span className="shrink-0 text-xs text-muted">{quando(x.em)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted">{q.data.lidaPor.length ? "Todos que receberam já leram." : "Ninguém ainda."}</p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
