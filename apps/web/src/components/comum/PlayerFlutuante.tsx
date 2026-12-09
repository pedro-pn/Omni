import { useNavigate } from "@tanstack/react-router";
import { Loader2, Mic, Pause, Play, SkipForward, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as EventoDePonteiro } from "react";

import { formatarDuracao } from "../../lib/audio-antecipado.ts";
import { alternar, dentroDaTela, fechar, posicionar, pularParaSeguinte, rotuloDaVelocidade, trocarVelocidade, usePlayer, type Posicao } from "../../lib/player-de-audio.ts";
import { irDepoisDeAbrir } from "../../lib/whatsapp-tela.ts";

/**
 * Balão do áudio que está tocando (09/12/2026): fica por cima de tudo enquanto houver um áudio no
 * player do Omni (lib/player-de-audio.ts), em qualquer tela, também com a conversa fechada. Tocar/
 * pausar, a barra, o tempo, a velocidade, o próximo áudio da sequência, ir até a mensagem e fechar.
 * Dá para arrastar para outro canto; o lugar fica guardado neste aparelho.
 */

const CHAVE_POSICAO = "omni-player-posicao";

function posicaoGuardada(): Posicao | null {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_POSICAO) ?? "null") as Posicao | null;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

export function PlayerFlutuante() {
  const p = usePlayer();
  const navigate = useNavigate();
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Posicao | null>(null);
  const arrasto = useRef<{ dx: number; dy: number; id: number } | null>(null);
  const faixa = p.faixa;
  const aberto = Boolean(faixa);
  // Primeira vez: o lugar guardado ou o padrão (no computador, embaixo à direita, acima da caixa de
  // escrever; no celular, no alto, abaixo do cabeçalho da conversa).
  useEffect(() => {
    if (!aberto || !caixa.current) return;
    const el = caixa.current;
    const ajustar = (base?: Posicao | null) => {
      const tela = { largura: window.innerWidth, altura: window.innerHeight };
      const medida = { largura: el.offsetWidth, altura: el.offsetHeight };
      const celular = tela.largura < 768;
      const padrao = celular ? { x: (tela.largura - medida.largura) / 2, y: 64 } : { x: tela.largura - medida.largura - 24, y: tela.altura - medida.altura - 96 };
      setPos((atual) => dentroDaTela(base ?? atual ?? posicaoGuardada() ?? padrao, medida, tela));
    };
    ajustar();
    const aoRedimensionar = () => ajustar();
    window.addEventListener("resize", aoRedimensionar);
    return () => window.removeEventListener("resize", aoRedimensionar);
  }, [aberto]);
  if (!faixa) return null;
  const total = p.total ?? faixa.duracao;
  const temSeguinte = Boolean(faixa.seguinte?.());
  const irParaMensagem = () => {
    if (faixa.waId) irDepoisDeAbrir(faixa.chatId, faixa.waId);
    // Na tela única, abre ali mesmo; numa outra página, volta para ela já na conversa (o áudio segue).
    if (window.location.pathname === "/") window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: faixa.chatId }));
    else void navigate({ href: `/?conversa=${faixa.chatId}` });
  };
  const comecarArrasto = (e: EventoDePonteiro<HTMLDivElement>) => {
    // Botões, a barra e o nome não arrastam.
    if ((e.target as HTMLElement).closest("button, input, a") || !caixa.current) return;
    const r = caixa.current.getBoundingClientRect();
    arrasto.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
    caixa.current.setPointerCapture(e.pointerId);
  };
  const arrastar = (e: EventoDePonteiro<HTMLDivElement>) => {
    const a = arrasto.current;
    if (!a || a.id !== e.pointerId || !caixa.current) return;
    const el = caixa.current;
    setPos(dentroDaTela({ x: e.clientX - a.dx, y: e.clientY - a.dy }, { largura: el.offsetWidth, altura: el.offsetHeight }, { largura: window.innerWidth, altura: window.innerHeight }));
  };
  const soltar = () => {
    if (!arrasto.current) return;
    arrasto.current = null;
    try {
      if (pos) localStorage.setItem(CHAVE_POSICAO, JSON.stringify(pos));
    } catch {
      // sem armazenamento: vale só agora
    }
  };
  const botao = "flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-superficie-2 hover:text-ink";
  return (
    <div
      ref={caixa}
      role="region"
      aria-label="Áudio tocando"
      data-mensagem={faixa.id}
      onPointerDown={comecarArrasto}
      onPointerMove={arrastar}
      onPointerUp={soltar}
      onPointerCancel={soltar}
      style={pos ? { left: pos.x, top: pos.y } : { right: 24, bottom: 96, visibility: "hidden" }}
      className="fixed z-50 flex w-[min(22rem,calc(100vw-1rem))] touch-none select-none items-center gap-2.5 rounded-2xl border border-linha bg-superficie px-3 py-2.5 text-ink shadow-2xl motion-safe:animate-[omni-entrar_160ms_ease-out]"
    >
      <button
        type="button"
        onClick={() => alternar(faixa)}
        aria-label={p.tocando ? "Pausar áudio" : "Tocar áudio"}
        className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-floresta text-white hover:bg-floresta-escura"
      >
        {p.carregando ? <Loader2 size={20} className="animate-spin" aria-hidden /> : p.tocando ? <Pause size={20} aria-hidden /> : <Play size={20} className="translate-x-px" aria-hidden />}
        <span className="absolute -bottom-0.5 -right-0.5 flex size-4.5 items-center justify-center rounded-full border-2 border-superficie bg-contador text-contador-texto" aria-hidden>
          <Mic size={10} strokeWidth={2.6} />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <button type="button" onClick={irParaMensagem} title="Ir até a mensagem" className="min-w-0 flex-1 truncate text-left text-sm font-semibold hover:underline">
            {faixa.titulo}
          </button>
          <span className="shrink-0 text-xs tabular-nums text-muted" aria-live="off">
            {formatarDuracao(p.atual)} / {formatarDuracao(total)}
          </span>
        </div>
        <p className="truncate text-xs text-muted">{p.erro ? "Áudio indisponível agora. Toque para tentar de novo." : faixa.subtitulo}</p>
        <input
          type="range"
          min={0}
          max={total ?? 0}
          step={0.1}
          value={Math.min(p.atual, total ?? 0)}
          disabled={!total}
          onChange={(e) => posicionar(Number(e.target.value))}
          aria-label="Posição no áudio"
          aria-valuetext={`${formatarDuracao(p.atual)} de ${formatarDuracao(total)}`}
          // Caixa alta o bastante para a bolinha (o Firefox corta o que passa dela); a margem negativa mantém a altura do balão.
          className="-mb-2 -mt-1 block h-5 w-full cursor-pointer accent-floresta disabled:cursor-default"
        />
      </div>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <div className="flex items-center">
          <button
            type="button"
            onClick={trocarVelocidade}
            aria-label={`Velocidade ${rotuloDaVelocidade(p.velocidade)}; tocar para mudar`}
            title="Velocidade"
            className="rounded-full bg-superficie-2 px-2 py-0.5 text-xs font-semibold tabular-nums hover:bg-linha"
          >
            {rotuloDaVelocidade(p.velocidade)}
          </button>
          <button type="button" onClick={fechar} aria-label="Fechar o áudio" title="Fechar" className={botao}>
            <X size={17} aria-hidden />
          </button>
        </div>
        {temSeguinte && (
          <button type="button" onClick={pularParaSeguinte} className="flex items-center gap-1 rounded-full px-1.5 text-[11px] font-medium text-floresta-texto hover:bg-superficie-2" title="Próximo áudio da conversa">
            <SkipForward size={12} aria-hidden /> Próximo
          </button>
        )}
      </div>
    </div>
  );
}
