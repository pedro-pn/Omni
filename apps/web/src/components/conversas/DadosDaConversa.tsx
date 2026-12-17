import { formatarTelefone, semFormatacao } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Camera, Send, Share2, Check, ChevronRight, Copy, FileText, Heart, HeartOff, Link2, LoaderCircle, LogOut, MoreVertical, Pencil, Play, Search, Settings2, Star, Store, UserPlus, Users, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { ConversaResumo } from "../../lib/conversas-fns.ts";
import { quandoCurto } from "../../lib/datas-sp.ts";
import { buscarNaConversa, type AchadoNaConversa } from "../../lib/busca-conversa-fns.ts";
import { diaSP, filtrarMensagens, temFiltro, trechos, type FiltroDaBusca } from "../../lib/busca-conversa.ts";
import { mensagensDoAparelho, pessoaDoAparelho } from "../../lib/whatsapp-aparelho.ts";
import { abrirConversaNova, contatosDoWhatsApp, telefoneComDdi } from "../../lib/whatsapp-aparelho-fns.ts";
import { favoritarConversa, mensagensFavoritas } from "../../lib/whatsapp-acoes-fns.ts";
import {
  configurarGrupo,
  criarGrupo,
  dadosDaConversa,
  editarGrupo,
  fotoDoGrupo,
  linkDoGrupo,
  midiaDaConversa,
  participantesDoGrupo,
  sairDoGrupo,
  type DadosDaConversa as Dados,
  type ItemDaConversa,
  type Participante,
} from "../../lib/whatsapp-grupos-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { ControleNosDados } from "./ControleDaConversa.tsx";
import { Catalogo, EtiquetasNosDados } from "./Comercial.tsx";
import { ImagemComPrevia } from "../comum/ImagemComPrevia.tsx";
import { FalhaAoBaixar } from "./FalhaAoBaixar.tsx";
import { baixarMidia, useEstadoDoDownload } from "../../lib/baixar-midia.ts";
import { linksDoTexto } from "../../lib/links.ts";
import { Avatar, fotoDoContato } from "./Avatar.tsx";
import { TextoComLinks } from "./Links.tsx";
import { EscolherConversas } from "./EscolherConversas.tsx";
import type { PessoaDoGrupo } from "./PessoaDoGrupo.tsx";
import { compartilharContato, listarConversas } from "../../lib/conversas-fns.ts";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Dados da conversa, como no WhatsApp Web (30/11/2026): toca no nome no alto da conversa (ou da
 * missão) e abre ao lado — foto, nome, recado ou descrição, mídia/links/docs, participantes e o que
 * dá para mudar no grupo. Substitui a coluna fixa da direita ("Missão"/"Contexto").
 */

/** Abre o painel ao lado: os dados, a pesquisa na conversa ou quem escreveu no grupo (a tela principal fornece; sem ela, o nome no alto não é botão). */
export type PainelAoLado = "dados" | "busca" | { pessoa: PessoaDoGrupo };
export const AbrirDadosContexto = createContext<((qual?: PainelAoLado) => void) | null>(null);
export const useAbrirDados = () => useContext(AbrirDadosContexto);

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

export function PainelDeDados({
  titulo,
  conversa,
  cabecalho,
  extra,
  onFechar,
}: {
  titulo: string;
  /** A conversa do WhatsApp (contato ou grupo); sem ela, só o cabeçalho e o extra (ex.: contato só de e-mail). */
  conversa?: ConversaResumo | null;
  /** Sem conversa: nome e subtítulo a mostrar no alto. */
  cabecalho?: { nome: string; subtitulo?: string | null };
  /** O que vem do Omni sobre o contato/missão (agenda da empresa, Prisma, missão). */
  extra?: ReactNode;
  onFechar: () => void;
}) {
  const [vista, setVista] = useState<"dados" | "midia" | "favoritas" | "catalogo">("dados");
  useEffect(() => setVista("dados"), [conversa?.id]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);
  const dados = useQuery({
    queryKey: ["whatsapp", "dados", conversa?.id],
    queryFn: () => dadosDaConversa({ data: { chatId: conversa!.id } }),
    enabled: Boolean(conversa),
    staleTime: 30_000,
  });
  if (vista === "midia" && conversa) return <MidiaLinksDocs conversa={conversa} voltar={() => setVista("dados")} />;
  if (vista === "favoritas" && conversa) return <FavoritasDaConversa conversa={conversa} voltar={() => setVista("dados")} />;
  if (vista === "catalogo" && conversa) return <Catalogo chatId={conversa.id} voltar={() => setVista("dados")} />;
  return (
    <div className="flex h-full min-h-0 flex-col bg-fundo">
      <header className="flex items-center gap-3 border-b border-linha bg-superficie px-4 py-3">
        <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-md p-1.5 hover:bg-superficie-2">
          <X size={20} />
        </button>
        <h2 className="font-semibold">{titulo}</h2>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-6">
        {conversa ? <Topo conversa={conversa} dados={dados.data} /> : cabecalho ? <TopoSimples {...cabecalho} /> : null}
        {conversa && dados.data && !dados.data.real && dados.data.minha && (
          <p className="mx-4 rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).</p>
        )}
        {conversa && !conversa.grupo && <DadosComerciais perfil={dados.data?.perfil} />}
        {conversa?.grupo && <Descricao conversa={conversa} dados={dados.data} />}
        {conversa && (
          <button type="button" onClick={() => setVista("midia")} className="flex w-full items-center justify-between bg-superficie px-4 py-3 text-left hover:bg-superficie-2">
            <span className="text-sm text-muted">Mídia, links e docs</span>
            <span className="flex items-center gap-1 text-sm text-muted">
              {dados.data ? dados.data.contagem.midia + dados.data.contagem.docs + dados.data.contagem.links : ""}
              <ChevronRight size={16} aria-hidden />
            </span>
          </button>
        )}
        {conversa && (
          <button type="button" onClick={() => setVista("favoritas")} className="flex w-full items-center justify-between bg-superficie px-4 py-3 text-left hover:bg-superficie-2">
            <span className="flex items-center gap-2 text-sm text-muted">
              <Star size={16} aria-hidden /> Mensagens favoritas
            </span>
            <ChevronRight size={16} aria-hidden className="text-muted" />
          </button>
        )}
        {conversa && !conversa.grupo && conversa.telefone && <CompartilharContato conversa={conversa} />}
        {extra && <div className="bg-superficie">{extra}</div>}
        {conversa?.grupo && <Participantes conversa={conversa} dados={dados.data} carregando={dados.isPending} />}
        {conversa && !conversa.grupo && dados.data?.perfil?.comercial && conversa.telefone && (
          <button type="button" onClick={() => setVista("catalogo")} className="flex w-full items-center justify-between bg-superficie px-4 py-3 text-left hover:bg-superficie-2">
            <span className="flex items-center gap-2 text-sm text-muted">
              <Store size={16} aria-hidden /> Catálogo
            </span>
            <ChevronRight size={16} aria-hidden className="text-muted" />
          </button>
        )}
        {conversa && <EtiquetasNosDados conversa={conversa} />}
        {conversa && <FavoritarConversa conversa={conversa} />}
        {conversa && <ControleNosDados conversa={conversa} />}
        {conversa?.grupo && dados.data?.minha && <AcoesDoGrupo conversa={conversa} dados={dados.data} onSaiu={onFechar} />}
      </div>
    </div>
  );
}

