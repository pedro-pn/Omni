import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Image as ImagemIcone, Plus, Type, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { quandoCurto } from "../../lib/datas-sp.ts";
import { marcarStatusVisto, statusDoWhatsApp, type StatusDeAlguem } from "../../lib/status-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { fotoEmPe } from "../../lib/foto-em-pe.ts";

/**
 * Status do WhatsApp no Omni (30/11/2026), como no WhatsApp Web: "Meu status" (com "Adicionar"), os
 * recentes (não vistos) e os vistos; tocar abre o visualizador em tela cheia (barras de progresso,
 * avança sozinho, tocar nos lados volta/avança). Ver marca como visto.
 */

const CHAVE = ["whatsapp", "status"];
const FUNDOS = ["#30503a", "#11437e", "#c81519", "#7b3fa0", "#d97706", "#0f766e", "#1b211d"];
const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

function Anel({ g }: { g: StatusDeAlguem }) {
  const inicial = g.meu ? "Eu" : (/\p{L}/u.exec(g.nome)?.[0] ?? "?").toUpperCase();
  return (
    <span className={`flex size-11 shrink-0 items-center justify-center rounded-full p-0.5 ${g.naoVistos ? "bg-floresta" : "bg-linha"}`}>
      <span className="flex size-full items-center justify-center rounded-full border-2 border-superficie bg-floresta-clara text-sm font-semibold text-floresta-texto">{inicial}</span>
    </span>
  );
}

export function ListaDeStatus({ onVoltar }: { onVoltar: () => void }) {
  const q = useQuery({ queryKey: CHAVE, queryFn: () => statusDoWhatsApp(), staleTime: 30_000, refetchInterval: 60_000 });
  const [vendo, setVendo] = useState<StatusDeAlguem | null>(null);
  const [postar, setPostar] = useState(false);
  const linha = (g: StatusDeAlguem) => (
    <li key={g.chave} className="border-b border-linha">
      <button type="button" onClick={() => setVendo(g)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-superficie-2">
        <Anel g={g} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{g.nome}</span>
          <span className="block text-xs text-muted">
            {g.status.length === 1 ? "1 atualização" : `${g.status.length} atualizações`} · {quandoCurto(g.ultimaEm)}
          </span>
        </span>
      </button>
    </li>
  );
  const recentes = q.data?.contatos.filter((g) => g.naoVistos > 0) ?? [];
  const vistos = q.data?.contatos.filter((g) => !g.naoVistos) ?? [];
  return (
    <>
      <div className="flex items-center gap-2 border-b border-linha bg-superficie-2 px-3 py-2 text-sm">
        <button type="button" onClick={onVoltar} aria-label="Voltar às conversas" className="flex size-8 items-center justify-center rounded-full hover:bg-superficie">
          <ArrowLeft size={18} aria-hidden />
        </button>
        <span className="flex-1 font-medium">Status</span>
        <button type="button" onClick={() => setPostar(true)} aria-label="Adicionar status" title="Adicionar status" className="flex size-8 items-center justify-center rounded-full hover:bg-superficie">
          <Plus size={18} aria-hidden />
        </button>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending ? (
          <li>
            <Carregando className="py-8" />
          </li>
        ) : q.isError ? (
          <li className="px-6 py-8 text-center text-vermelho">Não foi possível carregar os status.</li>
        ) : (
          <>
            <li className="border-b border-linha">
              <div className="flex items-center gap-3 px-4 py-2.5">
                <button type="button" onClick={() => (q.data.meus ? setVendo(q.data.meus) : setPostar(true))} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  {q.data.meus ? <Anel g={q.data.meus} /> : <span className="flex size-11 items-center justify-center rounded-full bg-floresta-clara text-floresta-texto"><Plus size={20} aria-hidden /></span>}
                  <span className="min-w-0">
                    <span className="block font-medium">Meu status</span>
                    <span className="block text-xs text-muted">{q.data.meus ? `${q.data.meus.status.length} · ${quandoCurto(q.data.meus.ultimaEm)}` : "Toque para adicionar"}</span>
                  </span>
                </button>
              </div>
            </li>
            {recentes.length > 0 && <li className="px-4 pb-1 pt-3 text-xs font-medium text-floresta-texto">Recentes</li>}
            {recentes.map(linha)}
            {vistos.length > 0 && <li className="px-4 pb-1 pt-3 text-xs font-medium text-muted">Vistos</li>}
            {vistos.map(linha)}
            {!q.data.contatos.length && <li className="px-6 py-8 text-center text-sm text-muted">Nenhum status dos seus contatos nas últimas 24 horas.</li>}
          </>
        )}
      </ul>
      {vendo && <VisualizadorDeStatus g={vendo} fechar={() => setVendo(null)} />}
      {postar && <DialogoPostarStatus real={Boolean(q.data?.real)} fechar={() => setPostar(false)} />}
    </>
  );
}

