import { formatarTelefone } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChartBar, EyeOff, Loader2, MapPin, MessageCircle, Pause, Play, Radio, UserPlus, UserRound, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { marcarAudioOuvido, modoEnvioWhatsApp, type MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { salvarContatoWhatsApp, votarEnquete } from "../../lib/whatsapp-acoes-fns.ts";
import { transcreverAudio } from "../../lib/transcricao-fns.ts";
import { duracaoValida, formatarDuracao, tempoNaTela, useAudioAntecipado } from "../../lib/audio-antecipado.ts";
import { duracoesDosAudios } from "../../lib/audios-fns.ts";
import { abrirConversaNova } from "../../lib/whatsapp-aparelho-fns.ts";
import { rotuloDoSom } from "../../lib/figurinha-com-som.ts";
import { alternarSomDaFigurinha, useSomDaFigurinha } from "../../lib/tocar-som-da-figurinha.ts";
import {
  alternar,
  faixaAtual,
  posicionar,
  proximoAudio,
  rotuloDaVelocidade,
  tocar,
  trocarVelocidade,
  useEstadoDaFaixa,
  useVelocidade,
  type Faixa,
} from "../../lib/player-de-audio.ts";
import { useAcoes } from "./AcoesDaMensagem.tsx";

/**
 * O que a mensagem traz além do texto, mostrado como no WhatsApp Web (30/11/2026): localização (com
 * "Abrir no mapa"), cartão de contato (Conversar e Adicionar), visualização única (só no celular),
 * GIF (toca sozinho, sem som) e mensagem de voz com 1×, 1,5× e 2× (pelo player do Omni, que segue
 * tocando fora da conversa e emenda os áudios seguidos).
 */

type Detalhe = NonNullable<MensagemWhatsApp["detalhe"]>;
const erroDe = (e: unknown) => (e instanceof Error && e.message ? e.message : "Não foi possível agora.");

export function Localizacao({ l, deMim }: { l: NonNullable<Detalhe["localizacao"]>; deMim: boolean }) {
  const mapa = `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`;
  const sub = deMim ? "text-white/80" : "text-muted";
  return (
    <a href={mapa} target="_blank" rel="noopener noreferrer" className="mb-1 flex min-w-56 items-start gap-2 rounded-md border border-current/20 p-2 hover:bg-black/5">
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-md ${deMim ? "bg-white/15" : "bg-floresta-clara text-floresta-texto"}`}>
        {l.aoVivo ? <Radio size={20} aria-hidden /> : <MapPin size={20} aria-hidden />}
      </span>
      <span className="min-w-0">
        <b className="block truncate">{l.nome ?? (l.aoVivo ? "Localização em tempo real" : "Localização")}</b>
        {l.endereco && <span className={`block text-xs ${sub}`}>{l.endereco}</span>}
        <span className={`block text-xs ${sub}`}>{l.aoVivo ? "Acompanhe pelo celular · " : ""}Abrir no mapa</span>
      </span>
    </a>
  );
}

function UmContato({ c, deMim }: { c: NonNullable<Detalhe["contatos"]>[number]; deMim: boolean }) {
  const a = useAcoes();
  const conversa = a?.conversa;
  const telefone = c.telefones[0] ?? null;
  const pode = Boolean(conversa?.podeResponder && telefone);
  const conversar = useMutation({
    mutationFn: async () => {
      const r = await abrirConversaNova({ data: { numberId: conversa!.numero.id, telefone: telefone!, nome: c.nome } });
      window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId }));
    },
    onError: (e) => a?.aviso(erroDe(e)),
  });
  const adicionar = useMutation({
    mutationFn: () => salvarContatoWhatsApp({ data: { numberId: conversa!.numero.id, telefone: telefone!, nome: c.nome } }),
    onSuccess: (r) => a?.aviso(r.noCelular ? `${c.nome} salvo na agenda do celular.` : (r.aviso ?? "Contato salvo no Omni.")),
    onError: (e) => a?.aviso(erroDe(e)),
  });
  const botao = `flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium disabled:opacity-60 ${deMim ? "bg-white/15 hover:bg-white/25" : "bg-superficie-2 hover:bg-linha"}`;
  return (
    <div className="min-w-56">
      <div className="flex items-center gap-2 py-1">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${deMim ? "bg-white/15" : "bg-floresta-clara text-floresta-texto"}`}>
          <UserRound size={20} aria-hidden />
        </span>
        <span className="min-w-0">
          <b className="block truncate">{c.nome}</b>
          {c.telefones.map((t) => (
            <span key={t} className={`block text-xs ${deMim ? "text-white/80" : "text-muted"}`}>
              {formatarTelefone(t) ?? t}
            </span>
          ))}
        </span>
      </div>
      {pode && (
        <div className="mt-1 flex gap-1.5">
          <button type="button" onClick={() => conversar.mutate()} disabled={conversar.isPending} className={botao}>
            <MessageCircle size={13} aria-hidden /> Conversar
          </button>
          <button type="button" onClick={() => adicionar.mutate()} disabled={adicionar.isPending} className={botao}>
            <UserPlus size={13} aria-hidden /> Adicionar
          </button>
        </div>
      )}
    </div>
  );
}

