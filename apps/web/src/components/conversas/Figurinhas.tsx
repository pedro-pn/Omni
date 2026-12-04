import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sticker, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { apagarFigurinha, enviarFigurinha, guardarFigurinha, minhasFigurinhas } from "../../lib/figurinhas-fns.ts";
import { buscarGifs, enviarGif } from "../../lib/gifs-fns.ts";
import { ouvirAtalho } from "../../lib/whatsapp-tela.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Figurinhas na caixa de escrever, como no WhatsApp Web (30/11/2026): as minhas (criadas de uma
 * imagem ou guardadas de uma recebida), as recentes das minhas conversas e as favoritas do celular.
 * Tocar manda; "+" cria uma figurinha de uma imagem (512×512, no próprio navegador).
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

/** Imagem → figurinha 512×512 (WebP onde o navegador gera; senão PNG), centralizada, sem cortar. */
async function paraFigurinha(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falhou) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falhou(new Error("Não foi possível abrir a imagem."));
      i.src = url;
    });
    const tela = document.createElement("canvas");
    tela.width = 512;
    tela.height = 512;
    const ctx = tela.getContext("2d")!;
    const escala = Math.min(512 / img.width, 512 / img.height);
    const l = Math.round(img.width * escala);
    const a = Math.round(img.height * escala);
    ctx.drawImage(img, Math.round((512 - l) / 2), Math.round((512 - a) / 2), l, a);
    const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/webp", 0.85));
    if (!blob) throw new Error("Não foi possível criar a figurinha.");
    if (blob.size > 1024 * 1024) throw new Error("A figurinha ficou grande demais. Use uma imagem mais simples.");
    const dados = await blob.arrayBuffer();
    let binario = "";
    const bytes = new Uint8Array(dados);
    for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binario);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BotaoFigurinhas({ chatId, comAtalho = false }: { chatId: string; /** Abre com Ctrl+Alt+S (a caixa da conversa). */ comAtalho?: boolean }) {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  useEffect(
    () =>
      comAtalho
        ? ouvirAtalho((a) => {
            if (a === "figurinhas") setAberto((x) => !x);
            if (a === "gifs") {
              setAba("gifs");
              setAberto(true);
            }
          })
        : undefined,
    [comAtalho],
  );
  const [aba, setAba] = useState<"minhas" | "recentes" | "celular" | "gifs">("minhas");
  // GIFs (GIPHY): a busca espera a pessoa parar de digitar.
  const [termo, setTermo] = useState("");
  const [termoBuscado, setTermoBuscado] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTermoBuscado(termo.trim()), 400);
    return () => clearTimeout(t);
  }, [termo]);
  const gifs = useQuery({ queryKey: ["whatsapp", "gifs", termoBuscado], queryFn: () => buscarGifs({ data: { termo: termoBuscado } }), enabled: aberto && aba === "gifs", staleTime: 5 * 60_000 });
  const gifsLigados = useQuery({ queryKey: ["whatsapp", "gifs", ""], queryFn: () => buscarGifs({ data: { termo: "" } }), enabled: aberto, staleTime: 5 * 60_000, retry: false });
  const caixa = useRef<HTMLDivElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const q = useQuery({ queryKey: ["whatsapp", "figurinhas"], queryFn: () => minhasFigurinhas(), enabled: aberto, staleTime: 60_000 });
  // Favorita do celular que o WhatsApp não entrega mais (arquivo vencido): sai da grade.
  const [semImagem, setSemImagem] = useState<ReadonlySet<string>>(new Set());
  const doCelular = q.data?.celular.figurinhas.filter((f) => !semImagem.has(f.id)) ?? [];
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  const enviarUmGif = useMutation({
    mutationFn: (id: string) => enviarGif({ data: { chatId, id } }),
    onSuccess: () => {
      setAberto(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", chatId] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
  const enviar = useMutation({
    mutationFn: (origem: { tipo: "minha" | "mensagem"; id: string } | { tipo: "celular"; id: string }) => enviarFigurinha({ data: { chatId, origem } }),
    onSuccess: () => {
      setAberto(false);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", chatId] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
  const criar = useMutation({
    mutationFn: async (f: File) => guardarFigurinha({ data: { imagem: await paraFigurinha(f) } }),
    onSuccess: () => {
      setAba("minhas");
      void qc.invalidateQueries({ queryKey: ["whatsapp", "figurinhas"] });
    },
  });
  const apagar = useMutation({
    mutationFn: (id: string) => apagarFigurinha({ data: { id } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "figurinhas"] }),
  });
  const erro = enviar.isError
    ? erroDe(enviar.error, "A figurinha não saiu.")
    : criar.isError
      ? erroDe(criar.error, "Não foi possível criar a figurinha.")
      : enviarUmGif.isError
        ? erroDe(enviarUmGif.error, "O GIF não saiu.")
        : null;
  const item = "relative flex aspect-square items-center justify-center rounded-md p-1 hover:bg-superficie-2 disabled:opacity-50";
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
        <div role="dialog" aria-label="Figurinhas" className="absolute bottom-12 left-0 z-30 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-linha bg-superficie shadow-xl">
          <div role="tablist" aria-label="Figurinhas" className="flex gap-0.5 border-b border-linha p-1 text-sm">
            {(
              [
                ["minhas", "Minhas"],
                ["recentes", "Recentes"],
                ["celular", "Do celular"],
                ...(gifsLigados.data?.disponivel ? ([["gifs", "GIFs"]] as const) : []),
              ] as const
            ).map(([id, rotulo]) => (
              <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)} className={`flex-1 rounded py-1 font-medium ${aba === id ? "bg-superficie-2" : "text-muted"}`}>
                {rotulo}
              </button>
            ))}
          </div>
          {erro && (
            <p role="alert" className="px-2 pt-2 text-xs text-vermelho">
              {erro}
            </p>
          )}
          {aba === "gifs" ? (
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
                    <button key={g.id} type="button" disabled={enviarUmGif.isPending} onClick={() => enviarUmGif.mutate(g.id)} aria-label={`Mandar o GIF ${g.titulo}`} className="aspect-square overflow-hidden rounded-md bg-superficie-2 disabled:opacity-50">
                      <img src={g.previa} alt="" loading="lazy" className="size-full object-cover" />
                    </button>
                  ))
                ) : (
                  <p className="col-span-3 p-2 text-sm text-muted">Nenhum GIF encontrado.</p>
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted">Busca pelo GIPHY: não escreva dados pessoais.</p>
            </div>
          ) : (
          <div className="grid max-h-64 grid-cols-4 gap-1 overflow-y-auto p-1.5">
            {q.isPending ? (
              <Carregando className="col-span-4 py-4" />
            ) : q.isError ? (
              <p className="col-span-4 p-2 text-sm text-vermelho">{erroDe(q.error, "Não foi possível carregar as figurinhas.")}</p>
            ) : aba === "minhas" ? (
              <>
                <button type="button" onClick={() => arquivo.current?.click()} disabled={criar.isPending} title="Criar figurinha de uma imagem" className={`${item} border border-dashed border-linha text-muted`}>
                  {criar.isPending ? <Carregando tamanho="sm" /> : <Plus size={24} aria-label="Criar figurinha" />}
                </button>
                {q.data.minhas.map((f) => (
                  <div key={f.id} className="group relative">
                    <button type="button" disabled={enviar.isPending} onClick={() => enviar.mutate({ tipo: "minha", id: f.id })} className={`${item} w-full`} aria-label="Mandar esta figurinha">
                      <img src={`/api/whatsapp/figurinha/minha/${f.id}`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => (await confirmar("Apagar esta figurinha das suas?", { confirmar: "Apagar", perigo: true })) && apagar.mutate(f.id)}
                      aria-label="Apagar esta figurinha"
                      className="absolute right-0 top-0 hidden rounded-full bg-superficie p-0.5 shadow group-hover:block"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {!q.data.minhas.length && <p className="col-span-3 self-center px-1 text-xs text-muted">Crie de uma imagem (+) ou guarde uma figurinha recebida pelo menu dela.</p>}
              </>
            ) : aba === "recentes" ? (
              q.data.recentes.length ? (
                q.data.recentes.map((f) => (
                  <button key={f.mensagemId} type="button" disabled={enviar.isPending} onClick={() => enviar.mutate({ tipo: "mensagem", id: f.mensagemId })} className={item} aria-label="Mandar esta figurinha">
                    <img src={`/api/whatsapp/midia/${f.mensagemId}`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
                  </button>
                ))
              ) : (
                <p className="col-span-4 p-2 text-sm text-muted">Nenhuma figurinha nas suas conversas ainda.</p>
              )
            ) : !q.data.celular.disponivel ? (
              <p className="col-span-4 p-2 text-sm text-muted">Não foi possível ler as figurinhas do celular agora (o WhatsApp precisa estar conectado).</p>
            ) : doCelular.length ? (
              doCelular.map((f) => (
                <button key={f.id} type="button" disabled={enviar.isPending} onClick={() => enviar.mutate({ tipo: "celular", id: f.id })} className={item} aria-label="Mandar esta figurinha">
                  <img
                    src={`/api/whatsapp/figurinha/celular/${encodeURIComponent(f.id)}`}
                    alt=""
                    loading="lazy"
                    onError={() => setSemImagem((s) => new Set(s).add(f.id))}
                    className="max-h-full max-w-full object-contain"
                  />
                </button>
              ))
            ) : (
              <p className="col-span-4 p-2 text-sm text-muted">Nenhuma figurinha favorita no celular.</p>
            )}
          </div>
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
      )}
    </div>
  );
}
