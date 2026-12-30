import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FolderOpen, PenLine, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  assinaturasDaPasta,
  lerAssinaturaDaPasta,
  PASTA_DO_OUTLOOK,
  previaLocal,
  type ArquivoDaPasta,
  type AssinaturaLida,
  type AssinaturaNaPasta,
} from "../../lib/assinatura-outlook.ts";
import { importarAssinatura, previaDaAssinatura, removerAssinatura, salvarAssinatura, type ContextoEnvio } from "../../lib/emails-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";

/**
 * Assinatura no escrever do e-mail (0117): a do Outlook (HTML com imagens, importada da pasta
 * Signatures) ou um texto. "Incluir assinatura" vale só para este e-mail.
 */

const kb = (b: number) => `${Math.max(1, Math.round(b / 1024))} KB`;
const erroDe = (e: unknown) => (e instanceof Error && e.message ? e.message : "Não foi possível concluir. Tente de novo.");
const CHAVES = [["emails", "contexto-envio"], ["emails", "assinatura-previa"]] as const;

/** A assinatura como vai no e-mail, num quadro isolado (sem script; só imagens data:). */
export function QuadroDaAssinatura({ html, titulo, semBorda = false }: { html: string; titulo: string; semBorda?: boolean }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(80);
  const medir = () => {
    const doc = quadro.current?.contentDocument;
    if (doc?.documentElement) setAltura(Math.min(Math.max(doc.documentElement.scrollHeight, 40), 600));
  };
  useEffect(() => {
    const imgs = Array.from(quadro.current?.contentDocument?.images ?? []);
    imgs.forEach((i) => i.addEventListener("load", medir));
    return () => imgs.forEach((i) => i.removeEventListener("load", medir));
  });
  const documento = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'"><base target="_blank"><style>html,body{margin:0;background:#fff;color:#000}body{padding:8px 12px;font:11pt/1.35 Aptos,Calibri,Carlito,"Segoe UI",Arial,sans-serif;overflow-wrap:break-word}a{color:#0563c1}</style></head><body>${html}</body></html>`;
  return (
    <iframe
      ref={quadro}
      title={titulo}
      srcDoc={documento}
      // Sem allow-scripts: nada executa. allow-same-origin só para medir a altura.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      onLoad={medir}
      style={{ height: altura }}
      className={`block w-full bg-white ${semBorda ? "" : "rounded-md border border-linha"}`}
    />
  );
}

/** A assinatura no fim da folha da mensagem, como ela vai sair (22/12/2026). Só para ver: quem a junta ao e-mail é o servidor. */
export function AssinaturaNaMensagem({ ctx }: { ctx: ContextoEnvio }) {
  const previa = useQuery({ queryKey: CHAVES[1], queryFn: () => previaDaAssinatura(), enabled: ctx.assinaturaHtml, staleTime: Infinity });
  if (!ctx.assinaturaHtml) return <p title="Sua assinatura" className="whitespace-pre-wrap px-3.5 pb-3 text-[11pt] leading-snug text-black">{`-- \n${ctx.assinatura}`}</p>;
  if (previa.data?.html) return <QuadroDaAssinatura html={previa.data.html} titulo="Sua assinatura" semBorda />;
  return previa.isError ? <p className="px-3.5 pb-3 text-xs text-vermelho">Não foi possível mostrar a assinatura. Ela vai no e-mail mesmo assim.</p> : <Carregando fundoBranco className="pb-3" />;
}

