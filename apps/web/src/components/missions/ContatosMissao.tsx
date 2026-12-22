import { ehCelular, formatarTelefone, MAX_ARQUIVOS_EM_LOTE, MAX_CONTATOS_EM_LOTE, type OrigemContatoCliente } from "@omni/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, CircleAlert, Info, Loader2, Mail, MessageCircle, Paperclip, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { enviarMensagemWhatsApp, modoEnvioWhatsApp } from "../../lib/conversas-fns.ts";
import { contatosDoCliente, type ContatoNaMissao } from "../../lib/contatos-cliente-fns.ts";
import { enviarArquivo } from "../../lib/enviar-arquivo-whatsapp.ts";
import { enviarEmLote, problemaDoLote, type EstadoDoEnvio } from "../../lib/envio-em-lote.ts";
import { abrirConversaNova } from "../../lib/whatsapp-aparelho-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { avisar } from "../comum/Confirmacao.tsx";
import { Avatar } from "../conversas/Avatar.tsx";
import type { Rascunho } from "../../lib/rascunhos-email.ts";
import { Escrever } from "../emails/Escrever.tsx";
import { RascunhosDeEmail } from "../emails/RascunhosDeEmail.tsx";

/**
 * Aba Contatos da missão (11/12/2026): cada contato do cliente — as pessoas que o Prisma liga à
 * missão e os participantes do cliente achados nos e-mails e nos grupos —, com Conversar (abre ou
 * começa a conversa no meu WhatsApp) e E-mail. Marcando vários: um e-mail para todos, ou a mesma
 * mensagem e arquivos no WhatsApp para até 5 que já conversam comigo (sem disparo em massa, ADR 0004).
 */

const ORIGEM: Record<OrigemContatoCliente, string> = {
  oportunidade: "contato da oportunidade",
  pessoa: "pessoa da oportunidade",
  participante: "participante no Prisma",
  emails: "e-mails da missão",
  whatsapp: "grupo do WhatsApp",
};

const nomeDe = (c: ContatoNaMissao) => c.nome ?? c.emails[0] ?? (c.telefones[0] ? (formatarTelefone(c.telefones[0]) ?? c.telefones[0]) : "Contato");
/** O telefone para conversar: o da conversa que já existe, senão o celular. */
const telefoneDe = (c: ContatoNaMissao) => c.conversa?.telefone ?? c.telefones.find(ehCelular) ?? c.telefones[0] ?? null;
/** Pode entrar no envio para vários pelo WhatsApp: conversa em andamento (o contato já escreveu) e sem bloqueio. */
const vaiNoLote = (c: ContatoNaMissao) => Boolean(c.conversa?.emAndamento && !c.conversa.bloqueada);
const mensagemDe = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível agora. Tente de novo.");