export function CartaoDeContato({ contatos, deMim }: { contatos: NonNullable<Detalhe["contatos"]>; deMim: boolean }) {
  return (
    <div className="mb-1 divide-y divide-current/15 rounded-md border border-current/20 px-2 py-1">
      {contatos.map((c, i) => (
        <div key={`${c.nome}-${i}`} className="py-1">
          <UmContato c={c} deMim={deMim} />
        </div>
      ))}
    </div>
  );
}

export function VisualizacaoUnica({ tipo, deMim }: { tipo: MensagemWhatsApp["tipo"]; deMim: boolean }) {
  const o = tipo === "video" ? "Vídeo" : tipo === "audio" ? "Mensagem de voz" : "Foto";
  return (
    <p className={`mb-1 flex items-center gap-2 ${deMim ? "text-white/90" : ""}`}>
      <EyeOff size={18} aria-hidden className="shrink-0" />
      <span>
        <b className="block">{o} de visualização única</b>
        <span className={`text-xs ${deMim ? "text-white/80" : "text-muted"}`}>Por privacidade, o WhatsApp só abre no celular.</span>
      </span>
    </p>
  );
}

/**
 * Enquete, como no WhatsApp: a pergunta, cada opção com a quantidade de votos e a barra (parte de
 * quem votou), o meu voto marcado e "Ver votos" com quem escolheu o quê. Votar, pelo celular.
 */