export function AssinaturaDoEmail({ ctx, incluir, onIncluir }: { ctx: ContextoEnvio; incluir: boolean; onIncluir: (incluir: boolean) => void }) {
  const queryClient = useQueryClient();
  const [editando, setEditando] = useState<string | null>(null);
  const [importando, setImportando] = useState(false);
  const atualizar = () => CHAVES.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));
  const salvar = useMutation({
    mutationFn: (texto: string) => salvarAssinatura({ data: { assinatura: texto } }),
    onSuccess: () => {
      setEditando(null);
      atualizar();
    },
  });
  const remover = useMutation({ mutationFn: () => removerAssinatura(), onSuccess: atualizar });
  const tem = ctx.assinaturaHtml || Boolean(ctx.assinatura);
  const botao = "flex shrink-0 items-center gap-1 text-floresta-texto hover:underline";

  return (
    <div className="space-y-1.5 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {tem ? (
          <label className="flex items-center gap-1.5 text-ink">
            <input type="checkbox" checked={incluir} onChange={(e) => onIncluir(e.target.checked)} />
            Incluir assinatura
          </label>
        ) : (
          <span>Sem assinatura.</span>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => setImportando(true)} className={botao}>
          <FolderOpen size={12} aria-hidden /> {ctx.assinaturaHtml ? "Trocar pela do Outlook" : "Importar do Outlook"}
        </button>
        {editando === null && !ctx.assinaturaHtml && (
          <button type="button" onClick={() => setEditando(ctx.assinatura)} className={botao}>
            <PenLine size={12} aria-hidden /> {ctx.assinatura ? "Editar" : "Escrever"} assinatura
          </button>
        )}
        {tem && (
          <button
            type="button"
            disabled={remover.isPending}
            onClick={async () => {
              if (await confirmar("Remover a sua assinatura?", { detalhe: "Ela sai de todos os e-mails que você enviar pelo Omni.", confirmar: "Remover", perigo: true })) remover.mutate();
            }}
            className="flex shrink-0 items-center gap-1 text-muted hover:text-vermelho hover:underline"
          >
            <Trash2 size={12} aria-hidden /> Remover
          </button>
        )}
      </div>
      {editando !== null && (
        <div className="space-y-1">
          <textarea
            value={editando}
            onChange={(e) => setEditando(e.target.value)}
            rows={4}
            maxLength={2000}
            className="w-full rounded-md border border-linha bg-superficie px-2 py-1.5 text-sm text-ink"
            aria-label="Sua assinatura"
          />
          {salvar.isError && <p className="text-vermelho">{erroDe(salvar.error)}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={salvar.isPending} onClick={() => salvar.mutate(editando)} className="rounded-md bg-floresta px-2 py-1 font-medium text-white">
              Salvar assinatura
            </button>
            <button type="button" onClick={() => setEditando(null)} className="rounded-md px-2 py-1 hover:bg-superficie-2">
              Cancelar
            </button>
          </div>
        </div>
      )}
      {remover.isError && <p className="text-vermelho">{erroDe(remover.error)}</p>}
      {importando && (
        <ImportarDoOutlook
          fechar={() => setImportando(false)}
          importada={() => {
            setImportando(false);
            onIncluir(true);
            atualizar();
          }}
        />
      )}
    </div>
  );
}

