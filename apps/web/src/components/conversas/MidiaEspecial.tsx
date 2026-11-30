import { formatarTelefone } from "@omni/core";
import { useMutation } from "@tanstack/react-query";
import { EyeOff, MapPin, MessageCircle, Radio, UserPlus, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { salvarContatoWhatsApp } from "../../lib/whatsapp-acoes-fns.ts";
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

/** Mensagem de voz/áudio com o botão 1× → 1,5× → 2×. */
export function AudioComVelocidade({ src, deMim }: { src: string; deMim: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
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
    <span className="mb-1 flex max-w-full items-center gap-1.5">
      <audio
        ref={audio}
        controls
        preload="none"
        src={src}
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
  );
}