export function ContatosDaMissao({ missionId, missionCode }: { missionId: string; missionCode: string }) {
  // Sob a chave dos participantes: completar um participante atualiza esta lista também.
  const q = useQuery({ queryKey: ["participantes", missionId, "contatos"], queryFn: () => contatosDoCliente({ data: { missionId } }), staleTime: 60_000 });
  const [marcados, setMarcados] = useState<string[]>([]);
  const [email, setEmailEscolhido] = useState<string[] | null>(null);
  /** Rascunho desta missão que a pessoa voltou a escrever. */
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const setEmail = (e: string[] | null) => {
    setRascunho(null);
    setEmailEscolhido(e);
  };
  const [lote, setLote] = useState<ContatoNaMissao[] | null>(null);
  if (q.isPending) return <Carregando className="p-5" />;
  if (q.isError) return <p className="p-5 text-sm text-vermelho">Não foi possível carregar os contatos.</p>;
  const d = q.data;
  if (!d.podeVer) return <p className="p-5 text-sm text-muted">Os contatos do cliente ficam para quem acompanha o Interno da missão.</p>;
  const contatos = d.contatos;
  const escolhidos = contatos.filter((c) => marcados.includes(c.chave));
  const noLote = escolhidos.filter(vaiNoLote);
  const comEmail = escolhidos.filter((c) => c.emails.length);
  const todos = contatos.length > 0 && escolhidos.length === contatos.length;
  const whatsappPronto = Boolean(d.whatsapp?.conectado);
  const motivoSemLote = !d.whatsapp
    ? "Conecte o seu WhatsApp ao Omni para enviar."
    : !whatsappPronto
      ? "O seu WhatsApp está desconectado."
      : !noLote.length
        ? "Nenhum dos marcados conversa com você no WhatsApp ainda: use Conversar com cada um."
        : noLote.length > MAX_CONTATOS_EM_LOTE
          ? `Até ${MAX_CONTATOS_EM_LOTE} contatos por vez no WhatsApp.`
          : null;
  const marcar = (chave: string) => setMarcados((m) => (m.includes(chave) ? m.filter((x) => x !== chave) : [...m, chave]));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {d.noPrisma
              ? "Do Prisma (o contato e as pessoas das oportunidades desta missão e os participantes) e quem é do cliente nos e-mails e nos grupos do WhatsApp."
              : "Esta missão ainda não está ligada a uma missão do Prisma: aparecem só os contatos do cliente achados nos e-mails e nos grupos do WhatsApp."}{" "}
            Faltou alguém? Marque como cliente em Resumo › Participantes.
          </span>
        </p>

        {d.email && (
          <div className="overflow-hidden rounded-lg border border-linha empty:hidden">
            <RascunhosDeEmail
              missionId={missionId}
              aberto={rascunho?.id ?? null}
              onAbrir={(r) => {
                setEmail(null);
                setRascunho(r);
              }}
            />
          </div>
        )}
        {rascunho && (
          <Escrever key={rascunho.id} missionId={missionId} inicial={rascunho} sugestoes={[...new Set(contatos.flatMap((c) => c.emails))]} onFechar={() => setRascunho(null)} />
        )}
        {email && !rascunho && (
          <Escrever
            key={email.join(",")}
            missionId={missionId}
            inicial={{ para: email.join(", "), cc: "", cco: "", assunto: `${missionCode} - `, texto: "" }}
            sugestoes={[...new Set(contatos.flatMap((c) => c.emails))]}
            onFechar={() => setEmail(null)}
          />
        )}

        {!contatos.length ? (
          <div className="rounded-lg border border-linha bg-superficie p-6 text-center text-sm text-muted">Nenhum contato do cliente ainda.</div>
        ) : (
          <section className="rounded-lg border border-linha bg-superficie" aria-label="Contatos do cliente">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-linha px-4 py-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={todos} onChange={() => setMarcados(todos ? [] : contatos.map((c) => c.chave))} className="size-4 accent-floresta" />
                {escolhidos.length ? `${escolhidos.length} marcado${escolhidos.length > 1 ? "s" : ""}` : `${contatos.length} contato${contatos.length > 1 ? "s" : ""}`}
              </label>
              {escolhidos.length > 0 && (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {d.email && (
                    <button
                      type="button"
                      disabled={!comEmail.length}
                      title={comEmail.length ? undefined : "Nenhum dos marcados tem e-mail."}
                      onClick={() => setEmail([...new Set(comEmail.map((c) => c.emails[0]!))].slice(0, 50))}
                      className="flex items-center gap-1.5 rounded-md border border-linha px-2.5 py-1 text-sm font-medium hover:bg-superficie-2 disabled:opacity-50"
                    >
                      <Mail size={14} aria-hidden /> E-mail para {comEmail.length}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(motivoSemLote)}
                    title={motivoSemLote ?? "A mesma mensagem, uma conversa de cada vez, pelo seu número."}
                    onClick={() => setLote(noLote)}
                    className="flex items-center gap-1.5 rounded-md bg-floresta px-2.5 py-1 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-50"
                  >
                    <MessageCircle size={14} aria-hidden /> WhatsApp para {noLote.length}
                  </button>
                  <button type="button" onClick={() => setMarcados([])} className="text-sm text-muted underline">
                    Desmarcar
                  </button>
                </span>
              )}
            </div>
            {escolhidos.length > 0 && noLote.length < escolhidos.length && d.whatsapp && (
              <p className="border-b border-linha px-4 py-1.5 text-xs text-muted">
                No WhatsApp, o envio para vários vai só a quem já conversa com você ({noLote.length} de {escolhidos.length}); os outros, por Conversar.
              </p>
            )}
            <ul className="divide-y divide-linha">
              {contatos.map((c) => (
                <LinhaDoContato key={c.chave} c={c} marcado={marcados.includes(c.chave)} marcar={() => marcar(c.chave)} whatsapp={d.whatsapp} podeEmail={d.email} escreverEmail={() => setEmail([c.emails[0]!])} />
              ))}
            </ul>
          </section>
        )}
      </div>
      {lote && (
        <EnviarParaVarios
          contatos={lote}
          fechar={(enviou) => {
            setLote(null);
            if (enviou) setMarcados([]);
          }}
        />
      )}
    </div>
  );
}