/** Compartilhar contato (como no WhatsApp): o cartão desta pessoa vai para as conversas escolhidas. */
function CompartilharContato({ conversa }: { conversa: ConversaResumo }) {
  const [aberto, setAberto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const qc = useQueryClient();
  // O mesmo cache da lista de conversas.
  const conversas = useQuery({ queryKey: ["whatsapp", "conversas"], queryFn: () => listarConversas(), enabled: aberto });
  const telefone = formatarTelefone(conversa.telefone) ?? conversa.telefone ?? "";
  const enviar = useMutation({
    mutationFn: (paraChatIds: string[]) => compartilharContato({ data: { deChatId: conversa.id, nome: conversa.nome, paraChatIds } }),
    onSuccess: (r, paraChatIds) => {
      for (const id of paraChatIds) void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", id] });
      setAberto(false);
      setAviso(r.modo === "ensaio" ? "Registrado no Omni (modo de ensaio: não sai pelo WhatsApp)." : r.enviadas === 1 ? "Contato enviado." : `Contato enviado para ${r.enviadas} conversas.`);
      setTimeout(() => setAviso(null), 4000);
    },
  });
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} disabled={!conversa.podeResponder} className="flex w-full items-center justify-between bg-superficie px-4 py-3 text-left hover:bg-superficie-2 disabled:opacity-60">
        <span className="flex items-center gap-2 text-sm text-muted">
          <Share2 size={16} aria-hidden /> Compartilhar contato
        </span>
        <ChevronRight size={16} aria-hidden className="text-muted" />
      </button>
      {aviso && (
        <p role="status" className="bg-superficie px-4 pb-2 text-xs text-floresta-texto">
          {aviso}
        </p>
      )}
      {aberto && conversas.data && (
        <EscolherConversas
          titulo="Compartilhar contato"
          conversas={conversas.data}
          excluir={[conversa.id]}
          botao={{ rotulo: "Enviar", ocupado: "Enviando…", icone: Send }}
          ocupado={enviar.isPending}
          erro={enviar.isError ? erroDe(enviar.error, "O contato não saiu.") : null}
          onEnviar={(ids) => enviar.mutate(ids)}
          fechar={() => setAberto(false)}
          topo={
            <div className="mx-4 mt-3 flex items-center gap-3 rounded-md border border-linha bg-superficie-2 px-3 py-2">
              <Avatar src={conversa.foto} nome={conversa.nome} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{conversa.nome}</span>
                <span className="block text-xs text-muted">{telefone}</span>
              </span>
            </div>
          }
        />
      )}
    </>
  );
}

/** Adicionar às favoritas (filtro "Favoritas" da lista), como nos dados do contato do WhatsApp Web. */
function FavoritarConversa({ conversa }: { conversa: ConversaResumo }) {
  const qc = useQueryClient();
  const [favorita, setFavorita] = useState(Boolean(conversa.favorita));
  useEffect(() => setFavorita(Boolean(conversa.favorita)), [conversa.favorita]);
  const mudar = useMutation({
    mutationFn: (v: boolean) => favoritarConversa({ data: { chatId: conversa.id, favorita: v } }),
    onMutate: (v) => setFavorita(v),
    onError: (_e, v) => setFavorita(!v),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
  });
  return (
    <section className="bg-superficie text-sm">
      <button type="button" onClick={() => mudar.mutate(!favorita)} disabled={mudar.isPending} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-superficie-2">
        {favorita ? <HeartOff size={18} aria-hidden /> : <Heart size={18} aria-hidden />} {favorita ? "Tirar das favoritas" : "Adicionar às favoritas"}
      </button>
    </section>
  );
}

