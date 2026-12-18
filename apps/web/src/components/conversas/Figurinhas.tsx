import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, Clock, Folder, FolderPlus, ImageIcon, MoreVertical, Pencil, Plus, RefreshCw, Sticker, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent as EventoDoMouse } from "react";

import {
  apagarFigurinha,
  apagarPastaDeFigurinhas,
  atualizarFigurinhas,
  capaDaPasta,
  criarPastaDeFigurinhas,
  enviarFigurinha,
  guardarFigurinha,
  minhasFigurinhas,
  moverFigurinha,
  renomearPastaDeFigurinhas,
  type Atualizacao,
  type Figurinhas,
} from "../../lib/figurinhas-fns.ts";
import { buscarGifs, enviarGif, type GifNaTela } from "../../lib/gifs-fns.ts";
import type { MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { rotuloDoSom } from "../../lib/figurinha-com-som.ts";
import { paraFigurinha } from "../../lib/para-figurinha.ts";
import { alternarSomDaFigurinha, useSomDaFigurinha } from "../../lib/tocar-som-da-figurinha.ts";
import { avisarEnvioNaConversa, ouvirAtalho } from "../../lib/whatsapp-tela.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { FaixaRolavel } from "../comum/FaixaRolavel.tsx";
import { avisar, confirmar } from "../comum/Confirmacao.tsx";
import { CriarFigurinhaComSom } from "./CriarFigurinhaComSom.tsx";

/**
 * Figurinhas na caixa de escrever (08/12/2026): em "Minhas", as Recentes (as 8 últimas que a pessoa
 * mandou, pelo Omni ou pelo celular) e as Minhas (criadas, guardadas de uma recebida e as favoritas
 * do celular, copiadas para o Omni ao abrir o painel); as pastas na faixa de cima, cada uma com a
 * sua capa. Tocar manda; o ⋮ (ou o botão direito) guarda, move de pasta, escolhe a capa e apaga.
 * Com som (18/12/2026): a pasta "Com som" junta as figurinhas com som, que também ficam em Todas
 * (e nas pastas da pessoa); o alto-falante no canto toca o som; criar de um vídeo ou de uma imagem
 * com som, e "Adicionar som" numa das minhas.
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);
const CHAVE = ["whatsapp", "figurinhas"] as const;
const urlDa = (id: string) => `/api/whatsapp/figurinha/minha/${id}`;
const urlDoSom = (id: string) => `${urlDa(id)}?som=1`;
/** A pasta automática das figurinhas com som (as pastas da pessoa têm id uuid). */
const COM_SOM = "com-som";

/** Ao abrir o painel, traz do celular no máximo uma vez por minuto (o servidor também segura). */
let ultimaAtualizacao = 0;

type Item = { id: string; guardada: boolean; pastaId: string | null; /** Segundos do som (null: sem som). */ som: number | null };
type Menu = { item: Item; x: number; y: number; mover: boolean };

export function BotaoFigurinhas({ chatId, comAtalho = false }: { chatId: string; /** Abre com Ctrl+Alt+S (a caixa da conversa). */ comAtalho?: boolean }) {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<"figurinhas" | "gifs">("figurinhas");
  useEffect(
    () =>
      comAtalho
        ? ouvirAtalho((a) => {
            if (a === "figurinhas") {
              setAba("figurinhas");
              setAberto((x) => !x);
            }
            if (a === "gifs") {
              setAba("gifs");
              setAberto(true);
            }
          })
        : undefined,
    [comAtalho],
  );
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    // Fora do painel fecha; o diálogo de confirmação (apagar) fica por cima e não conta como fora.
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element;
      if (!caixa.current?.contains(alvo) && !alvo.closest?.("dialog")) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  const gifsLigados = useQuery({ queryKey: ["whatsapp", "gifs", ""], queryFn: () => buscarGifs({ data: { termo: "" } }), enabled: aberto, staleTime: 5 * 60_000, retry: false });
  // Como o texto na caixa (09/12/2026): a figurinha e o GIF entram na conversa no toque, com o
  // relógio, e o painel fecha na hora; o envio segue por trás. Antes, o painel esperava o WhatsApp
  // confirmar (subir a mídia, alguns segundos) e o Omni parecia lento. Se der erro, o balão sai.
  const enviarNaHora = async (previa: Pick<MensagemWhatsApp, "tipo" | "midia" | "arquivo" | "detalhe">, enviar: () => Promise<unknown>, falhou: string) => {
    setAberto(false);
    avisarEnvioNaConversa(chatId);
    const chave = ["whatsapp", "mensagens", chatId];
    const pendente: MensagemWhatsApp = { id: `pendente-${crypto.randomUUID()}`, deMim: true, autor: null, status: null, pendente: true, em: new Date().toISOString(), texto: null, citada: null, ...previa };
    await qc.cancelQueries({ queryKey: chave });
    qc.setQueryData<MensagemWhatsApp[]>(chave, (atual) => [...(atual ?? []), pendente]);
    try {
      await enviar();
    } catch (e) {
      qc.setQueryData<MensagemWhatsApp[]>(chave, (atual) => (atual ?? []).filter((m) => m.id !== pendente.id));
      void avisar(erroDe(e, falhou));
    } finally {
      void qc.invalidateQueries({ queryKey: chave });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    }
  };
  const enviarGifNaHora = (g: GifNaTela) =>
    void enviarNaHora({ tipo: "imagem", midia: g.previa, arquivo: null }, () => enviarGif({ data: { chatId, id: g.id, ...(g.mp4 ? { mp4: g.mp4 } : {}) } }), "O GIF não saiu.");
  const enviarFigurinhaNaHora = ({ id, som }: Pick<Item, "id" | "som">) =>
    void enviarNaHora(
      { tipo: "figurinha", midia: urlDa(id), arquivo: null, detalhe: som ? { som: { segundos: som } } : null },
      // Vai para o começo das Recentes (o servidor marca quando foi usada).
      () => enviarFigurinha({ data: { chatId, id } }).then(() => qc.invalidateQueries({ queryKey: CHAVE })),
      "A figurinha não saiu.",
    );
  return (
    <div ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-label="Figurinhas"
        title="Figurinhas"
        className="flex size-10 items-center justify-center rounded-md border border-linha hover:bg-superficie-2"
      >
        <Sticker size={18} aria-hidden />
      </button>
      {aberto && (
        <div role="dialog" aria-label="Figurinhas" className="absolute bottom-12 left-0 z-30 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-linha bg-superficie shadow-xl">
          {gifsLigados.data?.disponivel && (
            <div role="tablist" aria-label="Figurinhas e GIFs" className="flex gap-0.5 border-b border-linha p-1 text-sm">
              {(
                [
                  ["figurinhas", "Figurinhas"],
                  ["gifs", "GIFs"],
                ] as const
              ).map(([id, rotulo]) => (
                <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)} className={`flex-1 rounded py-1 font-medium ${aba === id ? "bg-superficie-2" : "text-muted"}`}>
                  {rotulo}
                </button>
              ))}
            </div>
          )}
          {aba === "gifs" && gifsLigados.data?.disponivel ? <PainelDeGifs aoEscolher={enviarGifNaHora} /> : <PainelDeFigurinhas aoEscolher={enviarFigurinhaNaHora} />}
        </div>
      )}
    </div>
  );
}