function LinhaDoContato({
  c,
  marcado,
  marcar,
  whatsapp,
  podeEmail,
  escreverEmail,
}: {
  c: ContatoNaMissao;
  marcado: boolean;
  marcar: () => void;
  whatsapp: { numeroId: string; conectado: boolean } | null;
  podeEmail: boolean;
  escreverEmail: () => void;
}) {
  const telefone = telefoneDe(c);
  const conversar = useMutation({
    mutationFn: async () => {
      const chatId = c.conversa?.chatId ?? (await abrirConversaNova({ data: { numberId: whatsapp!.numeroId, telefone: telefone!, nome: c.nome } })).chatId;
      window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: chatId }));
    },
    onError: (e) => void avisar(mensagemDe(e)),
  });
  const podeConversar = Boolean(telefone && whatsapp && (c.conversa || whatsapp.conectado) && !c.conversa?.bloqueada);
  const porQueNao = !telefone
    ? null
    : !whatsapp
      ? "Conecte o seu WhatsApp ao Omni para conversar."
      : c.conversa?.bloqueada
        ? "Você bloqueou este contato no WhatsApp."
        : !c.conversa && !whatsapp.conectado
          ? "O seu WhatsApp está desconectado."
          : null;
  const nome = nomeDe(c);
  const detalhe = [c.cargo, c.empresa].filter(Boolean).join(" · ");
  const botao = "flex items-center gap-1.5 rounded-md border border-linha px-2.5 py-1 text-sm font-medium hover:bg-superficie-2 disabled:opacity-50";
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <input type="checkbox" checked={marcado} onChange={marcar} aria-label={`Marcar ${nome}`} className="mt-3 size-4 shrink-0 accent-floresta" />
      <Avatar src={c.conversa ? `/api/whatsapp/foto/${c.conversa.chatId}` : null} nome={nome} tamanho="size-10" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate font-medium">{nome}</span>
          {c.setor && <span className="rounded bg-superficie-2 px-1.5 text-xs text-muted">e-mail de setor</span>}
          {c.papeis.map((p) => (
            <span key={p} className="rounded bg-floresta-clara px-1.5 text-xs font-medium text-floresta-texto">
              {p}
            </span>
          ))}
        </p>
        {detalhe && <p className="truncate text-sm text-muted">{detalhe}</p>}
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm">
          {c.telefones.map((t) => (
            <span key={t}>{formatarTelefone(t) ?? t}</span>
          ))}
          {c.emails.map((e) => (
            <span key={e} className="break-all text-muted">
              {e}
            </span>
          ))}
        </p>
        <p className="mt-0.5 text-xs text-muted">{c.origens.map((o) => ORIGEM[o]).join(" · ")}</p>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
        {telefone && (
          <button type="button" disabled={!podeConversar || conversar.isPending} title={porQueNao ?? (c.conversa ? "Abrir a conversa" : "Começar a conversa pelo seu WhatsApp")} onClick={() => conversar.mutate()} className={botao}>
            {conversar.isPending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <MessageCircle size={14} aria-hidden />} Conversar
          </button>
        )}
        {podeEmail && c.emails.length > 0 && (
          <button type="button" onClick={escreverEmail} className={botao}>
            <Mail size={14} aria-hidden /> E-mail
          </button>
        )}
      </div>
    </li>
  );
}