/** Escolher a pasta Signatures do Outlook, a assinatura e guardar. */
function ImportarDoOutlook({ fechar, importada }: { fechar: () => void; importada: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const seletor = useRef<HTMLInputElement>(null);
  const [arquivos, setArquivos] = useState<ArquivoDaPasta[] | null>(null);
  const [escolhida, setEscolhida] = useState<AssinaturaNaPasta | null>(null);
  const [lida, setLida] = useState<AssinaturaLida | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!dialogo.current?.open) dialogo.current?.showModal();
  }, []);
  const assinaturas = arquivos ? assinaturasDaPasta(arquivos.map((a) => a.caminho)) : [];

  const ler = async (a: AssinaturaNaPasta, lista: ArquivoDaPasta[]) => {
    setEscolhida(a);
    setLida(null);
    setErro(null);
    setLendo(true);
    try {
      setLida(await lerAssinaturaDaPasta(a, lista));
    } catch (e) {
      setErro(erroDe(e));
    } finally {
      setLendo(false);
    }
  };
  const guardar = useMutation({
    mutationFn: (l: AssinaturaLida) => importarAssinatura({ data: { html: l.html, imagens: l.imagens.map(({ cid, base64 }) => ({ cid, base64 })) } }),
    onSuccess: importada,
  });

  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => {
        e.preventDefault();
        fechar();
      }}
      aria-labelledby="importar-assinatura-titulo"
      className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-lg border border-linha bg-superficie p-0 text-sm text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-linha px-5 py-3">
        <h2 id="importar-assinatura-titulo" className="font-semibold">
          Importar a assinatura do Outlook
        </h2>
        <button type="button" onClick={fechar} aria-label="Fechar" className="rounded-md p-1 text-muted hover:bg-superficie-2">
          <X size={18} />
        </button>
      </div>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto px-5 py-4">
        <p className="text-muted">
          O Outlook do computador guarda as assinaturas na pasta abaixo. Escolha essa pasta: o Omni lê só o arquivo da assinatura e as imagens dela, que vão em cada e-mail
          como no Outlook.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded bg-superficie-2 px-2 py-1">{PASTA_DO_OUTLOOK}</code>
          <button
            type="button"
            onClick={() => void navigator.clipboard?.writeText(PASTA_DO_OUTLOOK).then(() => setCopiado(true))}
            className="flex items-center gap-1 text-xs text-floresta-texto hover:underline"
          >
            <Copy size={12} aria-hidden /> {copiado ? "Copiado" : "Copiar"}
          </button>
        </div>
        <p className="text-xs text-muted">Na janela de escolher a pasta, cole o caminho na barra de endereço e tecle Enter. O navegador pergunta se pode enviar os arquivos: o Omni só usa os da assinatura escolhida.</p>
        <input
          ref={seletor}
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: "" }}
          onChange={(e) => {
            const lista = Array.from(e.target.files ?? []).map((arquivo) => ({ caminho: arquivo.webkitRelativePath || arquivo.name, arquivo }));
            e.target.value = "";
            setArquivos(lista);
            setLida(null);
            setEscolhida(null);
            setErro(null);
            const achadas = assinaturasDaPasta(lista.map((a) => a.caminho));
            if (achadas.length === 1) void ler(achadas[0]!, lista);
          }}
        />
        <button type="button" onClick={() => seletor.current?.click()} className="flex items-center gap-1.5 rounded-md border border-linha px-3 py-1.5 font-medium hover:bg-superficie-2">
          <FolderOpen size={16} aria-hidden /> {arquivos ? "Escolher outra pasta" : "Escolher a pasta"}
        </button>

        {arquivos && assinaturas.length === 0 && <p className="text-vermelho">Nenhuma assinatura nesta pasta. Escolha a pasta Signatures do Outlook.</p>}
        {assinaturas.length > 1 && (
          <fieldset className="space-y-1">
            <legend className="mb-1 text-muted">Qual assinatura?</legend>
            {assinaturas.map((a) => (
              <label key={a.caminho} className="flex items-center gap-2">
                <input type="radio" name="assinatura" checked={escolhida?.caminho === a.caminho} onChange={() => void ler(a, arquivos!)} />
                <span className="truncate">{a.nome}</span>
              </label>
            ))}
          </fieldset>
        )}
        {lendo && <Carregando />}
        {erro && <p className="text-vermelho">{erro}</p>}
        {lida && escolhida && (
          <div className="space-y-1.5">
            <QuadroDaAssinatura html={previaLocal(lida)} titulo={`Assinatura ${escolhida.nome}`} />
            <p className="text-xs text-muted">
              {lida.imagens.length
                ? `${lida.imagens.length} ${lida.imagens.length === 1 ? "imagem" : "imagens"} (${kb(lida.imagens.reduce((t, i) => t + i.bytes, 0))}), que contam no limite de 25 MB dos anexos.`
                : "Sem imagens."}
            </p>
            {lida.faltando > 0 && (
              <p className="text-xs text-vermelho">
                {lida.faltando === 1 ? "1 imagem não foi encontrada" : `${lida.faltando} imagens não foram encontradas`} na pasta: escolha a pasta Signatures inteira, não só o arquivo.
              </p>
            )}
          </div>
        )}
        {guardar.isError && <p className="text-vermelho">{erroDe(guardar.error)}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-linha bg-superficie-2 px-5 py-3">
        <button type="button" onClick={fechar} className="rounded-md px-3 py-1.5 font-medium hover:bg-superficie">
          Cancelar
        </button>
        <button
          type="button"
          disabled={!lida || guardar.isPending}
          onClick={() => lida && guardar.mutate(lida)}
          className="flex items-center gap-1.5 rounded-md bg-floresta px-3 py-1.5 font-medium text-white hover:bg-floresta-escura disabled:opacity-50"
        >
          <Upload size={14} aria-hidden /> Usar esta assinatura
        </button>
      </div>
    </dialog>
  );
}
