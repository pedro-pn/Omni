import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, List, Loader2, Phone, Reply, Smartphone, X } from "lucide-react";
import { useEffect, useState, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";

import { modoEnvioWhatsApp, type MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { responderOpcaoDeEmpresa } from "../../lib/whatsapp-acoes-fns.ts";
import { useAcoes } from "./AcoesDaMensagem.tsx";

/**
 * Mensagem de empresa com botões ou lista (robô de atendimento; 14/12/2026), como no WhatsApp: os
 * botões embaixo do balão, separados por linhas, e a lista num diálogo com as opções. Tocar numa
 * opção de resposta manda ao robô a resposta do WhatsApp (o id que ele espera), citando a mensagem —
 * escrever o texto da opção não vale, o robô não entende. Link abre em outra aba, ligar abre o
 * telefone, copiar copia o código; formulário, pagamento e afins só no celular.
 */

type Empresa = NonNullable<NonNullable<MensagemWhatsApp["detalhe"]>["empresa"]>;
type Opcao = { botao: number } | { secao: number; linha: number };
const erroDe = (e: unknown) => (e instanceof Error && e.message ? e.message : "Não foi possível agora.");
const UUID = /^[0-9a-f-]{36}$/i;

/** Título e rodapé ficam com o texto, no balão; aqui, o que vem depois da hora: os botões e a lista. */
export function OpcoesDeEmpresa({ m, e }: { m: MensagemWhatsApp; e: Empresa }) {
  const a = useAcoes();
  const qc = useQueryClient();
  const modo = useQuery({ queryKey: ["whatsapp", "modo"], queryFn: () => modoEnvioWhatsApp(), staleTime: Infinity });
  const [listaAberta, setListaAberta] = useState(false);
  const [tocada, setTocada] = useState<string | null>(null);
  // Responde quem responde pelo número, na mensagem guardada no Omni (não a do histórico do aparelho).
  const podeResponder = Boolean(!m.deMim && UUID.test(m.id) && a?.conversa.podeResponder && modo.data && modo.data.modo !== "desligado");
  const responder = useMutation({
    mutationFn: (opcao: Opcao) => responderOpcaoDeEmpresa({ data: { chatId: a!.conversa.id, mensagemId: m.id, opcao } }),
    onSuccess: (r) => {
      setListaAberta(false);
      if (r.modo === "ensaio") a?.aviso("Ensaio: a resposta foi registrada no Omni, não saiu.");
    },
    onError: (err) => a?.aviso(erroDe(err)),
    onSettled: () => {
      setTocada(null);
      void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", a?.conversa.id] });
    },
  });
  const tocar = (chave: string, opcao: Opcao) => {
    if (responder.isPending) return;
    setTocada(chave);
    responder.mutate(opcao);
  };
  const cor = m.deMim && !m.ensaio ? "text-white" : "text-floresta-texto";
  const linha = `flex w-full items-center justify-center gap-1.5 border-t border-current/15 px-3 py-2 text-center text-sm font-medium last:rounded-b-lg ${cor}`;
  const ativo = "hover:bg-black/5 dark:hover:bg-white/5";
  const semResposta = m.deMim ? "Mensagem enviada por você." : "Responda pelo celular.";
  return (
    // Selecionando mensagens, o toque seleciona (não responde nem abre).
    <div className={`-mx-3 -mb-2 mt-1.5 ${a?.selecionadas ? "pointer-events-none" : ""}`}>
      {(e.botoes ?? []).map((b, i) => {
        const chave = `b${i}`;
        const icone =
          b.acao === "responder" ? (tocada === chave ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Reply size={15} aria-hidden />) : b.acao === "link" ? <ExternalLink size={15} aria-hidden /> : b.acao === "ligar" ? <Phone size={15} aria-hidden /> : b.acao === "copiar" ? <Copy size={15} aria-hidden /> : <Smartphone size={15} aria-hidden />;
        if (b.acao === "link" && b.valor && /^https?:\/\//i.test(b.valor)) {
          return (
            <a key={chave} href={b.valor} target="_blank" rel="noopener noreferrer" className={`${linha} ${ativo}`} title={b.valor}>
              {icone} {b.texto}
            </a>
          );
        }
        if (b.acao === "ligar" && b.valor) {
          return (
            <a key={chave} href={`tel:${b.valor.replace(/[^\d+]/g, "")}`} className={`${linha} ${ativo}`} title={b.valor}>
              {icone} {b.texto}
            </a>
          );
        }
        const funciona = b.acao === "copiar" ? Boolean(b.valor) : b.acao === "responder" && podeResponder;
        const motivo = b.acao === "responder" ? semResposta : "Esta opção abre só no celular.";
        return (
          <button
            key={chave}
            type="button"
            disabled={!funciona || responder.isPending}
            title={funciona ? undefined : motivo}
            onClick={() => {
              if (b.acao === "copiar" && b.valor) {
                void navigator.clipboard.writeText(b.valor).then(
                  () => a?.aviso("Código copiado."),
                  () => a?.aviso("Não foi possível copiar."),
                );
              } else if (b.acao === "responder") tocar(chave, { botao: i });
            }}
            className={`${linha} ${funciona ? ativo : "cursor-not-allowed opacity-60"}`}
          >
            {icone} {b.texto}
          </button>
        );
      })}
      {e.lista && (
        <button type="button" onClick={() => setListaAberta(true)} className={`${linha} ${ativo}`} aria-haspopup="dialog">
          <List size={15} aria-hidden /> {e.lista.botao}
        </button>
      )}
      {listaAberta && e.lista && (
        <DialogoDaLista
          lista={e.lista}
          podeResponder={podeResponder}
          semResposta={semResposta}
          enviando={responder.isPending}
          enviar={(secao, linha) => tocar(`l${secao}-${linha}`, { secao, linha })}
          fechar={() => setListaAberta(false)}
        />
      )}
    </div>
  );
}

/** Título e rodapé da mensagem de empresa, em volta do texto (como no WhatsApp). */
export function TituloDeEmpresa({ e }: { e: Empresa }) {
  return e.titulo ? <p className="mb-0.5 font-semibold break-words">{e.titulo}</p> : null;
}
export function RodapeDeEmpresa({ e, deMim }: { e: Empresa; deMim: boolean }) {
  return e.rodape ? <p className={`mt-1 text-xs break-words ${deMim ? "text-white/75" : "text-muted"}`}>{e.rodape}</p> : null;
}

/**
 * A lista, como no WhatsApp: as seções com as opções (título e descrição), escolher uma e Enviar.
 * Fora do balão (portal), sem deixar o clique, o botão direito e as teclas chegarem à mensagem.
 */
function DialogoDaLista({
  lista,
  podeResponder,
  semResposta,
  enviando,
  enviar,
  fechar,
}: {
  lista: NonNullable<Empresa["lista"]>;
  podeResponder: boolean;
  semResposta: string;
  enviando: boolean;
  enviar: (secao: number, linha: number) => void;
  fechar: () => void;
}) {
  const [escolhida, setEscolhida] = useState<[number, number] | null>(null);
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => ev.key === "Escape" && (ev.stopPropagation(), fechar());
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [fechar]);
  const parar = (ev: SyntheticEvent) => ev.stopPropagation();
  let n = 0;
  const conteudo: ReactNode = lista.secoes.map((s, si) => (
    <fieldset key={si} className="mb-3 last:mb-0">
      {s.titulo && <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-floresta-texto">{s.titulo}</legend>}
      <ul className="divide-y divide-linha">
        {s.linhas.map((l, li) => {
          const id = `opcao-lista-${(n += 1)}`;
          const marcada = escolhida?.[0] === si && escolhida[1] === li;
          return (
            <li key={li}>
              <label htmlFor={id} className={`flex items-start gap-3 py-2.5 ${podeResponder ? "cursor-pointer" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm break-words">{l.texto}</span>
                  {l.descricao && <span className="block text-xs break-words text-muted">{l.descricao}</span>}
                </span>
                {podeResponder && (
                  <input id={id} type="radio" name="opcao-da-lista" checked={marcada} onChange={() => setEscolhida([si, li])} className="mt-1 size-4 shrink-0 accent-floresta" />
                )}
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  ));
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(ev) => (ev.stopPropagation(), fechar())}
      onContextMenu={parar}
      onMouseDown={parar}
      onAuxClick={parar}
      onKeyDown={parar}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-lista-empresa" onClick={parar} className="flex max-h-[85dvh] w-full max-w-sm flex-col rounded-lg bg-superficie shadow-xl">
        <div className="flex items-center gap-2 border-b border-linha px-5 py-3">
          <h2 id="titulo-lista-empresa" className="flex-1 truncate text-base font-semibold">
            {lista.botao}
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">{conteudo}</div>
        <div className="flex items-center justify-end gap-2 border-t border-linha px-5 py-3">
          {podeResponder ? (
            <button
              type="button"
              disabled={!escolhida || enviando}
              onClick={() => escolhida && enviar(escolhida[0], escolhida[1])}
              className="inline-flex items-center gap-1.5 rounded-md bg-floresta px-4 py-2 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-50"
            >
              {enviando && <Loader2 size={15} className="animate-spin" aria-hidden />} Enviar
            </button>
          ) : (
            <p className="text-sm text-muted">{semResposta}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