/** A mesma mensagem (e arquivos) para até 5 conversas em andamento, uma de cada vez. */
function EnviarParaVarios({ contatos, fechar }: { contatos: ContatoNaMissao[]; fechar: (enviou: boolean) => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const seletor = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [estados, setEstados] = useState<Array<{ estado: EstadoDoEnvio; erro?: string }>>(() => contatos.map(() => ({ estado: "esperando" })));
  const modo = useQuery({ queryKey: ["whatsapp", "modo"], queryFn: () => modoEnvioWhatsApp(), staleTime: Infinity });
  useEffect(() => dialogo.current?.showModal(), []);
  const chatIds = contatos.map((c) => c.conversa!.chatId);
  const enviar = useMutation({
    mutationFn: () =>
      enviarEmLote({
        chatIds,
        texto,
        arquivos,
        enviarTexto: (chatId, t) => enviarMensagemWhatsApp({ data: { chatId, texto: t } }),
        enviarArquivo: (chatId, arquivo, legenda) => enviarArquivo(chatId, arquivo, legenda),
        aoMudar: (i, estado, erro) => setEstados((atual) => atual.map((x, j) => (j === i ? { estado, erro } : x))),
      }),
  });
  const problema = problemaDoLote({ chatIds, texto, arquivos });
  const terminou = enviar.isSuccess;
  const ocupado = enviar.isPending;
  const juntar = (lista: FileList | null) => {
    const novos = [...(lista ?? [])].filter((f) => f.size > 0);
    setArquivos((a) => [...a, ...novos].slice(0, MAX_ARQUIVOS_EM_LOTE));
  };
  return (
    <dialog
      ref={dialogo}
      onCancel={(e) => {
        e.preventDefault();
        if (!ocupado) fechar(terminou);
      }}
      aria-label="Enviar no WhatsApp para vários"
      className="m-auto max-h-[85dvh] w-[min(30rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-linha bg-superficie p-0 text-ink backdrop:bg-black/50"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center gap-2 border-b border-linha px-4 py-3">
          <h2 className="flex-1 font-semibold">Enviar no WhatsApp</h2>
          <button type="button" disabled={ocupado} onClick={() => fechar(terminou)} aria-label="Fechar" className="rounded p-1 hover:bg-superficie-2 disabled:opacity-50">
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-xs text-muted">Sai pelo seu número, uma conversa de cada vez, para quem já conversa com você (até {MAX_CONTATOS_EM_LOTE}).</p>
          {modo.data?.modo === "ensaio" && <p className="rounded-md bg-superficie-2 px-3 py-2 text-xs">Ensaio: neste ambiente o Omni registra o envio, mas nada sai pelo WhatsApp.</p>}
          {modo.data?.modo === "desligado" && <p className="rounded-md bg-superficie-2 px-3 py-2 text-xs text-vermelho">O envio pelo WhatsApp está desligado neste ambiente.</p>}
          <ul className="space-y-1">
            {contatos.map((c, i) => {
              const e = estados[i]!;
              return (
                <li key={c.chave} className="flex items-center gap-2 text-sm">
                  <Avatar src={`/api/whatsapp/foto/${c.conversa!.chatId}`} nome={nomeDe(c)} tamanho="size-7" />
                  <span className="min-w-0 flex-1 truncate">{nomeDe(c)}</span>
                  {e.estado === "enviando" && <Loader2 size={15} className="animate-spin text-muted" aria-label="Enviando" />}
                  {e.estado === "enviado" && <Check size={15} className="text-floresta-texto" aria-label="Enviado" />}
                  {e.estado === "falhou" && (
                    <span className="flex items-center gap-1 text-xs text-vermelho" title={e.erro}>
                      <CircleAlert size={14} aria-hidden /> {e.erro ?? "Não saiu"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            disabled={ocupado || terminou}
            rows={4}
            maxLength={4096}
            placeholder={arquivos.length ? "Legenda (vai com o primeiro arquivo)" : "Mensagem"}
            aria-label="Mensagem"
            className="w-full rounded-md border border-linha bg-superficie-2 px-3 py-2 text-sm"
          />
          {arquivos.length > 0 && (
            <ul className="space-y-1">
              {arquivos.map((a, i) => (
                <li key={`${a.name}-${i}`} className="flex items-center gap-2 text-sm">
                  <Paperclip size={14} className="shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  {!ocupado && !terminou && (
                    <button type="button" onClick={() => setArquivos(arquivos.filter((_, j) => j !== i))} aria-label={`Tirar ${a.name}`} className="rounded p-0.5 hover:bg-superficie-2">
                      <X size={14} aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <input ref={seletor} type="file" multiple hidden onChange={(e) => (juntar(e.target.files), (e.target.value = ""))} />
        </div>
        {enviar.isError && (
          <p role="alert" className="px-4 text-sm text-vermelho">
            {mensagemDe(enviar.error)}
          </p>
        )}
        <footer className="flex items-center justify-between gap-2 border-t border-linha px-4 py-3">
          {terminou ? (
            <span className="text-sm">
              {enviar.data.enviados} de {contatos.length} enviada{enviar.data.enviados === 1 ? "" : "s"}.
            </span>
          ) : (
            <button
              type="button"
              disabled={ocupado || arquivos.length >= MAX_ARQUIVOS_EM_LOTE}
              onClick={() => seletor.current?.click()}
              className="flex items-center gap-1.5 text-sm text-floresta-texto hover:underline disabled:opacity-50"
            >
              <Paperclip size={15} aria-hidden /> Anexar ({arquivos.length}/{MAX_ARQUIVOS_EM_LOTE})
            </button>
          )}
          {terminou ? (
            <button type="button" onClick={() => fechar(true)} className="rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura">
              Fechar
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(problema) || ocupado || modo.data?.modo === "desligado"}
              title={problema ?? undefined}
              onClick={() => enviar.mutate()}
              className="flex items-center gap-1.5 rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-60"
            >
              <Send size={15} aria-hidden /> {ocupado ? "Enviando…" : `Enviar para ${contatos.length}`}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