/** As mensagens favoritas desta conversa: tocar leva até ela. */
function FavoritasDaConversa({ conversa, voltar }: { conversa: ConversaResumo; voltar: () => void }) {
  const q = useQuery({ queryKey: ["whatsapp", "favoritas", conversa.id], queryFn: () => mensagensFavoritas({ data: { chatId: conversa.id } }), staleTime: 30_000 });
  return (
    <div className="flex h-full min-h-0 flex-col bg-fundo">
      <header className="flex items-center gap-3 border-b border-linha bg-superficie px-4 py-3">
        <button type="button" onClick={voltar} aria-label="Voltar" className="rounded-md p-1.5 hover:bg-superficie-2">
          <ArrowLeft size={20} />
        </button>
        <h2 className="font-semibold">Mensagens favoritas</h2>
      </header>
      <ul className="min-h-0 flex-1 overflow-y-auto bg-superficie">
        {q.isPending ? (
          <li>
            <Carregando className="py-8" />
          </li>
        ) : !q.data?.length ? (
          <li className="px-6 py-8 text-center text-sm text-muted">Nenhuma mensagem favorita nesta conversa.</li>
        ) : (
          q.data.map((f) => (
            <li key={f.waId} className="border-b border-linha">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("omni:ir-para-mensagem", { detail: { chatId: conversa.id, waId: f.waId } }))}
                className="block w-full px-4 py-2.5 text-left text-sm hover:bg-superficie-2"
              >
                <span className="flex justify-between gap-2 text-xs text-muted">
                  <span className="font-medium">{f.deMim ? "Você" : (f.autor ?? "Contato")}</span>
                  <span>{quandoCurto(f.em)}</span>
                </span>
                <span className="line-clamp-3">{semFormatacao(f.texto) ?? f.arquivo ?? (f.tipo ? `[${f.tipo}]` : "Mensagem do histórico deste aparelho")}</span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function TopoSimples({ nome, subtitulo }: { nome: string; subtitulo?: string | null }) {
  return (
    <section className="flex flex-col items-center gap-2 bg-superficie px-4 py-6 text-center">
      <span className="flex size-24 items-center justify-center rounded-full bg-floresta text-3xl font-semibold text-white">{nome.slice(0, 1).toUpperCase()}</span>
      <h3 className="text-lg font-semibold">{nome}</h3>
      {subtitulo && <p className="text-sm text-muted">{subtitulo}</p>}
    </section>
  );
}

function Topo({ conversa, dados }: { conversa: ConversaResumo; dados: Dados | undefined }) {
  const qc = useQueryClient();
  const g = dados?.grupoInfo;
  const podeEditar = Boolean(dados?.minha && dados.real && g && (!g.soAdminsEditam || g.souAdmin));
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(conversa.nome);
  const arquivo = useRef<HTMLInputElement>(null);
  const salvarNome = useMutation({
    mutationFn: () => editarGrupo({ data: { chatId: conversa.id, nome } }),
    onSuccess: () => {
      setEditando(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp"] });
    },
  });
  const trocarFoto = useMutation({
    mutationFn: async (f: File) => {
      if (f.size > 5 * 1024 * 1024) throw new Error("Imagem de até 5 MB.");
      const base64 = await new Promise<string>((ok, falhou) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(",")[1] ?? "");
        r.onerror = () => falhou(new Error("Não foi possível ler a imagem."));
        r.readAsDataURL(f);
      });
      return fotoDoGrupo({ data: { chatId: conversa.id, imagem: base64 } });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp"] }),
  });
  return (
    <section className="flex flex-col items-center gap-2 bg-superficie px-4 py-6 text-center">
      <div className="relative">
        {conversa.foto ? (
          <img src={conversa.foto} alt="" className="size-32 rounded-full object-cover" />
        ) : (
          <span className="flex size-32 items-center justify-center rounded-full bg-floresta text-white">
            {conversa.grupo ? <Users size={48} aria-hidden /> : <span className="text-4xl font-semibold">{conversa.nome.slice(0, 1)}</span>}
          </span>
        )}
        {podeEditar && (
          <>
            <button
              type="button"
              onClick={() => arquivo.current?.click()}
              aria-label="Trocar a foto do grupo"
              title="Trocar a foto do grupo"
              className="absolute bottom-0 right-0 flex size-9 items-center justify-center rounded-full bg-floresta text-white shadow"
            >
              <Camera size={18} />
            </button>
            <input
              ref={arquivo}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) trocarFoto.mutate(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {trocarFoto.isPending && <p className="text-xs text-muted">Trocando a foto…</p>}
      {trocarFoto.isError && <p role="alert" className="text-xs text-vermelho">{erroDe(trocarFoto.error, "Não foi possível trocar a foto.")}</p>}
      {trocarFoto.isSuccess && <p className="text-xs text-muted">Foto trocada. Ela aparece aqui quando o WhatsApp atualizar.</p>}
      {editando ? (
        <form
          className="flex w-full max-w-xs items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            salvarNome.mutate();
          }}
        >
          <input
            autoFocus
            value={nome}
            maxLength={100}
            onChange={(e) => setNome(e.target.value)}
            aria-label="Nome do grupo"
            className="min-w-0 flex-1 border-b-2 border-floresta bg-transparent py-1 text-center text-lg outline-none"
          />
          <button type="submit" disabled={salvarNome.isPending || !nome.trim()} aria-label="Salvar o nome" className="rounded-md p-1.5 text-floresta-texto hover:bg-superficie-2">
            <Check size={18} />
          </button>
          <button type="button" onClick={() => (setEditando(false), setNome(conversa.nome))} aria-label="Cancelar" className="rounded-md p-1.5 hover:bg-superficie-2">
            <X size={18} />
          </button>
        </form>
      ) : (
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          {conversa.nome}
          {podeEditar && (
            <button type="button" onClick={() => setEditando(true)} aria-label="Mudar o nome do grupo" className="rounded-md p-1 text-muted hover:bg-superficie-2">
              <Pencil size={15} />
            </button>
          )}
        </h3>
      )}
      {salvarNome.isError && <p role="alert" className="text-xs text-vermelho">{erroDe(salvarNome.error, "Não foi possível mudar o nome.")}</p>}
      {conversa.perfil && <p className="text-sm text-muted">~ {conversa.perfil}</p>}
      <p className="text-sm text-muted">
        {conversa.grupo
          ? `Grupo${g ? ` · ${g.participantes.length} participante${g.participantes.length === 1 ? "" : "s"}` : ""}`
          : (formatarTelefone(conversa.telefone) ?? "Contato")}
      </p>
    </section>
  );
}

/** Recado e, na conta comercial, descrição, e-mail e site (contato ou quem escreveu no grupo). */
export function DadosComerciais({ perfil: p }: { perfil: Pick<NonNullable<Dados["perfil"]>, "recado" | "comercial"> | null | undefined }) {
  if (!p || (!p.recado && !p.comercial)) return null;
  return (
    <section className="space-y-3 bg-superficie px-4 py-3 text-sm">
      {p.recado && (
        <div>
          <p className="text-muted">Recado</p>
          <p className="whitespace-pre-wrap">{p.recado}</p>
        </div>
      )}
      {p.comercial && (
        <div className="space-y-1">
          <p className="text-muted">Conta comercial</p>
          {p.comercial.descricao && <p className="whitespace-pre-wrap">{p.comercial.descricao}</p>}
          {p.comercial.email && <p>{p.comercial.email}</p>}
          {p.comercial.site && (
            <a href={p.comercial.site} target="_blank" rel="noopener noreferrer nofollow" className="text-azul underline">
              {p.comercial.site}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

function Descricao({ conversa, dados }: { conversa: ConversaResumo; dados: Dados | undefined }) {
  const qc = useQueryClient();
  const g = dados?.grupoInfo;
  const podeEditar = Boolean(dados?.minha && dados.real && g && (!g.soAdminsEditam || g.souAdmin));
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState("");
  const salvar = useMutation({
    mutationFn: () => editarGrupo({ data: { chatId: conversa.id, descricao: texto } }),
    onSuccess: () => {
      setEditando(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "dados", conversa.id] });
    },
  });
  if (!g && !dados) return null;
  return (
    <section className="space-y-1 bg-superficie px-4 py-3 text-sm">
      <div className="flex items-center justify-between">
        <p className="text-muted">Descrição do grupo</p>
        {podeEditar && !editando && (
          <button type="button" onClick={() => (setTexto(g?.descricao ?? ""), setEditando(true))} aria-label="Mudar a descrição" className="rounded-md p-1 text-muted hover:bg-superficie-2">
            <Pencil size={15} />
          </button>
        )}
      </div>
      {editando ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
          className="space-y-2"
        >
          <textarea
            autoFocus
            value={texto}
            maxLength={2048}
            rows={4}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Descrição do grupo"
            className="w-full rounded-md border border-linha bg-superficie px-2 py-1.5 outline-none focus:border-floresta"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditando(false)} className="rounded-md px-3 py-1.5 hover:bg-superficie-2">
              Cancelar
            </button>
            <button type="submit" disabled={salvar.isPending} className="rounded-md bg-floresta px-3 py-1.5 font-medium text-white disabled:opacity-60">
              Salvar
            </button>
          </div>
          {salvar.isError && <p role="alert" className="text-xs text-vermelho">{erroDe(salvar.error, "Não foi possível mudar a descrição.")}</p>}
        </form>
      ) : g?.descricao ? (
        <TextoComLinks texto={g.descricao} deMim={false} />
      ) : (
        <p className="text-muted">{g ? (podeEditar ? "Adicione uma descrição ao grupo." : "Sem descrição.") : "O WhatsApp não respondeu agora."}</p>
      )}
      {g?.criadoEm && <p className="pt-1 text-xs text-muted">Grupo criado em {new Date(g.criadoEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>}
    </section>
  );
}

function Participantes({ conversa, dados, carregando }: { conversa: ConversaResumo; dados: Dados | undefined; carregando: boolean }) {
  const qc = useQueryClient();
  const g = dados?.grupoInfo;
  const podeAdministrar = Boolean(dados?.minha && dados.real && g?.souAdmin);
  const [adicionar, setAdicionar] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const acao = useMutation({
    mutationFn: (v: { acao: "adicionar" | "remover" | "tornar_admin" | "tirar_admin"; participantes: string[] }) =>
      participantesDoGrupo({ data: { chatId: conversa.id, ...v } }),
    onSuccess: () => {
      setMenu(null);
      setAdicionar(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "dados", conversa.id] });
    },
  });
  const conversar = useMutation({
    mutationFn: (p: Participante) => abrirConversaNova({ data: { numberId: conversa.numero.id, telefone: p.telefone!, nome: null } }),
    onSuccess: (r) => window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId })),
  });
  if (carregando) return <Carregando className="bg-superficie py-4" />;
  if (!g) return null;
  return (
    <section className="bg-superficie py-2">
      <p className="px-4 py-2 text-sm text-muted">
        {g.participantes.length} participante{g.participantes.length === 1 ? "" : "s"}
      </p>
      {podeAdministrar && (
        <button type="button" onClick={() => setAdicionar(true)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-superficie-2">
          <span className="flex size-10 items-center justify-center rounded-full bg-floresta text-white">
            <UserPlus size={18} aria-hidden />
          </span>
          Adicionar participante
        </button>
      )}
      {adicionar && (
        <EscolherPessoas
          numberId={conversa.numero.id}
          titulo="Adicionar ao grupo"
          botao="Adicionar"
          ocupado={acao.isPending}
          erro={acao.isError ? erroDe(acao.error, "Não foi possível adicionar.") : null}
          fechar={() => setAdicionar(false)}
          onEscolher={(telefones) => acao.mutate({ acao: "adicionar", participantes: telefones })}
        />
      )}
      {acao.isError && !adicionar && <p role="alert" className="px-4 py-1 text-xs text-vermelho">{erroDe(acao.error, "Não foi possível mudar o participante.")}</p>}
      <ul>
        {g.participantes.map((p) => (
          <li key={p.jid} className="relative">
            <div className="flex items-center gap-3 px-4 py-2 hover:bg-superficie-2">
              <button
                type="button"
                disabled={p.eu || !p.telefone || !conversa.podeResponder}
                onClick={() => conversar.mutate(p)}
                title={p.eu || !p.telefone ? undefined : `Conversar com ${p.nome}`}
                className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
              >
                <img
                  src={`/api/whatsapp/foto-participante/${conversa.id}?p=${encodeURIComponent(p.telefone ? `${p.telefone}@s.whatsapp.net` : p.jid)}`}
                  alt=""
                  loading="lazy"
                  onError={(e) => (e.currentTarget.style.visibility = "hidden")}
                  className="size-10 shrink-0 rounded-full bg-superficie-2 object-cover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{p.nome}</span>
                  {p.perfil && <span className="block truncate text-xs text-muted">~ {p.perfil}</span>}
                </span>
              </button>
              {p.admin && <span className="shrink-0 rounded bg-floresta-clara px-1.5 py-0.5 text-[11px] font-medium text-floresta-texto">Admin do grupo</span>}
              {podeAdministrar && !p.eu && (
                <button type="button" onClick={() => setMenu(menu === p.jid ? null : p.jid)} aria-label={`Opções para ${p.nome}`} className="rounded-md p-1 text-muted hover:bg-superficie">
                  <MoreVertical size={16} />
                </button>
              )}
            </div>
            {menu === p.jid && (
              <div role="menu" className="absolute right-4 top-11 z-10 w-48 rounded-md border border-linha bg-superficie p-1 text-sm shadow-lg">
                <button
                  type="button"
                  role="menuitem"
                  disabled={acao.isPending}
                  onClick={() => acao.mutate({ acao: p.admin ? "tirar_admin" : "tornar_admin", participantes: [p.jid] })}
                  className="block w-full rounded px-2 py-1.5 text-left hover:bg-superficie-2"
                >
                  {p.admin ? "Tirar de admin" : "Tornar admin do grupo"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={acao.isPending}
                  onClick={async () => (await confirmar(`Remover ${p.nome} do grupo?`, { confirmar: "Remover", perigo: true })) && acao.mutate({ acao: "remover", participantes: [p.jid] })}
                  className="block w-full rounded px-2 py-1.5 text-left text-vermelho hover:bg-superficie-2"
                >
                  Remover do grupo
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AcoesDoGrupo({ conversa, dados, onSaiu }: { conversa: ConversaResumo; dados: Dados; onSaiu: () => void }) {
  const qc = useQueryClient();
  const g = dados.grupoInfo;
  const [link, setLink] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const pegarLink = useMutation({ mutationFn: (novo: boolean) => linkDoGrupo({ data: { chatId: conversa.id, novo } }), onSuccess: (r) => setLink(r.link) });
  const configurar = useMutation({
    mutationFn: (v: { quem: "editar" | "enviar"; soAdmins: boolean }) => configurarGrupo({ data: { chatId: conversa.id, ...v } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "dados", conversa.id] }),
  });
  const sair = useMutation({
    mutationFn: () => sairDoGrupo({ data: { chatId: conversa.id } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
      onSaiu();
    },
  });
  return (
    <>
      {g?.souAdmin && dados.real && (
        <section className="space-y-2 bg-superficie px-4 py-3 text-sm">
          <p className="flex items-center gap-2 text-muted">
            <Settings2 size={15} aria-hidden /> Configurações do grupo
          </p>
          {(
            [
              { quem: "editar", rotulo: "Só admins editam os dados do grupo", valor: g.soAdminsEditam },
              { quem: "enviar", rotulo: "Só admins enviam mensagens", valor: g.soAdminsEnviam },
            ] as const
          ).map((o) => (
            <label key={o.quem} className="flex items-center justify-between gap-3">
              {o.rotulo}
              <input type="checkbox" checked={o.valor} disabled={configurar.isPending} onChange={(e) => configurar.mutate({ quem: o.quem, soAdmins: e.target.checked })} className="size-4 accent-floresta" />
            </label>
          ))}
          {configurar.isError && <p role="alert" className="text-xs text-vermelho">{erroDe(configurar.error, "Não foi possível mudar.")}</p>}
        </section>
      )}
      {g?.souAdmin && (
        <section className="space-y-2 bg-superficie px-4 py-3 text-sm">
          <button type="button" onClick={() => pegarLink.mutate(false)} disabled={pegarLink.isPending} className="flex w-full items-center gap-3 text-left">
            <Link2 size={18} className="text-floresta-texto" aria-hidden /> Link de convite do grupo
          </button>
          {link && (
            <div className="space-y-2 rounded-md bg-superficie-2 p-2">
              <p className="break-all font-mono text-xs">{link}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(link).then(() => (setCopiado(true), setTimeout(() => setCopiado(false), 1500)))}
                  className="flex items-center gap-1 rounded-md border border-linha px-2 py-1 text-xs hover:bg-superficie"
                >
                  <Copy size={13} aria-hidden /> {copiado ? "Copiado" : "Copiar"}
                </button>
                {dados.real && (
                  <button
                    type="button"
                    onClick={async () => (await confirmar("Redefinir o link do grupo?", { detalhe: "O link atual deixa de funcionar.", confirmar: "Redefinir" })) && pegarLink.mutate(true)}
                    className="rounded-md border border-linha px-2 py-1 text-xs hover:bg-superficie"
                  >
                    Redefinir link
                  </button>
                )}
              </div>
            </div>
          )}
          {pegarLink.isError && <p role="alert" className="text-xs text-vermelho">{erroDe(pegarLink.error, "Não foi possível ver o link.")}</p>}
        </section>
      )}
      {dados.real && (
        <section className="bg-superficie px-4 py-3 text-sm">
          <button
            type="button"
            disabled={sair.isPending}
            onClick={async () => (await confirmar(`Sair do grupo "${conversa.nome}"?`, { confirmar: "Sair do grupo", perigo: true })) && sair.mutate()}
            className="flex w-full items-center gap-3 text-left text-vermelho"
          >
            <LogOut size={18} aria-hidden /> Sair do grupo
          </button>
          {sair.isError && <p role="alert" className="mt-1 text-xs text-vermelho">{erroDe(sair.error, "Não foi possível sair do grupo.")}</p>}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- mídia, links e docs


/**
 * Documento em "Mídia, links e docs": baixa sem sair do Omni; o arquivo que o WhatsApp não tem mais
 * vira o balão vermelho embaixo dele, não uma página de erro.
 */
function DocumentoDaLista({ m }: { m: ItemDaConversa }) {
  const url = `/api/whatsapp/midia/${m.id}`;
  const baixando = useEstadoDoDownload(m.id)?.baixando === true;
  return (
    <li>
      <a
        href={url}
        download={m.arquivo ?? true}
        onClick={(e) => {
          e.preventDefault();
          void baixarMidia(url, m.id, m.arquivo);
        }}
        aria-busy={baixando}
        className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-superficie-2"
      >
        <FileText size={22} className="shrink-0 text-azul" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{m.arquivo ?? "Documento"}</span>
          <span className="block text-xs text-muted">
            {quandoCurto(m.em)}
            {m.autor && !m.deMim ? ` · ${m.autor}` : m.deMim ? " · Você" : ""}
          </span>
        </span>
        {baixando && <LoaderCircle size={16} className="shrink-0 animate-spin text-muted" aria-label="Baixando" />}
      </a>
      <FalhaAoBaixar chave={m.id} className="mx-2 mb-1" />
    </li>
  );
}

function MidiaLinksDocs({ conversa, voltar }: { conversa: ConversaResumo; voltar: () => void }) {
  const [aba, setAba] = useState<"midia" | "docs" | "links">("midia");
  const q = useQuery({ queryKey: ["whatsapp", "midia-conversa", conversa.id, aba], queryFn: () => midiaDaConversa({ data: { chatId: conversa.id, tipo: aba } }) });
  return (
    <div className="flex h-full min-h-0 flex-col bg-superficie">
      <header className="flex items-center gap-3 border-b border-linha px-4 py-3">
        <button type="button" onClick={voltar} aria-label="Voltar aos dados" className="rounded-md p-1.5 hover:bg-superficie-2">
          <ArrowLeft size={20} />
        </button>
        <h2 className="font-semibold">Mídia, links e docs</h2>
      </header>
      <div role="tablist" aria-label="Tipo" className="flex border-b border-linha">
        {(
          [
            ["midia", "Mídia"],
            ["docs", "Docs"],
            ["links", "Links"],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={`flex-1 border-b-2 py-2 text-sm font-medium ${aba === id ? "border-floresta text-floresta-texto" : "border-transparent text-muted hover:text-ink"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {q.isPending ? (
          <Carregando />
        ) : q.isError ? (
          <p className="text-sm text-vermelho">Não foi possível carregar.</p>
        ) : !q.data.length ? (
          <p className="py-8 text-center text-sm text-muted">{aba === "midia" ? "Nenhuma foto ou vídeo." : aba === "docs" ? "Nenhum documento." : "Nenhum link."}</p>
        ) : aba === "midia" ? (
          <ul className="grid grid-cols-3 gap-1">
            {q.data.map((m) => (
              <li key={m.id} className="relative aspect-square overflow-hidden rounded bg-superficie-2">
                {m.tipo === "imagem" ? (
                  <ImagemComPrevia src={`/api/whatsapp/midia/${m.id}`} alt={m.texto ?? "Foto"} baixar={`/api/whatsapp/midia/${m.id}?baixar=1`} className="size-full object-cover" />
                ) : (
                  <a href={`/api/whatsapp/midia/${m.id}`} target="_blank" rel="noopener" className="flex size-full items-center justify-center text-muted" aria-label="Abrir o vídeo">
                    <Play size={28} />
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : aba === "docs" ? (
          <ul className="space-y-1">
            {q.data.map((m) => (
              <DocumentoDaLista key={m.id} m={m} />
            ))}
          </ul>
        ) : (
          <ul className="space-y-2">
            {q.data.flatMap((m) =>
              linksDoTexto(m.texto).map((l) => (
                <li key={`${m.id}-${l.href}`} className="rounded-md bg-superficie-2 px-3 py-2">
                  <a href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-sm text-azul underline">
                    {l.texto}
                  </a>
                  <span className="text-xs text-muted">
                    {quandoCurto(m.em)}
                    {m.autor && !m.deMim ? ` · ${m.autor}` : m.deMim ? " · Você" : ""}
                  </span>
                </li>
              )),
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- escolher pessoas e novo grupo

/** Escolher pessoas dos contatos do WhatsApp (ou digitar números). */
function EscolherPessoas({
  numberId,
  titulo,
  botao,
  ocupado,
  erro,
  fechar,
  onEscolher,
  rodape,
}: {
  numberId: string;
  titulo: string;
  botao: string;
  ocupado: boolean;
  erro: string | null;
  fechar: () => void;
  onEscolher: (telefones: string[]) => void;
  rodape?: ReactNode;
}) {
  const contatos = useQuery({ queryKey: ["whatsapp", "contatos", numberId], queryFn: () => contatosDoWhatsApp({ data: { numberId } }), staleTime: 10 * 60_000 });
  const [texto, setTexto] = useState("");
  const [escolhidos, setEscolhidos] = useState<Map<string, string>>(new Map());
  const termo = texto.trim().toLowerCase();
  const digitos = texto.replace(/\D/g, "");
  const lista = (contatos.data ?? [])
    .filter((c) => !termo || (c.nome ?? "").toLowerCase().includes(termo) || (digitos.length >= 3 && c.telefone.includes(digitos)));
  const numero = telefoneComDdi(texto);
  const alternar = (telefone: string, nome: string) =>
    setEscolhidos((m) => {
      const n = new Map(m);
      if (n.has(telefone)) n.delete(telefone);
      else n.set(telefone, nome);
      return n;
    });
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[10dvh]" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <div className="flex h-[min(80dvh,44rem)] w-full max-w-md flex-col gap-3 rounded-lg bg-superficie p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded-md p-1.5 hover:bg-superficie-2">
            <X size={18} />
          </button>
        </div>
        {escolhidos.size > 0 && (
          <ul className="flex flex-wrap gap-1">
            {[...escolhidos].map(([t, nome]) => (
              <li key={t}>
                <button type="button" onClick={() => alternar(t, nome)} className="flex items-center gap-1 rounded-full bg-floresta-clara px-2 py-0.5 text-xs text-floresta-texto">
                  {nome} <X size={12} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          autoFocus
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Nome ou número"
          aria-label="Buscar pessoa"
          className="w-full rounded-md border border-linha bg-superficie px-3 py-2 outline-none focus:border-floresta"
        />
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {numero && !(contatos.data ?? []).some((c) => c.telefone === numero) && (
            <li>
              <label className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-superficie-2">
                <input type="checkbox" checked={escolhidos.has(numero)} onChange={() => alternar(numero, formatarTelefone(numero) ?? numero)} className="size-4 accent-floresta" />
                {formatarTelefone(numero) ?? numero}
              </label>
            </li>
          )}
          {lista.map((c) => (
            // Todos os contatos (sem corte): o navegador só desenha os que aparecem.
            <li key={c.jid} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 52px" }}>
              <label className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-superficie-2">
                <input
                  type="checkbox"
                  checked={escolhidos.has(c.telefone)}
                  onChange={() => alternar(c.telefone, c.nome ?? formatarTelefone(c.telefone) ?? c.telefone)}
                  className="size-4 accent-floresta"
                />
                <Avatar src={fotoDoContato(numberId, c.telefone)} nome={c.nome ?? ""} />
                <span className="min-w-0">
                  <span className="block truncate">{c.nome ?? formatarTelefone(c.telefone) ?? c.telefone}</span>
                  {c.nome && <span className="block text-xs text-muted">{formatarTelefone(c.telefone) ?? c.telefone}</span>}
                </span>
              </label>
            </li>
          ))}
          {contatos.isPending && <Carregando rotulo="Carregando os contatos" className="py-3" />}
        </ul>
        {rodape}
        {erro && (
          <p role="alert" className="text-sm text-vermelho">
            {erro}
          </p>
        )}
        <button
          type="button"
          disabled={!escolhidos.size || ocupado}
          onClick={() => onEscolher([...escolhidos.keys()])}
          className="rounded-md bg-floresta px-3 py-2 font-medium text-white disabled:opacity-60"
        >
          {ocupado ? "Aguarde…" : `${botao}${escolhidos.size ? ` (${escolhidos.size})` : ""}`}
        </button>
      </div>
    </div>
  );
}

/** Novo grupo, como no WhatsApp: as pessoas, o nome e a descrição. Abre a conversa nova. */
export function NovoGrupo({ numberId, fechar, onCriado }: { numberId: string; fechar: () => void; onCriado: (chatId: string) => void }) {
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const criar = useMutation({
    mutationFn: (participantes: string[]) => criarGrupo({ data: { numberId, nome, participantes, descricao: descricao.trim() || undefined } }),
    onSuccess: async ({ chatId }) => {
      await qc.refetchQueries({ queryKey: ["whatsapp", "conversas"] });
      onCriado(chatId);
    },
  });
  return (
    <EscolherPessoas
      numberId={numberId}
      titulo="Novo grupo"
      botao="Criar grupo"
      ocupado={criar.isPending}
      erro={criar.isError ? erroDe(criar.error, "Não foi possível criar o grupo.") : null}
      fechar={fechar}
      onEscolher={(t) => (nome.trim() ? criar.mutate(t) : undefined)}
      rodape={
        <div className="space-y-2 border-t border-linha pt-3">
          <input
            value={nome}
            maxLength={100}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Nome do grupo (ex.: Missão 5851 - Cliente)"
            aria-label="Nome do grupo"
            className="w-full rounded-md border border-linha bg-superficie px-3 py-2 outline-none focus:border-floresta"
          />
          <textarea
            value={descricao}
            maxLength={2048}
            rows={2}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Descrição (opcional)"
            aria-label="Descrição do grupo"
            className="w-full rounded-md border border-linha bg-superficie px-3 py-2 outline-none focus:border-floresta"
          />
          {!nome.trim() && <p className="text-xs text-muted">Dê um nome ao grupo. Começando por "Missão XXXX", ele se liga à missão sozinho.</p>}
        </div>
      }
    />
  );
}

// ---------------------------------------------------------------- pesquisar na conversa

/**
 * Pesquisar mensagens, como no WhatsApp Web: texto, período e quem mandou. Junta o que o Omni guarda
 * (servidor) com o histórico baixado no aparelho; tocar no resultado leva à mensagem na conversa.
 */
export function PainelDeBusca({ conversa, onFechar }: { conversa: ConversaResumo; onFechar: () => void }) {
  const [filtro, setFiltro] = useState<FiltroDaBusca>({ termo: "" });
  const [adiado, setAdiado] = useState<FiltroDaBusca>(filtro);
  useEffect(() => {
    const t = setTimeout(() => setAdiado(filtro), 300);
    return () => clearTimeout(t);
  }, [filtro]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);
  const servidor = useQuery({
    queryKey: ["whatsapp", "busca", conversa.id, adiado],
    queryFn: () => buscarNaConversa({ data: { chatId: conversa.id, termo: adiado.termo, de: adiado.de || undefined, ate: adiado.ate || undefined, autor: adiado.autor || undefined } }),
    staleTime: 30_000,
  });
  const [doAparelho, setDoAparelho] = useState<AchadoNaConversa[]>([]);
  useEffect(() => {
    const personId = pessoaDoAparelho();
    if (!personId || !temFiltro(adiado)) return setDoAparelho([]);
    let vivo = true;
    mensagensDoAparelho(personId, conversa.id, 5000)
      .then((r) => {
        if (!vivo) return;
        setDoAparelho(
          filtrarMensagens(r.mensagens, adiado).map((x) => ({ id: `h:${x.waId}`, waId: x.waId, tipo: x.tipo, texto: x.texto, arquivo: x.arquivo, em: x.em, deMim: x.deMim, autor: x.deMim ? "Você" : x.autor })),
        );
      })
      .catch(() => vivo && setDoAparelho([]));
    return () => {
      vivo = false;
    };
  }, [conversa.id, adiado]);
  // Os dois juntos, sem repetir (a mesma mensagem pode estar nos dois), os mais novos primeiro.
  const achados = (() => {
    const porWa = new Map<string, AchadoNaConversa>();
    for (const a of [...(servidor.data?.achados ?? []), ...doAparelho]) if (!porWa.has(a.waId)) porWa.set(a.waId, a);
    return [...porWa.values()].sort((a, b) => b.em.localeCompare(a.em)).slice(0, 200);
  })();
  const irPara = (a: AchadoNaConversa) => {
    window.dispatchEvent(new CustomEvent("omni:ir-para-mensagem", { detail: { chatId: conversa.id, waId: a.waId } }));
    // Fora da tela larga o painel cobre a conversa: fecha para mostrar a mensagem.
    if (window.innerWidth < 1280) onFechar();
  };
  const campo = "rounded-md border border-linha bg-superficie px-2 py-1.5 text-sm outline-none focus:border-floresta";
  return (
    <div className="flex h-full min-h-0 flex-col bg-superficie">
      <header className="flex items-center gap-3 border-b border-linha px-4 py-3">
        <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-md p-1.5 hover:bg-superficie-2">
          <X size={20} />
        </button>
        <h2 className="font-semibold">Pesquisar mensagens</h2>
      </header>
      <div className="space-y-2 border-b border-linha p-3">
        <label className="flex items-center gap-2 rounded-md bg-superficie-2 px-3 py-2 focus-within:outline-2 focus-within:outline-azul">
          <Search size={16} className="text-muted" aria-hidden />
          <input
            autoFocus
            type="search"
            value={filtro.termo}
            onChange={(e) => setFiltro((f) => ({ ...f, termo: e.target.value }))}
            placeholder="Pesquisar nesta conversa…"
            aria-label="Texto da pesquisa"
            className="w-full bg-transparent outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">
            De
            <input type="date" value={filtro.de ?? ""} onChange={(e) => setFiltro((f) => ({ ...f, de: e.target.value || undefined }))} className={`mt-0.5 w-full ${campo}`} />
          </label>
          <label className="text-xs text-muted">
            Até
            <input type="date" value={filtro.ate ?? ""} onChange={(e) => setFiltro((f) => ({ ...f, ate: e.target.value || undefined }))} className={`mt-0.5 w-full ${campo}`} />
          </label>
        </div>
        <label className="block text-xs text-muted">
          Quem mandou
          <select value={filtro.autor ?? ""} onChange={(e) => setFiltro((f) => ({ ...f, autor: e.target.value || undefined }))} className={`mt-0.5 w-full ${campo}`}>
            <option value="">Todos</option>
            <option value="eu">Você</option>
            {conversa.grupo
              ? (servidor.data?.autores ?? []).map((a) => (
                  <option key={a.jid} value={a.jid}>
                    {a.nome}
                  </option>
                ))
              : (servidor.data?.autores ?? []).slice(0, 1).map((a) => (
                  <option key={a.jid} value={a.jid}>
                    {conversa.nome}
                  </option>
                ))}
          </select>
        </label>
        {(filtro.de || filtro.ate || filtro.autor) && (
          <button type="button" onClick={() => setFiltro((f) => ({ termo: f.termo }))} className="text-xs text-azul underline">
            Limpar filtros
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!temFiltro(adiado) ? (
          <p className="px-4 py-8 text-center text-sm text-muted">Escreva ao menos 2 letras ou escolha uma data ou uma pessoa.</p>
        ) : servidor.isPending ? (
          <Carregando className="py-6" />
        ) : servidor.isError ? (
          <p className="px-4 py-6 text-sm text-vermelho">{erroDe(servidor.error, "Não foi possível pesquisar.")}</p>
        ) : !achados.length ? (
          <p className="px-4 py-8 text-center text-sm text-muted">Nenhuma mensagem encontrada.</p>
        ) : (
          <ul>
            {achados.map((a) => (
              <li key={a.waId} className="border-b border-linha">
                <button type="button" onClick={() => irPara(a)} className="block w-full px-4 py-2.5 text-left hover:bg-superficie-2">
                  <span className="flex justify-between gap-2 text-xs text-muted">
                    <span className="truncate">{a.autor ?? (a.deMim ? "Você" : "")}</span>
                    <span className="shrink-0">{diaSP(a.em).split("-").reverse().join("/")}</span>
                  </span>
                  <span className="line-clamp-3 text-sm">
                    {a.texto
                      ? trechos(a.texto, adiado.termo).map((p, i) =>
                          p.achado ? (
                            <mark key={i} className="rounded bg-amber-200 px-0.5 text-black">
                              {p.t}
                            </mark>
                          ) : (
                            <span key={i}>{p.t}</span>
                          ),
                        )
                      : (a.arquivo ?? `[${a.tipo}]`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

