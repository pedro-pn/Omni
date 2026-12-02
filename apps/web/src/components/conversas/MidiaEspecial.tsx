import { formatarTelefone } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChartBar, EyeOff, MapPin, MessageCircle, Radio, UserPlus, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { modoEnvioWhatsApp, type MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { salvarContatoWhatsApp, votarEnquete } from "../../lib/whatsapp-acoes-fns.ts";
import { transcreverAudio } from "../../lib/transcricao-fns.ts";
import { useAudioAntecipado } from "../../lib/audio-antecipado.ts";
import { abrirConversaNova } from "../../lib/whatsapp-aparelho-fns.ts";
import { useAcoes } from "./AcoesDaMensagem.tsx";

/**
 * O que a mensagem traz além do texto, mostrado como no WhatsApp Web (30/11/2026): localização (com
 * "Abrir no mapa"), cartão de contato (Conversar e Adicionar), visualização única (só no celular),
 * GIF (toca sozinho, sem som) e mensagem de voz com 1×, 1,5× e 2×.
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

// A velocidade escolhida vale para as próximas mensagens de voz (como no WhatsApp).
const VELOCIDADES = [1, 1.5, 2] as const;
let velocidadeEscolhida: (typeof VELOCIDADES)[number] = 1;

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

/** Mensagem de voz/áudio com o tempo total antes do play, o botão 1× → 1,5× → 2× e a transcrição. */
export function AudioComVelocidade({ src, deMim, m }: { src: string; deMim: boolean; m?: MensagemWhatsApp }) {
  const audio = useRef<HTMLAudioElement>(null);
  const fonte = useAudioAntecipado(src, audio);
  const [vel, setVel] = useState(velocidadeEscolhida);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = vel;
  }, [vel]);
  const trocar = () => {
    const prox = VELOCIDADES[(VELOCIDADES.indexOf(vel) + 1) % VELOCIDADES.length]!;
    velocidadeEscolhida = prox;
    setVel(prox);
  };
  return (
    <>
    <span className="mb-1 flex max-w-full items-center gap-1.5">
      <audio
        // Elemento novo com a cópia local: trocar só o preload antes do src faria o navegador pedir
        // o arquivo ao servidor de novo, à toa.
        key={fonte.src}
        ref={audio}
        controls
        preload={fonte.preload}
        src={fonte.src}
        // O navegador volta a 1× ao trocar a fonte: reaplica ao tocar.
        onPlay={(e) => (e.currentTarget.playbackRate = vel)}
        className="min-w-0 max-w-full"
      />
      <button
        type="button"
        onClick={trocar}
        aria-label={`Velocidade ${String(vel).replace(".", ",")}×; tocar para mudar`}
        title="Velocidade"
        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${deMim ? "bg-white/20" : "bg-superficie-2"}`}
      >
        {String(vel).replace(".", ",")}×
      </button>
    </span>
    {m && <TranscricaoDoAudio m={m} deMim={deMim} />}
    </>
  );
}
