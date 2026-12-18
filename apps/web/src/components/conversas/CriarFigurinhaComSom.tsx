import { useMutation } from "@tanstack/react-query";
import { ChevronLeft, Film, ImageIcon, Mic, Music, Square, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { MAX_ORIGEM_DA_FIGURINHA, MAX_SEGUNDOS_DO_SOM, rotuloDoSom } from "../../lib/figurinha-com-som.ts";
import { guardarFigurinha } from "../../lib/figurinhas-fns.ts";
import { deBase64, paraFigurinha } from "../../lib/para-figurinha.ts";
import { pedirAoOmni } from "../../lib/pedir-ao-omni.ts";
import { alternarSomDaFigurinha, pararSomDaFigurinha, useSomDaFigurinha } from "../../lib/tocar-som-da-figurinha.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { relogio, useGravador } from "./gravador.ts";

/**
 * Criar uma figurinha com som (18/12/2026), como no WhatsApp: de um vídeo (a animação e o som dele,
 * a partir do ponto escolhido) ou de uma imagem com um som gravado na hora ou escolhido (até 30 s).
 * "Adicionar som" numa das minhas usa a imagem dela (a original fica sem som). A conversão é feita
 * pelo ffmpeg da Evolution (/api/whatsapp/figurinha/preparar); a prévia toca antes de guardar.
 * Sem <form>: o painel fica dentro do formulário da caixa de escrever.
 */

type Preparado = { imagem: string | null; som: string | null; segundos: number | null };
type Etapa =
  | { e: "inicio" }
  | { e: "video"; arquivo: File; url: string }
  | { e: "som"; imagem: string | null; aviso?: string }
  | { e: "pronta"; imagem: string | null; som: string; segundos: number };

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

async function preparar(arquivo: Blob, de: "video" | "audio", inicio = 0): Promise<Preparado> {
  if (arquivo.size > MAX_ORIGEM_DA_FIGURINHA) throw new Error("Arquivo grande demais (até 16 MB).");
  const r = await pedirAoOmni<Preparado>(
    `/api/whatsapp/figurinha/preparar?de=${de}${inicio ? `&inicio=${Math.floor(inicio)}` : ""}`,
    { method: "POST", body: arquivo, headers: { "Content-Type": "application/octet-stream" } },
    "Não foi possível preparar a figurinha.",
  );
  return { imagem: r.imagem ?? null, som: r.som ?? null, segundos: r.segundos ?? null };
}

/** URL de objeto de bytes em base64, liberada ao trocar. */
function useUrlDe(base64: string | null, tipo: string): string | null {
  const url = useMemo(() => (base64 ? URL.createObjectURL(new Blob([deBase64(base64)], { type: tipo })) : null), [base64, tipo]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

export function CriarFigurinhaComSom({
  base,
  pastaId,
  onFechar,
  onGuardada,
}: {
  /** Adicionar som numa das minhas: a imagem dela. */
  base: { id: string; url: string } | null;
  pastaId: string | null;
  onFechar: () => void;
  onGuardada: () => void;
}) {
  const [etapa, setEtapa] = useState<Etapa>(base ? { e: "som", imagem: null } : { e: "inicio" });
  const [erro, setErro] = useState<string | null>(null);
  /** Onde o vídeo está (a figurinha começa aí). */
  const [tempo, setTempo] = useState(0);
  const escolherVideo = useRef<HTMLInputElement>(null);
  const escolherImagem = useRef<HTMLInputElement>(null);
  const escolherAudio = useRef<HTMLInputElement>(null);
  const gravador = useGravador();
  useEffect(() => () => pararSomDaFigurinha(), []);
  useEffect(() => () => void (etapa.e === "video" && URL.revokeObjectURL(etapa.url)), [etapa]);

  const trabalho = useMutation({
    mutationFn: async (f: () => Promise<void>) => {
      setErro(null);
      await f();
    },
    onError: (e) => setErro(erroDe(e, "Não foi possível preparar a figurinha.")),
  });
  const ocupado = trabalho.isPending;

  const doVideo = (arquivo: File, inicio: number) =>
    trabalho.mutate(async () => {
      const r = await preparar(arquivo, "video", inicio);
      if (!r.imagem) throw new Error("Não foi possível ler este vídeo. Tente outro.");
      setEtapa(r.som && r.segundos ? { e: "pronta", imagem: r.imagem, som: r.som, segundos: r.segundos } : { e: "som", imagem: r.imagem, aviso: "O vídeo não tem som. Grave ou escolha um." });
    });
  const comSom = (imagem: string | null, audio: Blob) =>
    trabalho.mutate(async () => {
      const r = await preparar(audio, "audio");
      if (!r.som || !r.segundos) throw new Error("Não encontramos som neste arquivo.");
      setEtapa({ e: "pronta", imagem, som: r.som, segundos: r.segundos });
    });

  // A gravação para sozinha nos 30 s (o limite do WhatsApp).
  const { gravando, segundos, terminar } = gravador;
  const imagemDaEtapa = etapa.e === "som" ? etapa.imagem : null;
  useEffect(() => {
    if (!gravando || segundos < MAX_SEGUNDOS_DO_SOM) return;
    void terminar().then((f) => f && comSom(imagemDaEtapa, f));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao chegar no limite
  }, [gravando, segundos >= MAX_SEGUNDOS_DO_SOM]);

  const guardar = useMutation({
    mutationFn: async (p: { imagem: string | null; som: string; segundos: number }) =>
      base
        ? guardarFigurinha({ data: { figurinhaId: base.id, som: { base64: p.som, segundos: p.segundos }, pastaId } })
        : guardarFigurinha({ data: { imagem: p.imagem!, som: { base64: p.som, segundos: p.segundos }, pastaId } }),
    onSuccess: onGuardada,
    onError: (e) => setErro(erroDe(e, "Não foi possível guardar a figurinha.")),
  });

  const imagem = etapa.e === "som" || etapa.e === "pronta" ? etapa.imagem : null;
  const urlDaImagem = useUrlDe(imagem, "image/webp") ?? (base ? base.url : null);
  const urlDoSom = useUrlDe(etapa.e === "pronta" ? etapa.som : null, "audio/ogg");
  const tocando = useSomDaFigurinha(urlDoSom ?? "");

  const botao = "flex items-center justify-center gap-1.5 rounded-md border border-linha px-2 py-2 text-xs hover:bg-superficie-2 disabled:opacity-50";
  return (
    <section aria-label="Criar figurinha com som" className="p-1.5 text-sm">
      <div className="mb-1.5 flex items-center gap-1">
        {etapa.e !== "inicio" && !base && (
          <button type="button" onClick={() => (gravador.cancelar(), setErro(null), setEtapa({ e: "inicio" }))} aria-label="Voltar" className="rounded p-0.5 text-muted hover:bg-superficie-2">
            <ChevronLeft size={14} aria-hidden />
          </button>
        )}
        <h3 className="min-w-0 flex-1 truncate text-xs font-medium">{base ? "Adicionar som" : "Nova figurinha com som"}</h3>
        <button type="button" onClick={() => (gravador.cancelar(), onFechar())} aria-label="Cancelar" title="Cancelar" className="rounded p-0.5 text-muted hover:bg-superficie-2">
          <X size={14} aria-hidden />
        </button>
      </div>

      {(erro || gravador.erro) && (
        <p role="alert" className="mb-1.5 text-xs text-vermelho">
          {erro ?? gravador.erro}
        </p>
      )}

      {ocupado ? (
        <div className="flex flex-col items-center gap-1 py-6 text-xs text-muted">
          <Carregando tamanho="sm" rotulo="Preparando a figurinha" /> Preparando a figurinha…
        </div>
      ) : etapa.e === "inicio" ? (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => escolherVideo.current?.click()} className={botao}>
            <Film size={16} aria-hidden /> De um vídeo
          </button>
          <button type="button" onClick={() => escolherImagem.current?.click()} className={botao}>
            <ImageIcon size={16} aria-hidden /> Imagem e som
          </button>
          <p className="col-span-2 text-[11px] text-muted">Do vídeo saem a animação (até 8 s) e o som dele. O som toca três vezes quando a pessoa toca na figurinha.</p>
        </div>
      ) : etapa.e === "video" ? (
        <div className="flex flex-col gap-1.5">
          <video src={etapa.url} controls playsInline onTimeUpdate={(e) => setTempo(e.currentTarget.currentTime)} className="max-h-40 w-full rounded-md bg-black" />
          <button type="button" onClick={() => doVideo(etapa.arquivo, tempo)} className="rounded-md bg-floresta px-2 py-1.5 text-xs font-medium text-white">
            Usar a partir de {relogio(Math.floor(tempo))}
          </button>
          <p className="text-[11px] text-muted">Pause no ponto em que a figurinha começa.</p>
        </div>
      ) : etapa.e === "som" ? (
        <div className="flex items-center gap-2">
          <div className="flex size-20 shrink-0 items-center justify-center rounded-md bg-superficie-2">{urlDaImagem && <img src={urlDaImagem} alt="" className="max-h-full max-w-full object-contain" />}</div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {etapa.aviso && <p className="text-[11px] text-muted">{etapa.aviso}</p>}
            {gravador.gravando ? (
              <div className="flex items-center gap-1.5">
                <span className="size-2 animate-pulse rounded-full bg-vermelho" aria-hidden />
                <span className="text-xs tabular-nums">
                  {relogio(gravador.segundos)} / {relogio(MAX_SEGUNDOS_DO_SOM)}
                </span>
                <button type="button" onClick={() => void gravador.terminar().then((f) => f && comSom(etapa.imagem, f))} className={`${botao} ml-auto py-1`}>
                  <Square size={12} aria-hidden /> Parar
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => void gravador.iniciar()} className={botao}>
                  <Mic size={14} aria-hidden /> Gravar
                </button>
                <button type="button" onClick={() => escolherAudio.current?.click()} className={botao}>
                  <Music size={14} aria-hidden /> Escolher áudio
                </button>
              </div>
            )}
            <p className="text-[11px] text-muted">Até 30 segundos.</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => urlDoSom && alternarSomDaFigurinha(urlDoSom)}
            aria-label={tocando === "tocando" ? "Parar o som" : "Ouvir o som"}
            className="relative flex size-20 shrink-0 items-center justify-center rounded-md bg-superficie-2"
          >
            {urlDaImagem && <img src={urlDaImagem} alt="" className="max-h-full max-w-full object-contain" />}
            <span className="absolute bottom-0.5 left-0.5 rounded-full bg-black/60 p-0.5 text-white">{tocando === "tocando" ? <Volume2 size={12} aria-hidden /> : <VolumeX size={12} aria-hidden />}</span>
          </button>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="text-xs text-muted">Som de {rotuloDoSom(etapa.segundos)}. Toque na figurinha para ouvir.</p>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => (pararSomDaFigurinha(), setEtapa({ e: "som", imagem: etapa.imagem }))} disabled={guardar.isPending} className={`${botao} flex-1 py-1`}>
                Trocar o som
              </button>
              <button
                type="button"
                onClick={() => guardar.mutate({ imagem: etapa.imagem, som: etapa.som, segundos: etapa.segundos })}
                disabled={guardar.isPending}
                className="flex flex-1 items-center justify-center rounded-md bg-floresta px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
              >
                {guardar.isPending ? <Carregando tamanho="sm" /> : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={escolherVideo}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (f.size > MAX_ORIGEM_DA_FIGURINHA) return setErro("Vídeo grande demais (até 16 MB).");
          setErro(null);
          setTempo(0);
          setEtapa({ e: "video", arquivo: f, url: URL.createObjectURL(f) });
        }}
      />
      <input
        ref={escolherImagem}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) trabalho.mutate(async () => setEtapa({ e: "som", imagem: await paraFigurinha(f) }));
        }}
      />
      <input
        ref={escolherAudio}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && etapa.e === "som") comSom(etapa.imagem, f);
        }}
      />
    </section>
  );
}