const DURACAO_MS = 5000;

function VisualizadorDeStatus({ g, fechar }: { g: StatusDeAlguem; fechar: () => void }) {
  const qc = useQueryClient();
  const primeiroNaoVisto = Math.max(0, g.status.findIndex((s) => !s.visto));
  const [i, setI] = useState(primeiroNaoVisto);
  const [progresso, setProgresso] = useState(0);
  const vistos = useRef(new Set<string>());
  const s = g.status[i]!;
  const visto = useMutation({ mutationFn: (ids: string[]) => marcarStatusVisto({ data: { ids } }), onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE }) });
  const avancar = () => (i < g.status.length - 1 ? setI(i + 1) : fechar());
  const voltar = () => setI(Math.max(0, i - 1));
  // Marca como visto o que aparece (uma vez cada).
  useEffect(() => {
    if (g.meu || s.visto || vistos.current.has(s.id)) return;
    vistos.current.add(s.id);
    visto.mutate([s.id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id]);
  // Texto e foto avançam sozinhos; vídeo e voz, quando acabam.
  useEffect(() => {
    setProgresso(0);
    if (s.tipo === "video" || s.tipo === "audio") return;
    const inicio = Date.now();
    const t = setInterval(() => {
      const p = (Date.now() - inicio) / DURACAO_MS;
      if (p >= 1) {
        clearInterval(t);
        avancar();
      } else setProgresso(p);
    }, 100);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
      if (e.key === "ArrowRight") avancar();
      if (e.key === "ArrowLeft") voltar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });
  const src = `/api/whatsapp/status/${s.id}`;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Status de ${g.nome}`} className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex gap-1 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {g.status.map((x, j) => (
          <div key={x.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
            <div className="h-full bg-white" style={{ width: `${j < i ? 100 : j === i ? progresso * 100 : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="font-medium">{g.nome}</span>
        <span className="text-sm text-white/70">{quandoCurto(s.em)}</span>
        <button type="button" onClick={fechar} aria-label="Fechar" className="ml-auto rounded-full p-1.5 hover:bg-white/10">
          <X size={22} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {s.tipo === "texto" ? (
          <div className="flex h-full w-full max-w-xl items-center justify-center p-8 text-center text-2xl font-medium sm:text-3xl" style={{ background: s.fundo ?? "#30503a" }}>
            <p className="whitespace-pre-wrap break-words">{s.texto}</p>
          </div>
        ) : s.tipo === "imagem" ? (
          <img src={src} alt={s.texto ?? "Status"} className="max-h-full max-w-full object-contain" />
        ) : s.tipo === "video" ? (
          <video key={s.id} src={src} autoPlay playsInline controls onEnded={avancar} onTimeUpdate={(e) => setProgresso(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} className="max-h-full max-w-full" />
        ) : s.tipo === "audio" ? (
          <audio key={s.id} src={src} autoPlay controls onEnded={avancar} />
        ) : (
          <p className="text-white/70">Este status abre só no celular.</p>
        )}
        <button type="button" onClick={voltar} aria-label="Status anterior" className="absolute inset-y-0 left-0 flex w-1/4 items-center justify-start pl-2 opacity-0 hover:opacity-100">
          <ChevronLeft size={32} />
        </button>
        <button type="button" onClick={avancar} aria-label="Próximo status" className="absolute inset-y-0 right-0 flex w-1/4 items-center justify-end pr-2 opacity-0 hover:opacity-100">
          <ChevronRight size={32} />
        </button>
      </div>
      {s.texto && s.tipo !== "texto" && <p className="px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 text-center">{s.texto}</p>}
    </div>,
    document.body,
  );
}

function DialogoPostarStatus({ real, fechar }: { real: boolean; fechar: () => void }) {
  const qc = useQueryClient();
  const [modo, setModo] = useState<"texto" | "midia">("texto");
  const [texto, setTexto] = useState("");
  const [fundo, setFundo] = useState(FUNDOS[0]!);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const postar = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.set("texto", texto);
      if (modo === "texto") form.set("fundo", fundo);
      if (modo === "midia" && arquivo) form.set("arquivo", await fotoEmPe(arquivo));
      const r = await fetch("/api/whatsapp/postar-status", { method: "POST", body: form });
      const corpo = (await r.json().catch(() => ({}))) as { erro?: string };
      if (!r.ok) throw new Error(corpo.erro ?? "O status não saiu.");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      fechar();
    },
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-postar" onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 id="titulo-postar" className="flex-1 text-lg font-semibold">
            Adicionar status
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        {!real && <p className="mb-3 rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente o status não vai ao WhatsApp (modo de ensaio).</p>}
        <div role="tablist" className="mb-3 flex gap-1 text-sm">
          <button type="button" role="tab" aria-selected={modo === "texto"} onClick={() => setModo("texto")} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-medium ${modo === "texto" ? "bg-floresta text-white" : "bg-superficie-2"}`}>
            <Type size={15} aria-hidden /> Texto
          </button>
          <button type="button" role="tab" aria-selected={modo === "midia"} onClick={() => setModo("midia")} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-medium ${modo === "midia" ? "bg-floresta text-white" : "bg-superficie-2"}`}>
            <ImagemIcone size={15} aria-hidden /> Foto ou vídeo
          </button>
        </div>
        {modo === "texto" ? (
          <>
            <textarea
              autoFocus
              value={texto}
              maxLength={700}
              rows={4}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Digite um status"
              aria-label="Texto do status"
              className="w-full rounded-md p-4 text-center text-lg font-medium text-white placeholder:text-white/70"
              style={{ background: fundo }}
            />
            <div role="radiogroup" aria-label="Cor de fundo" className="mt-2 flex gap-2">
              {FUNDOS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={fundo === c} aria-label={`Fundo ${c}`} onClick={() => setFundo(c)} className={`size-7 rounded-full ${fundo === c ? "ring-2 ring-ink ring-offset-2 ring-offset-superficie" : ""}`} style={{ background: c }} />
              ))}
            </div>
          </>
        ) : (
          <div className="space-y-2 text-sm">
            <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} aria-label="Foto ou vídeo" className="block w-full text-sm" />
            <input value={texto} maxLength={700} onChange={(e) => setTexto(e.target.value)} placeholder="Legenda (opcional)" aria-label="Legenda" className="w-full rounded-md border border-linha bg-superficie-2 px-3 py-2" />
          </div>
        )}
        <p className="mt-3 text-xs text-muted">Vai para os seus contatos salvos no celular e some em 24 horas.</p>
        {postar.isError && <p className="mt-2 text-sm text-vermelho">{erroDe(postar.error, "O status não saiu.")}</p>}
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => postar.mutate()}
            disabled={!real || postar.isPending || (modo === "texto" ? !texto.trim() : !arquivo)}
            className="rounded-md bg-floresta px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60"
          >
            {postar.isPending ? "Postando…" : "Postar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