function PainelDeGifs({ aoEscolher }: { aoEscolher: (g: GifNaTela) => void }) {
  // GIFs (GIPHY): a busca espera a pessoa parar de digitar.
  const [termo, setTermo] = useState("");
  const [termoBuscado, setTermoBuscado] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTermoBuscado(termo.trim()), 400);
    return () => clearTimeout(t);
  }, [termo]);
  const gifs = useQuery({ queryKey: ["whatsapp", "gifs", termoBuscado], queryFn: () => buscarGifs({ data: { termo: termoBuscado } }), staleTime: 5 * 60_000 });
  return (
    <div className="p-1.5">
      <input
        autoFocus
        type="search"
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        placeholder="Pesquisar GIFs"
        aria-label="Pesquisar GIFs"
        className="mb-1.5 w-full rounded-md border border-linha bg-superficie-2 px-2 py-1.5 text-sm"
      />
      <div className="grid max-h-56 grid-cols-3 gap-1 overflow-y-auto">
        {gifs.isPending ? (
          <Carregando className="col-span-3 py-4" />
        ) : gifs.isError ? (
          <p className="col-span-3 p-2 text-sm text-vermelho">{erroDe(gifs.error, "Não foi possível buscar os GIFs.")}</p>
        ) : gifs.data.gifs.length ? (
          gifs.data.gifs.map((g) => (
            <button key={g.id} type="button" onClick={() => aoEscolher(g)} aria-label={`Mandar o GIF ${g.titulo}`} className="aspect-square overflow-hidden rounded-md bg-superficie-2">
              <img src={g.previa} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))
        ) : (
          <p className="col-span-3 p-2 text-sm text-muted">Nenhum GIF encontrado.</p>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted">Busca pelo GIPHY: não escreva dados pessoais.</p>
    </div>
  );
}

function PainelDeFigurinhas({ aoEscolher }: { aoEscolher: (item: Pick<Item, "id" | "som">) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: CHAVE, queryFn: () => minhasFigurinhas(), staleTime: 30_000 });
  const recarregar = () => void qc.invalidateQueries({ queryKey: CHAVE });
  /** "minhas" (Recentes e todas), "com-som" (a pasta automática) ou o id da pasta aberta. */
  const [vista, setVista] = useState<string>("minhas");
  const pasta = q.data?.pastas.find((p) => p.id === vista) ?? null;
  const comSom = vista === COM_SOM;
  // A pasta aberta foi apagada (aqui ou noutra aba): volta para Minhas.
  useEffect(() => {
    if (vista !== "minhas" && !comSom && q.data && !pasta) setVista("minhas");
  }, [vista, comSom, q.data, pasta]);
  /** Criando uma figurinha com som (`base`: "Adicionar som" numa das minhas). */
  const [criandoComSom, setCriandoComSom] = useState<{ base: { id: string; url: string } | null } | null>(null);
  const [nomeando, setNomeando] = useState<{ pastaId: string | null; nome: string; moverId?: string } | null>(null);
  const [escolhendoCapa, setEscolhendoCapa] = useState(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  // Do celular: as enviadas de lá (Recentes) e as favoritas (Minhas), sem segurar o painel.
  const atualizar = useMutation({
    mutationFn: async (forcar: boolean): Promise<Atualizacao> => {
      let r = await atualizarFigurinhas({ data: { forcar } });
      let novas = r.novas;
      // Faltou tempo para copiar todas: segue enquanto estiver andando (até 5 rodadas).
      for (let i = 0; r.celular === "parcial" && r.novas && i < 5; i++) {
        recarregar();
        r = await atualizarFigurinhas({ data: { forcar: false } });
        novas += r.novas;
      }
      return { ...r, novas };
    },
    onSuccess: (r) => r.novas > 0 && recarregar(),
  });
  const { mutate: atualizarDoCelular } = atualizar;
  useEffect(() => {
    if (Date.now() - ultimaAtualizacao < 60_000) return;
    ultimaAtualizacao = Date.now();
    atualizarDoCelular(false);
  }, [atualizarDoCelular]);

  const criar = useMutation({
    mutationFn: async (f: File) => guardarFigurinha({ data: { imagem: await paraFigurinha(f), pastaId: pasta?.id ?? null } }),
    onSuccess: recarregar,
  });
  const mexer = useMutation({ mutationFn: async (f: () => Promise<unknown>) => f(), onSuccess: recarregar });
  const nomear = useMutation({
    mutationFn: async (n: { pastaId: string | null; nome: string; moverId?: string }) => {
      if (n.pastaId) {
        await renomearPastaDeFigurinhas({ data: { id: n.pastaId, nome: n.nome } });
        return n.pastaId;
      }
      const { id } = await criarPastaDeFigurinhas({ data: { nome: n.nome } });
      if (n.moverId) await moverFigurinha({ data: { id: n.moverId, pastaId: id } });
      return id;
    },
    onSuccess: async (id) => {
      // Abre a pasta só com ela já na lista (senão a tela volta para Minhas).
      await qc.invalidateQueries({ queryKey: CHAVE });
      setNomeando(null);
      setVista(id);
    },
  });

  const erro = [
    [criar, "Não foi possível criar a figurinha."],
    [mexer, "Não foi possível mudar a figurinha."],
    [nomear, "Não foi possível salvar a pasta."],
  ].flatMap(([m, padrao]) => {
    const x = m as { isError: boolean; error: unknown };
    return x.isError ? [erroDe(x.error, padrao as string)] : [];
  })[0];

  const tocar = (item: Item) => {
    if (escolhendoCapa && pasta) {
      setEscolhendoCapa(false);
      mexer.mutate(() => capaDaPasta({ data: { pastaId: pasta.id, figurinhaId: item.id } }));
      return;
    }
    aoEscolher(item);
  };
  const abrirMenu = (item: Item, e: EventoDoMouse) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ item, x: Math.min(e.clientX, window.innerWidth - 232), y: Math.min(e.clientY, window.innerHeight - 280), mover: false });
  };

  const salvarNome = () => {
    if (nomeando && nomeando.nome.trim() && !nomear.isPending) nomear.mutate({ ...nomeando, nome: nomeando.nome.trim() });
  };

  const d = q.data;
  const minhas = d?.minhas ?? [];
  const daVista = comSom ? minhas.filter((m) => m.som) : pasta ? minhas.filter((m) => m.pastaId === pasta.id) : minhas;
  const abrir = (v: string) => (setVista(v), setEscolhendoCapa(false), setCriandoComSom(null));
  const grade = "grid grid-cols-4 gap-1";
  return (
    <div className="relative">
      {/* Faixa das pastas: Minhas e uma por pasta, com a capa. */}
      <div className="flex items-center gap-1 border-b border-linha pr-1">
        <FaixaRolavel role="tablist" rotulo="Pastas de figurinhas" ativa={vista} className="min-w-0 flex-1" classeFaixa="gap-1 px-1.5 py-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={vista === "minhas"}
            onClick={() => abrir("minhas")}
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs ${vista === "minhas" ? "bg-floresta text-white" : "bg-superficie-2 text-muted hover:text-ink"}`}
          >
            <Sticker size={14} aria-hidden /> Minhas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={comSom}
            onClick={() => abrir(COM_SOM)}
            title="Figurinhas com som"
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs ${comSom ? "bg-floresta text-white" : "bg-superficie-2 text-muted hover:text-ink"}`}
          >
            <Volume2 size={14} aria-hidden /> Com som
          </button>
          {d?.pastas.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={vista === p.id}
              title={p.nome}
              onClick={() => abrir(p.id)}
              className={`flex shrink-0 items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2.5 text-xs ${vista === p.id ? "bg-floresta text-white" : "bg-superficie-2 text-muted hover:text-ink"}`}
            >
              <span className="flex size-6 items-center justify-center overflow-hidden rounded-full bg-superficie">
                {p.capaId ? <img src={urlDa(p.capaId)} alt="" className="size-full object-contain" /> : <Folder size={13} className="text-muted" aria-hidden />}
              </span>
              <span className="max-w-[7rem] truncate">{p.nome}</span>
            </button>
          ))}
        </FaixaRolavel>
        <button type="button" onClick={() => setNomeando({ pastaId: null, nome: "" })} aria-label="Nova pasta" title="Nova pasta" className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-superficie-2 hover:text-ink">
          <FolderPlus size={16} aria-hidden />
        </button>
      </div>

      {nomeando && (
        // Sem <form>: o painel fica dentro do formulário da caixa de escrever.
        <div className="flex items-center gap-1 border-b border-linha p-1.5">
          <input
            autoFocus
            value={nomeando.nome}
            onChange={(e) => setNomeando({ ...nomeando, nome: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                salvarNome();
              }
              if (e.key === "Escape") {
                // Esc cancela o nome, sem fechar o painel.
                e.stopPropagation();
                setNomeando(null);
              }
            }}
            maxLength={40}
            placeholder={nomeando.pastaId ? "Novo nome da pasta" : "Nome da nova pasta"}
            aria-label={nomeando.pastaId ? "Novo nome da pasta" : "Nome da nova pasta"}
            className="min-w-0 flex-1 rounded-md border border-linha bg-superficie-2 px-2 py-1 text-sm"
          />
          <button type="button" onClick={salvarNome} disabled={!nomeando.nome.trim() || nomear.isPending} className="flex items-center gap-1 rounded-md bg-floresta px-2 py-1 text-xs font-medium text-white disabled:opacity-50">
            <Check size={14} aria-hidden /> {nomeando.pastaId ? "Salvar" : "Criar"}
          </button>
          <button type="button" onClick={() => setNomeando(null)} aria-label="Cancelar" className="rounded-md p-1 text-muted hover:bg-superficie-2">
            <X size={14} aria-hidden />
          </button>
        </div>
      )}

      {comSom && !nomeando && (
        <div className="flex items-center gap-1 border-b border-linha px-1.5 py-1 text-xs">
          <button type="button" onClick={() => abrir("minhas")} aria-label="Voltar para Minhas" className="rounded p-0.5 text-muted hover:bg-superficie-2">
            <ChevronLeft size={14} aria-hidden />
          </button>
          <span className="min-w-0 flex-1 truncate font-medium">
            Com som <span className="font-normal text-muted">· {daVista.length}</span>
          </span>
          <span className="truncate text-muted">Também ficam em Todas</span>
        </div>
      )}

      {pasta && !nomeando && (
        <div className="flex items-center gap-1 border-b border-linha px-1.5 py-1 text-xs">
          <button type="button" onClick={() => setVista("minhas")} aria-label="Voltar para Minhas" className="rounded p-0.5 text-muted hover:bg-superficie-2">
            <ChevronLeft size={14} aria-hidden />
          </button>
          <span className="min-w-0 flex-1 truncate font-medium">
            {pasta.nome} <span className="font-normal text-muted">· {pasta.total}</span>
          </span>
          <button
            type="button"
            onClick={() => setEscolhendoCapa((x) => !x)}
            disabled={!pasta.total}
            aria-pressed={escolhendoCapa}
            title="Escolher a figurinha da capa"
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 disabled:opacity-40 ${escolhendoCapa ? "bg-floresta text-white" : "text-muted hover:bg-superficie-2 hover:text-ink"}`}
          >
            <ImageIcon size={13} aria-hidden /> Capa
          </button>
          <button type="button" onClick={() => setNomeando({ pastaId: pasta.id, nome: pasta.nome })} aria-label="Renomear pasta" title="Renomear pasta" className="rounded p-1 text-muted hover:bg-superficie-2 hover:text-ink">
            <Pencil size={13} aria-hidden />
          </button>
          <button
            type="button"
            onClick={async () =>
              (await confirmar(`Apagar a pasta "${pasta.nome}"?`, { detalhe: "As figurinhas dela continuam nas suas, sem pasta.", confirmar: "Apagar pasta", perigo: true })) &&
              mexer.mutate(() => apagarPastaDeFigurinhas({ data: { id: pasta.id } }))
            }
            aria-label="Apagar pasta"
            title="Apagar pasta"
            className="rounded p-1 text-muted hover:bg-superficie-2 hover:text-vermelho"
          >
            <Trash2 size={13} aria-hidden />
          </button>
        </div>
      )}
      {escolhendoCapa && <p className="bg-superficie-2 px-2 py-1 text-xs">Toque na figurinha que vai na capa da pasta.</p>}

      {erro && (
        <p role="alert" className="px-2 pt-2 text-xs text-vermelho">
          {erro}
        </p>
      )}

      <div className="max-h-72 overflow-y-auto p-1.5" onScroll={() => menu && setMenu(null)}>
        {criandoComSom ? (
          <CriarFigurinhaComSom
            base={criandoComSom.base}
            pastaId={pasta?.id ?? null}
            onFechar={() => setCriandoComSom(null)}
            onGuardada={() => {
              setCriandoComSom(null);
              recarregar();
              if (!pasta) setVista(COM_SOM);
            }}
          />
        ) : q.isPending ? (
          <Carregando className="py-4" />
        ) : q.isError ? (
          <p className="p-2 text-sm text-vermelho">{erroDe(q.error, "Não foi possível carregar as figurinhas.")}</p>
        ) : (
          <>
            {!pasta && !comSom && d!.recentes.length > 0 && (
              <section aria-label="Recentes" className="mb-2">
                <h3 className="mb-1 flex items-center gap-1 px-0.5 text-xs font-medium text-muted">
                  <Clock size={12} aria-hidden /> Recentes
                </h3>
                <div className={grade}>
                  {d!.recentes.map((r) => {
                    const item = { id: r.id, guardada: r.guardada, pastaId: minhas.find((m) => m.id === r.id)?.pastaId ?? null, som: r.som };
                    return <ItemDaGrade key={r.id} item={item} onTocar={tocar} onMenu={abrirMenu} />;
                  })}
                </div>
              </section>
            )}
            <section aria-label={pasta ? pasta.nome : comSom ? "Com som" : "Todas"}>
              {!pasta && !comSom && (
                <h3 className="mb-1 flex items-center gap-1 px-0.5 text-xs font-medium text-muted">
                  <Sticker size={12} aria-hidden /> Todas
                  {atualizar.isPending ? (
                    <span className="ml-auto flex items-center gap-1 font-normal">
                      <Carregando tamanho="sm" rotulo="Buscando no celular" /> Buscando no celular…
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => atualizar.mutate(true)}
                      title="Buscar de novo as favoritas do celular"
                      aria-label="Buscar de novo as favoritas do celular"
                      className="ml-auto rounded p-0.5 hover:bg-superficie-2 hover:text-ink"
                    >
                      <RefreshCw size={12} aria-hidden />
                    </button>
                  )}
                </h3>
              )}
              <div className={grade}>
                <button
                  type="button"
                  onClick={() => (comSom ? setCriandoComSom({ base: null }) : arquivo.current?.click())}
                  disabled={criar.isPending}
                  title={comSom ? "Criar figurinha com som (de um vídeo ou de uma imagem com som)" : pasta ? "Criar figurinha nesta pasta" : "Criar figurinha de uma imagem"}
                  className="relative flex aspect-square items-center justify-center rounded-md border border-dashed border-linha text-muted hover:bg-superficie-2 disabled:opacity-50"
                >
                  {criar.isPending ? <Carregando tamanho="sm" /> : <Plus size={24} aria-label={comSom ? "Criar figurinha com som" : "Criar figurinha"} />}
                  {comSom && <Volume2 size={12} className="absolute bottom-1 right-1" aria-hidden />}
                </button>
                {daVista.map((m) => (
                  <ItemDaGrade key={m.id} item={{ id: m.id, guardada: true, pastaId: m.pastaId, som: m.som }} capa={pasta?.capaId === m.id} onTocar={tocar} onMenu={abrirMenu} />
                ))}
              </div>
              {!daVista.length && (
                <p className="px-1 pt-2 text-xs text-muted">
                  {comSom
                    ? "Nenhuma figurinha com som ainda. Crie de um vídeo ou de uma imagem com som (+), guarde uma recebida pelo menu dela ou adicione som numa das suas (⋮)."
                    : pasta
                      ? "Pasta vazia. Crie uma figurinha aqui (+) ou mova outras pelo menu de cada uma (⋮)."
                      : "Crie de uma imagem (+) ou guarde uma figurinha recebida pelo menu dela. As favoritas do celular aparecem aqui."}
                </p>
              )}
              {!pasta && atualizar.data?.celular === "indisponivel" && <p className="px-1 pt-2 text-[11px] text-muted">Não foi possível ler todas as favoritas do celular agora. Tente de novo mais tarde.</p>}
            </section>
          </>
        )}
      </div>

      {menu && d && (
        <MenuDaFigurinha
          menu={menu}
          pastas={d.pastas}
          pastaAberta={pasta?.id ?? null}
          onFechar={() => setMenu(null)}
          onMover={(mover) => setMenu({ ...menu, mover })}
          onAcao={(f) => (setMenu(null), mexer.mutate(f))}
          onNovaPasta={() => (setMenu(null), setNomeando({ pastaId: null, nome: "", moverId: menu.item.id }))}
          onAdicionarSom={() => (setMenu(null), setCriandoComSom({ base: { id: menu.item.id, url: urlDa(menu.item.id) } }))}
        />
      )}

      <input
        ref={arquivo}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) criar.mutate(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function ItemDaGrade({ item, capa = false, onTocar, onMenu }: { item: Item; capa?: boolean; onTocar: (i: Item) => void; onMenu: (i: Item, e: EventoDoMouse) => void }) {
  return (
    <div className="group relative" onContextMenu={(e) => onMenu(item, e)}>
      <button
        type="button"
        onClick={() => onTocar(item)}
        className={`flex aspect-square w-full items-center justify-center rounded-md p-1 hover:bg-superficie-2 ${capa ? "ring-2 ring-floresta" : ""}`}
        aria-label={item.som ? "Mandar esta figurinha com som" : "Mandar esta figurinha"}
      >
        <img src={urlDa(item.id)} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
      </button>
      {item.som !== null && <OuvirAFigurinha id={item.id} segundos={item.som} />}
      <button
        type="button"
        onClick={(e) => onMenu(item, e)}
        aria-label="Mais ações da figurinha"
        title="Mais ações"
        className="absolute right-0 top-0 hidden rounded-full bg-superficie p-0.5 shadow group-hover:flex group-focus-within:flex pointer-coarse:flex"
      >
        <MoreVertical size={12} aria-hidden />
      </button>
    </div>
  );
}

/** O alto-falante no canto da figurinha com som: toca o som (três vezes) sem mandar a figurinha. */
function OuvirAFigurinha({ id, segundos }: { id: string; segundos: number }) {
  const estado = useSomDaFigurinha(urlDoSom(id));
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        alternarSomDaFigurinha(urlDoSom(id));
      }}
      aria-label={estado === "tocando" ? "Parar o som" : `Ouvir o som (${rotuloDoSom(segundos)})`}
      title={estado === "erro" ? "Não foi possível tocar o som" : estado === "tocando" ? "Parar o som" : `Ouvir o som (${rotuloDoSom(segundos)})`}
      className={`absolute bottom-0 left-0 flex rounded-full p-0.5 shadow ${estado === "tocando" ? "bg-floresta text-white" : "bg-superficie text-muted hover:text-ink"}`}
    >
      {estado === "tocando" ? <Volume2 size={12} aria-hidden /> : <VolumeX size={12} aria-hidden className={estado === "erro" ? "text-vermelho" : undefined} />}
    </button>
  );
}

function MenuDaFigurinha({
  menu,
  pastas,
  pastaAberta,
  onFechar,
  onMover,
  onAcao,
  onNovaPasta,
  onAdicionarSom,
}: {
  menu: Menu;
  pastas: Figurinhas["pastas"];
  pastaAberta: string | null;
  onFechar: () => void;
  onMover: (mover: boolean) => void;
  onAcao: (f: () => Promise<unknown>) => void;
  onNovaPasta: () => void;
  onAdicionarSom: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fora = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onFechar();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onFechar();
    };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", tecla, true);
    };
  }, [onFechar]);
  const { item } = menu;
  const opcao = "flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-superficie-2";
  return (
    <div ref={ref} role="menu" aria-label="Ações da figurinha" className="fixed z-50 max-h-72 w-56 overflow-y-auto rounded-md border border-linha bg-superficie py-1 text-sm shadow-xl" style={{ left: menu.x, top: menu.y }}>
      {menu.mover ? (
        <>
          <button type="button" role="menuitem" onClick={() => onMover(false)} className={`${opcao} text-muted`}>
            <ChevronLeft size={14} aria-hidden /> Mover para…
          </button>
          {pastas.map((p) => (
            <button key={p.id} type="button" role="menuitem" disabled={item.pastaId === p.id} onClick={() => onAcao(() => moverFigurinha({ data: { id: item.id, pastaId: p.id } }))} className={`${opcao} disabled:opacity-50`}>
              <Folder size={14} aria-hidden /> <span className="truncate">{p.nome}</span>
              {item.pastaId === p.id && <Check size={14} className="ml-auto" aria-label="(está aqui)" />}
            </button>
          ))}
          {item.pastaId && (
            <button type="button" role="menuitem" onClick={() => onAcao(() => moverFigurinha({ data: { id: item.id, pastaId: null } }))} className={opcao}>
              <X size={14} aria-hidden /> Tirar da pasta
            </button>
          )}
          <button type="button" role="menuitem" onClick={onNovaPasta} className={opcao}>
            <FolderPlus size={14} aria-hidden /> Nova pasta…
          </button>
        </>
      ) : (
        <>
          {!item.guardada && (
            <button type="button" role="menuitem" onClick={() => onAcao(() => moverFigurinha({ data: { id: item.id, pastaId: null } }))} className={opcao}>
              <Plus size={14} aria-hidden /> Guardar nas minhas
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => onMover(true)} className={opcao}>
            <Folder size={14} aria-hidden /> Mover para pasta…
          </button>
          {item.som !== null ? (
            <button type="button" role="menuitem" onClick={() => (onFechar(), alternarSomDaFigurinha(urlDoSom(item.id)))} className={opcao}>
              <Volume2 size={14} aria-hidden /> Ouvir o som ({rotuloDoSom(item.som)})
            </button>
          ) : (
            <button type="button" role="menuitem" onClick={onAdicionarSom} className={opcao}>
              <Volume2 size={14} aria-hidden /> Adicionar som…
            </button>
          )}
          {pastaAberta && item.pastaId === pastaAberta && (
            <button type="button" role="menuitem" onClick={() => onAcao(() => capaDaPasta({ data: { pastaId: pastaAberta, figurinhaId: item.id } }))} className={opcao}>
              <ImageIcon size={14} aria-hidden /> Usar como capa da pasta
            </button>
          )}
          {item.guardada && (
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                onFechar();
                if (await confirmar("Apagar esta figurinha das suas?", { detalhe: "Se veio das favoritas do celular, ela não volta para o Omni.", confirmar: "Apagar", perigo: true }))
                  onAcao(() => apagarFigurinha({ data: { id: item.id } }));
              }}
              className={`${opcao} text-vermelho`}
            >
              <Trash2 size={14} aria-hidden /> Apagar das minhas
            </button>
          )}
        </>
      )}
    </div>
  );
}