export function Enquete({ pergunta, e, votos: votosDaMensagem, deMim, mensagemId }: { pergunta: string | null; e: NonNullable<Detalhe["enquete"]>; votos: NonNullable<MensagemWhatsApp["votos"]>; deMim: boolean; mensagemId?: string }) {
  const [ver, setVer] = useState(false);
  // Votar pelo Omni (como tocar na opção no WhatsApp): dono do número, envio real e enquete com o segredo.
  const a = useAcoes();
  const qc = useQueryClient();
  const modo = useQuery({ queryKey: ["whatsapp", "modo"], queryFn: () => modoEnvioWhatsApp(), staleTime: Infinity });
  const podeVotar = Boolean(e.votavel && mensagemId && a?.conversa.podeResponder && modo.data?.modo === "real");
  const [meuVoto, setMeuVoto] = useState<string[] | null>(null);
  const votos = meuVoto === null ? votosDaMensagem : [...votosDaMensagem.filter((v) => !v.deMim), ...(meuVoto.length ? [{ quem: "Você", deMim: true, opcoes: meuVoto, em: new Date().toISOString() }] : [])];
  const votar = useMutation({
    mutationFn: (opcoes: string[]) => votarEnquete({ data: { chatId: a!.conversa.id, mensagemId: mensagemId!, opcoes } }),
    onMutate: (opcoes) => setMeuVoto(opcoes),
    onError: (err) => {
      setMeuVoto(null);
      a?.aviso(erroDe(err));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", a?.conversa.id] }),
  });
  const escolher = (o: string) => {
    const atual = votos.find((v) => v.deMim)?.opcoes ?? [];
    votar.mutate(e.multipla ? (atual.includes(o) ? atual.filter((x) => x !== o) : [...atual, o]) : atual.includes(o) ? [] : [o]);
  };
  const total = votos.length;
  const sub = deMim ? "text-white/80" : "text-muted";
  const opcoes = e.opcoes.map((o) => ({ o, quem: votos.filter((v) => v.opcoes.includes(o)), minha: votos.some((v) => v.deMim && v.opcoes.includes(o)) }));
  return (
    <div className="mb-1 min-w-60">
      <p className="flex items-start gap-1.5 font-semibold">
        <ChartBar size={16} aria-hidden className="mt-0.5 shrink-0" /> {pergunta ?? "Enquete"}
      </p>
      <p className={`mb-2 text-xs ${sub}`}>{e.multipla ? "Selecione uma ou mais opções" : "Selecione uma opção"}</p>
      <ul className="space-y-2">
        {opcoes.map(({ o, quem, minha }) => (
          <li key={o}>
            <div
              className={`flex items-center gap-2 text-sm ${podeVotar ? "cursor-pointer" : ""}`}
              {...(podeVotar
                ? { role: "button", tabIndex: 0, "aria-pressed": minha, onClick: () => escolher(o), onKeyDown: (ev: KeyboardEvent) => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), escolher(o)) }
                : {})}
            >
              <span
                className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${minha ? (deMim ? "border-white bg-white text-floresta" : "border-floresta bg-floresta text-white") : "border-current/40"}`}
                aria-hidden
              >
                {minha && <Check size={11} />}
              </span>
              <span className="min-w-0 flex-1 break-words">{o}</span>
              <span className={`shrink-0 tabular-nums text-xs ${sub}`}>{quem.length}</span>
            </div>
            <div className={`ml-6 mt-1 h-1.5 rounded-full ${deMim ? "bg-white/20" : "bg-superficie-2"}`}>
              <div className={`h-full rounded-full ${deMim ? "bg-white" : "bg-floresta"}`} style={{ width: `${total ? (quem.length / total) * 100 : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <div className={`mt-2 flex items-center justify-between gap-2 border-t border-current/15 pt-1.5 text-xs ${sub}`}>
        <span>
          {total === 1 ? "1 voto" : `${total} votos`}
          {podeVotar ? (votar.isPending ? " · votando…" : " · toque para votar") : " · vote pelo celular"}
        </span>
        {total > 0 && (
          <button type="button" onClick={() => setVer((x) => !x)} aria-expanded={ver} className="font-medium hover:underline">
            {ver ? "Esconder votos" : "Ver votos"}
          </button>
        )}
      </div>
      {ver && (
        <dl className="mt-1.5 space-y-1.5 text-xs">
          {opcoes
            .filter((x) => x.quem.length)
            .map(({ o, quem }) => (
              <div key={o}>
                <dt className="font-semibold">{o}</dt>
                <dd className={sub}>{quem.map((q) => q.quem).join(", ")}</dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  );
}

/** GIF: o vídeo toca sozinho, em repetição e sem som (como no WhatsApp). */
export function Gif({ src }: { src: string }) {
  return (
    <span className="relative mb-1 block">
      <video src={src} autoPlay loop muted playsInline preload="metadata" className="max-h-72 max-w-full rounded-md" aria-label="GIF" />
      <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 text-[11px] font-semibold text-white">GIF</span>
    </span>
  );
}

/**
 * Transcrição da mensagem de voz, como no WhatsApp: "Transcrever" (quando a IA está ligada para
 * isso) e o texto embaixo do áudio. Só para mensagens que o Omni guarda.
 */
function TranscricaoDoAudio({ m, deMim }: { m: MensagemWhatsApp; deMim: boolean }) {
  const qc = useQueryClient();
  const modo = useQuery({ queryKey: ["whatsapp", "modo"], queryFn: () => modoEnvioWhatsApp(), staleTime: Infinity });
  const [texto, setTexto] = useState<string | null>(m.transcricao ?? null);
  const [aberta, setAberta] = useState(true);
  const transcrever = useMutation({
    mutationFn: () => transcreverAudio({ data: { mensagemId: m.id } }),
    onSuccess: (r) => {
      setTexto(r.texto);
      setAberta(true);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens"] });
    },
  });
  const sub = deMim ? "text-white/80" : "text-muted";
  const guardada = /^[0-9a-f-]{36}$/i.test(m.id) && !m.ensaio && !m.pendente;
  if (texto ?? m.transcricao)
    return (
      <div className={`mb-1 max-w-80 border-l-2 pl-2 text-sm ${deMim ? "border-white/40" : "border-floresta/40"}`}>
        <button type="button" onClick={() => setAberta((x) => !x)} aria-expanded={aberta} className={`text-xs font-medium ${sub}`}>
          Transcrição {aberta ? "▾" : "▸"}
        </button>
        {aberta && <p className="whitespace-pre-wrap italic">{texto ?? m.transcricao}</p>}
      </div>
    );
  if (!guardada || !modo.data?.transcricao) return null;
  return (
    <div className={`mb-1 text-xs ${sub}`}>
      <button type="button" onClick={() => transcrever.mutate()} disabled={transcrever.isPending} className="font-medium hover:underline disabled:opacity-60">
        {transcrever.isPending ? "Transcrevendo…" : "Transcrever"}
      </button>
      {transcrever.isError && <span className="ml-2 text-vermelho">{erroDe(transcrever.error)}</span>}
    </div>
  );
}

/**
 * Duração do áudio antes do play: a da mensagem (`detalhe.segundos`) ou, nos áudios de antes, a que a
 * Evolution guarda (uma consulta por conversa, guardada na memória da tela). `conferido`: já se sabe
 * se há duração (sem ela, o player baixa o arquivo para medir).
 */
function useDuracaoDoAudio(m: MensagemWhatsApp | undefined, chatId: string | undefined): { segundos: number | null; conferido: boolean } {
  const propria = m?.detalhe?.segundos ?? null;
  const consultar = propria === null && Boolean(chatId && m?.waId && !m.pendente && !m.ensaio);
  const q = useQuery({
    queryKey: ["whatsapp", "duracoes", chatId],
    queryFn: () => duracoesDosAudios({ data: { chatId: chatId! } }),
    enabled: consultar,
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
  });
  if (propria !== null) return { segundos: propria, conferido: true };
  if (!consultar) return { segundos: null, conferido: true };
  return { segundos: (m?.waId ? q.data?.[m.waId] : undefined) ?? null, conferido: q.isFetched || q.isError };
}

/** A faixa do player do Omni para esta mensagem (quem mandou, a conversa e o áudio seguinte). */
function useFaixaDaMensagem(m: MensagemWhatsApp | undefined, src: string, duracao: number | null): Faixa | null {
  const a = useAcoes();
  const qc = useQueryClient();
  // As mensagens mais recentes da conversa: o áudio seguinte é lido quando este termina (mesmo com a
  // conversa já fechada, vale a lista de quando ela estava aberta).
  const lista = useRef<MensagemWhatsApp[]>([]);
  lista.current = a?.mensagens ?? [];
  const conversa = a?.conversa;
  if (!m || !conversa) return null;
  const montar = (x: MensagemWhatsApp, fonte: string, segundos: number | null): Faixa => ({
    id: x.id,
    src: fonte,
    chatId: conversa.id,
    waId: x.waId ?? null,
    titulo: x.deMim ? "Você" : (x.autor ?? conversa.nome ?? "Contato"),
    subtitulo: `${conversa.grupo ? `${conversa.nome} · ` : ""}${quandoFoi(x.em)}`,
    duracao: segundos,
    seguinte: () => {
      const prox = proximoAudio(lista.current, x.id);
      return prox ? montar(prox, prox.midia ?? `/api/whatsapp/midia/${prox.id}`, prox.detalhe?.segundos ?? null) : null;
    },
    aoTocar: () => {
      // Não ouvido (0112): tocar tira a marca, no Omni e para o dono do número.
      if (!x.naoOuvido || x.deMim) return;
      qc.setQueryData<MensagemWhatsApp[]>(["whatsapp", "mensagens", conversa.id], (l) => l?.map((y) => (y.id === x.id ? { ...y, naoOuvido: false } : y)));
      void marcarAudioOuvido({ data: { messageId: x.id } }).catch(() => undefined);
    },
  });
  return montar(m, src, duracao);
}

/** "hoje, 10:42", "ontem, 18:05" ou "05/12, 09:10" (Brasília). */
function quandoFoi(iso: string): string {
  const fuso = { timeZone: "America/Sao_Paulo" } as const;
  const d = new Date(iso);
  const hora = d.toLocaleTimeString("pt-BR", { ...fuso, hour: "2-digit", minute: "2-digit" });
  const dia = (x: Date) => x.toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" });
  const hoje = new Date();
  if (dia(d) === dia(hoje)) return `hoje, ${hora}`;
  if (dia(d) === dia(new Date(hoje.getTime() - 86_400_000))) return `ontem, ${hora}`;
  return `${dia(d)}, ${hora}`;
}

/**
 * Mensagem de voz/áudio como no WhatsApp: tocar/pausar, a barra, o tempo total antes do play (o corrido
 * enquanto toca), o botão 1× → 1,5× → 2× e a transcrição. Baixar fica no menu da mensagem. Quem toca é o
 * player do Omni (lib/player-de-audio.ts, 09/12/2026): o áudio segue tocando fora da conversa, com o balão
 * flutuante, e o áudio seguinte da conversa toca sozinho. O <audio> daqui só lê a duração da cópia local.
 */
export function AudioComVelocidade({ src, deMim, m }: { src: string; deMim: boolean; m?: MensagemWhatsApp }) {
  const caixa = useRef<HTMLSpanElement>(null);
  const chatId = useAcoes()?.conversa.id;
  const duracao = useDuracaoDoAudio(m, chatId);
  const podeBaixar = !m?.pendente && !m?.ensaio;
  const id = m?.id ?? src;
  const fonte = useAudioAntecipado(src, { alvo: caixa, comecou: () => faixaAtual()?.id === id }, podeBaixar && duracao.conferido && duracao.segundos === null);
  const vel = useVelocidade();
  const tocandoAqui = useEstadoDaFaixa(id);
  const [doArquivo, setDoArquivo] = useState<number | null>(null);
  const tocando = tocandoAqui?.tocando ?? false;
  const carregando = tocandoAqui?.carregando ?? false;
  const atual = tocandoAqui?.atual ?? 0;
  const erro = tocandoAqui?.erro ?? false;
  const total = tocandoAqui?.total ?? doArquivo ?? duracao.segundos;
  const faixa = useFaixaDaMensagem(m, fonte.src, doArquivo ?? duracao.segundos);
  // Não ouvido (0112): botão na cor do contador de não lidas e um ponto ao lado do tempo, como o
  // microfone verde do WhatsApp. Só o dono do número recebe a marca; tocar tira na hora.
  const naoOuvido = Boolean(m?.naoOuvido) && !deMim && !tocandoAqui;
  // Sem mensagem (não acontece nas conversas): a faixa avulsa, só com o endereço.
  const avulsa: Faixa = { id, src: fonte.src, chatId: chatId ?? "", waId: null, titulo: "Áudio", subtitulo: "", duracao: total };
  const lerDuracao = (el: HTMLAudioElement) => {
    const d = duracaoValida(el.duration);
    if (d) setDoArquivo(d);
  };
  const sub = deMim ? "text-white/80" : "text-muted";
  return (
    <>
    <span ref={caixa} className="mb-1 flex w-72 max-w-full items-center gap-2">
      {/* Só para medir a cópia local (o OGG/Opus diz a duração com o arquivo inteiro); nunca toca. */}
      {fonte.preload === "metadata" && doArquivo === null && (
        <audio key={fonte.src} preload="metadata" src={fonte.src} onLoadedMetadata={(e) => lerDuracao(e.currentTarget)} onDurationChange={(e) => lerDuracao(e.currentTarget)} />
      )}
      <button
        type="button"
        onClick={() => alternar(faixa ?? avulsa)}
        aria-label={tocando ? "Pausar áudio" : naoOuvido ? "Tocar áudio (não ouvido)" : "Tocar áudio"}
        className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${deMim ? "bg-white/20 hover:bg-white/30" : naoOuvido ? "bg-contador text-contador-texto hover:opacity-90" : "bg-floresta-clara text-floresta-texto hover:opacity-90"}`}
      >
        {carregando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : tocando ? <Pause size={16} aria-hidden /> : <Play size={16} className="translate-x-px" aria-hidden />}
      </button>
      <input
        type="range"
        min={0}
        max={total ?? 0}
        step={0.1}
        value={Math.min(atual, total ?? 0)}
        disabled={!total}
        onChange={(e) => {
          const v = Number(e.target.value);
          // Arrastar a barra de um áudio parado começa a tocar dali, como no WhatsApp.
          if (!tocandoAqui) tocar(faixa ?? avulsa);
          posicionar(v);
        }}
        aria-label="Posição no áudio"
        aria-valuetext={`${formatarDuracao(atual)} de ${formatarDuracao(total)}`}
        // Altura de verdade (h-5): com h-1 o Firefox corta a bolinha e o anel dela na caixa do campo; a linha segue fina.
        className={`h-5 min-w-0 flex-1 cursor-pointer disabled:cursor-default ${deMim ? "accent-white" : naoOuvido ? "accent-contador" : "accent-floresta"}`}
      />
      <span className={`flex w-12 shrink-0 items-center justify-end gap-1 text-xs tabular-nums ${sub}`}>
        {naoOuvido && <span className="size-1.5 shrink-0 rounded-full bg-contador" title="Não ouvido" aria-hidden />}
        {tempoNaTela({ tocando, atual, total })}
      </span>
      <button
        type="button"
        onClick={trocarVelocidade}
        aria-label={`Velocidade ${rotuloDaVelocidade(vel)}; tocar para mudar`}
        title="Velocidade"
        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${deMim ? "bg-white/20" : "bg-superficie-2"}`}
      >
        {rotuloDaVelocidade(vel)}
      </button>
    </span>
    {erro && <p className={`mb-1 text-xs ${deMim ? "text-white/90" : "text-vermelho"}`}>Áudio indisponível agora. Toque para tentar de novo.</p>}
    {m && <TranscricaoDoAudio m={m} deMim={deMim} />}
    </>
  );
}

/**
 * O alto-falante da figurinha com som (18/12/2026), como no WhatsApp: a figurinha chega muda; tocar
 * toca o som três vezes e para (um som por vez no Omni). O som que saiu do WhatsApp fica riscado.
 */
export function SomDaFigurinha({ src, segundos }: { src: string; segundos: number | null }) {
  const estado = useSomDaFigurinha(src);
  const rotulo = estado === "erro" ? "O som não está mais disponível" : estado === "tocando" ? "Parar o som" : `Ouvir o som da figurinha (${rotuloDoSom(segundos)})`;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        alternarSomDaFigurinha(src);
      }}
      aria-label={rotulo}
      title={rotulo}
      className={`absolute bottom-1 left-1 flex items-center gap-1 rounded-full px-1.5 py-1 text-xs shadow ${estado === "tocando" ? "bg-floresta text-white" : "bg-black/60 text-white hover:bg-black/75"}`}
    >
      {estado === "tocando" ? <Volume2 size={14} aria-hidden /> : <VolumeX size={14} aria-hidden className={estado === "erro" ? "opacity-60" : undefined} />}
    </button>
  );
}
