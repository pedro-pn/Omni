import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Mic, Pencil, Send, Timer, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent, type FormEvent, type MutableRefObject } from "react";

import { enviarMensagemWhatsApp, modoEnvioWhatsApp, type ConversaResumo, type MensagemWhatsApp } from "../../lib/conversas-fns.ts";
import { consultaDeMencao, filtrarParaMarcar, inserirMencao, textoParaEnviar, TODOS, type MencaoEscrita, type ParaMarcar } from "../../lib/mencoes-escrever.ts";
import { guardarRascunho, lerRascunho } from "../../lib/rascunhos.ts";
import { dadosDaConversa } from "../../lib/whatsapp-grupos-fns.ts";
import { RespondendoA } from "./AcoesDaMensagem.tsx";
import { BotaoEmojis } from "./Emojis.tsx";
import { BotaoFigurinhas } from "./Figurinhas.tsx";
import { MAX_SEGUNDOS_VOZ, relogio, useGravador } from "./gravador.ts";
import { useSinalizarEscrita } from "./Presenca.tsx";
import { NOME_TEMPORARIAS } from "./ControleDaConversa.tsx";
import { MenuDeAnexar } from "./EnviarEspecial.tsx";
import { useContaComercial } from "./Comercial.tsx";
import { consultaDeResposta, filtrarRespostas, inserirResposta, type RespostaRapida } from "../../lib/comercial.ts";
import { fotoEmPe } from "../../lib/foto-em-pe.ts";
import { MAX_ARQUIVO_DIRETO, MAX_ARQUIVO_WHATSAPP, porcentagem, vaiEmPartes } from "../../lib/arquivo-grande.ts";
import { EVENTO_EDITAR_IMAGEM, IMAGEM_EDITAVEL, type PedidoDeEdicao } from "../../lib/editar-imagem.ts";
import { avisar } from "../comum/Confirmacao.tsx";

// O editor de imagem só carrega quando alguém abre (é grande).
const EditorDeImagem = lazy(() => import("./EditorDeImagem.tsx").then((m) => ({ default: m.EditorDeImagem })));

/**
 * A caixa de escrever da conversa, como no WhatsApp Web (30/11/2026): rascunho por conversa,
 * "digitando" para quem está do outro lado, "@" para marcar alguém no grupo, vários arquivos de uma
 * vez (clipe, colar ou arrastar para a conversa; a legenda vai com o primeiro), emojis, figurinhas e
 * mensagem de voz.
 */

export const MAX_ARQUIVOS = 10;
const MAX_BYTES = MAX_ARQUIVO_DIRETO;
const TIPOS = "image/jpeg,image/png,image/webp,video/mp4,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.csv,.txt";

/** Para a conversa entregar à caixa os arquivos soltos nela (arrastar e soltar). */
export type AnexarNaCaixa = MutableRefObject<((arquivos: File[]) => void) | null>;

type Envio = { texto: string; arquivos: File[]; citada?: MensagemWhatsApp | null; mencoes: MencaoEscrita[] };
type FalhaDoEnvio = Error & { restantes?: File[]; primeiroFalhou?: boolean };

function tipoDoArquivo(f: File): MensagemWhatsApp["tipo"] {
  // Acima de 16 MB sai como documento (arquivo-grande.ts).
  if (vaiEmPartes(f.size)) return "documento";
  if (f.type.startsWith("image/")) return "imagem";
  if (f.type.startsWith("video/")) return "video";
  if (f.type.startsWith("audio/")) return "audio";
  return "documento";
}

async function enviarArquivo(chatId: string, original: File, legenda: string, aoProgredir?: (pct: number) => void) {
  // Acima de 16 MB: em partes, como documento (que guarda o EXIF; não precisa girar a foto).
  if (vaiEmPartes(original.size)) return enviarEmPartes(chatId, original, legenda, aoProgredir);
  // Foto do celular com a marca de giro no EXIF: vai já em pé (a Evolution apaga o EXIF).
  const arquivo = await fotoEmPe(original);
  if (arquivo.size > MAX_BYTES) return enviarEmPartes(chatId, arquivo, legenda, aoProgredir);
  const form = new FormData();
  form.set("chatId", chatId);
  form.set("legenda", legenda);
  form.set("arquivo", arquivo);
  const r = await fetch("/api/whatsapp/arquivo", { method: "POST", body: form });
  const corpo = (await r.json().catch(() => ({}))) as { erro?: string };
  if (!r.ok) throw new Error(corpo.erro ?? `Não foi possível enviar ${arquivo.name}.`);
}

type RespostaDoEnvio = { erro?: string; id?: string; parte?: number; recebidos?: number };
const lerResposta = (r: Response) => r.json().catch(() => ({})) as Promise<RespostaDoEnvio>;

/**
 * Arquivo acima de 16 MB, até 500 MB (02/12/2026): sobe em partes de 8 MB, em ordem; se uma parte
 * falha, o servidor diz de onde continuar e ela vai de novo (até 3 vezes seguidas). Com tudo lá, o
 * servidor manda como documento. Desistiu ou deu erro: o que subiu é apagado.
 */
async function enviarEmPartes(chatId: string, arquivo: File, legenda: string, aoProgredir?: (pct: number) => void) {
  if (arquivo.size > MAX_ARQUIVO_WHATSAPP) throw new Error(`${arquivo.name}: grande demais (até 500 MB).`);
  const inicio = await fetch("/api/whatsapp/arquivo-grande", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, nome: arquivo.name, mimetype: arquivo.type, tamanho: arquivo.size, legenda }),
  });
  const comeco = await lerResposta(inicio);
  if (!inicio.ok || !comeco.id || !comeco.parte) throw new Error(comeco.erro ?? `Não foi possível enviar ${arquivo.name}.`);
  const endereco = `/api/whatsapp/arquivo-grande/${comeco.id}`;
  try {
    let feito = 0;
    let falhas = 0;
    aoProgredir?.(0);
    while (feito < arquivo.size) {
      const r = await fetch(`${endereco}?inicio=${feito}`, { method: "PUT", body: arquivo.slice(feito, Math.min(arquivo.size, feito + comeco.parte)) }).catch(() => null);
      const c = r ? await lerResposta(r) : {};
      if (r?.ok && typeof c.recebidos === "number") {
        feito = c.recebidos;
        falhas = 0;
        aoProgredir?.(porcentagem(feito, arquivo.size));
        continue;
      }
      // Rede que caiu ou parte que não chegou inteira: continua de onde o servidor parou.
      const daPraContinuar = !r || ((r.status === 400 || r.status === 409) && typeof c.recebidos === "number");
      if (!daPraContinuar || ++falhas > 3) throw new Error(c.erro ?? `${arquivo.name} não subiu inteiro. Tente de novo.`);
      if (typeof c.recebidos === "number") feito = c.recebidos;
      await new Promise((ok) => setTimeout(ok, 1000 * falhas));
    }
    const fim = await fetch(endereco, { method: "POST" });
    const c = await lerResposta(fim);
    if (!fim.ok) throw new Error(c.erro ?? `Não foi possível enviar ${arquivo.name}.`);
  } catch (error) {
    void fetch(endereco, { method: "DELETE" }).catch(() => {});
    throw error;
  }
}

function Miniatura({ arquivo, tirar, editar }: { arquivo: File; tirar: () => void; editar?: () => void }) {
  // O endereço da imagem nasce e morre no mesmo efeito (no modo estrito o efeito roda duas vezes).
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo.type.startsWith("image/")) return;
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  return (
    <li className="group relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-linha bg-superficie-2" title={arquivo.name}>
      {url && editar ? (
        <button type="button" onClick={editar} aria-label={`Editar ${arquivo.name}`} title="Editar" className="size-full">
          <img src={url} alt={arquivo.name} className="size-full object-cover" />
          <span className="absolute bottom-0.5 left-0.5 rounded-full bg-superficie p-0.5 text-ink shadow" aria-hidden>
            <Pencil size={12} />
          </span>
        </button>
      ) : url ? (
        <img src={url} alt={arquivo.name} className="size-full object-cover" />
      ) : (
        <span className="flex flex-col items-center gap-0.5 px-1 text-center text-[10px] leading-tight text-muted">
          <FileText size={18} aria-hidden />
          <span className="line-clamp-2 break-all">{arquivo.name}</span>
        </span>
      )}
      <button type="button" onClick={tirar} aria-label={`Tirar ${arquivo.name}`} className="absolute right-0.5 top-0.5 rounded-full bg-superficie p-0.5 shadow">
        <X size={12} />
      </button>
    </li>
  );
}

export function CaixaDeEscrever({
  conversa,
  respondendo = null,
  onResposta,
  anexar,
  conhecidos = [],
}: {
  conversa: ConversaResumo;
  respondendo?: MensagemWhatsApp | null;
  onResposta?: () => void;
  anexar?: AnexarNaCaixa;
  /** Quem já escreveu no grupo: vale para o "@" quando o WhatsApp não responde a lista ao vivo. */
  conhecidos?: ParaMarcar[];
}) {
  const qc = useQueryClient();
  const [texto, setTextoLocal] = useState(() => lerRascunho(conversa.id));
  const [arquivos, setArquivos] = useState<File[]>([]);
  // Arquivo grande subindo em partes: o nome e quanto já foi.
  const [progresso, setProgresso] = useState<{ nome: string; pct: number } | null>(null);
  const [avisoArquivos, setAvisoArquivos] = useState<string | null>(null);
  const [mencoes, setMencoes] = useState<MencaoEscrita[]>([]);
  const [consulta, setConsulta] = useState<string | null>(null);
  const [destaque, setDestaque] = useState(0);
  const seletor = useRef<HTMLInputElement>(null);
  const caixaTexto = useRef<HTMLTextAreaElement>(null);
  const { escrevendo, parou } = useSinalizarEscrita(conversa.id);
  // O rascunho acompanha o texto (fica nesta conversa ao trocar de conversa ou recarregar).
  const setTexto = (t: string) => {
    setTextoLocal(t);
    guardarRascunho(conversa.id, t);
  };
  // Responder: o cursor vai para a caixa de digitar.
  useEffect(() => {
    if (respondendo) caixaTexto.current?.focus();
  }, [respondendo]);
  const adicionar = (recebidos: File[]) => {
    if (!recebidos.length) return;
    // Acima de 500 MB nem entra (o WhatsApp aceitaria até 2 GB; o Omni manda até 500 MB).
    const grandes = recebidos.filter((f) => f.size > MAX_ARQUIVO_WHATSAPP);
    const novos = recebidos.filter((f) => f.size <= MAX_ARQUIVO_WHATSAPP);
    const avisoGrandes = grandes.length ? `${grandes.map((f) => f.name).join(", ")}: grande demais (até 500 MB).` : null;
    setArquivos((atuais) => {
      const todos = [...atuais, ...novos];
      setAvisoArquivos(todos.length > MAX_ARQUIVOS ? `Até ${MAX_ARQUIVOS} arquivos por vez: os outros ficaram de fora.` : avisoGrandes);
      return todos.slice(0, MAX_ARQUIVOS);
    });
    requestAnimationFrame(() => caixaTexto.current?.focus());
  };
  // Arquivos soltos na conversa (arrastar e soltar) chegam por aqui.
  useEffect(() => {
    if (!anexar) return;
    anexar.current = adicionar;
    return () => {
      anexar.current = null;
    };
  });
  // Participantes do grupo para o "@" (os mesmos dos dados da conversa).
  const dados = useQuery({
    queryKey: ["whatsapp", "dados", conversa.id],
    queryFn: () => dadosDaConversa({ data: { chatId: conversa.id } }),
    enabled: conversa.grupo && consulta !== null,
    staleTime: 5 * 60_000,
  });
  const aoVivo = dados.data?.grupoInfo?.participantes ?? [];
  const paraMarcar: ParaMarcar[] = aoVivo.length
    ? aoVivo.filter((p) => !p.eu).map((p) => ({ jid: p.jid, nome: p.nome, perfil: p.perfil, telefone: p.telefone }))
    : conhecidos;
  const sugestoes =
    consulta !== null ? [...(TODOS.nome.startsWith(consulta.toLowerCase()) ? [TODOS] : []), ...filtrarParaMarcar(paraMarcar, consulta)].slice(0, 8) : [];
  const conferirMencao = (t: string, cursor: number) => {
    if (!conversa.grupo) return;
    const c = consultaDeMencao(t.slice(0, cursor));
    setConsulta(c);
    if (c !== consulta) setDestaque(0);
  };
  // Respostas rápidas (WhatsApp Business): "/" e o atalho, como no celular.
  const comercial = useContaComercial(conversa.podeResponder);
  const [consultaR, setConsultaR] = useState<string | null>(null);
  const respostas = consultaR !== null ? filtrarRespostas(comercial.data?.respostas ?? [], consultaR) : [];
  const conferirResposta = (t: string, cursor: number) => {
    if (!comercial.data?.respostas.length) return;
    const c = consultaDeResposta(t.slice(0, cursor));
    setConsultaR(c);
    if (c !== consultaR) setDestaque(0);
  };
  const usarResposta = (r: RespostaRapida) => {
    const t = caixaTexto.current;
    const novo = inserirResposta(texto, t?.selectionStart ?? texto.length, r.mensagem);
    setTexto(novo.texto);
    setConsultaR(null);
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(novo.cursor, novo.cursor);
    });
  };
  const marcar = (p: ParaMarcar) => {
    const t = caixaTexto.current;
    // Quem não está na agenda entra pelo nome de perfil (como o WhatsApp mostra), não pelo número.
    const r = inserirMencao(texto, t?.selectionStart ?? texto.length, /^[+\d\s()-]+$/.test(p.nome) && p.perfil ? p.perfil : p.nome);
    setTexto(r.texto);
    setMencoes((ms) => [...ms.filter((m) => m.rotulo !== r.rotulo), { rotulo: r.rotulo, jid: p.jid }]);
    setConsulta(null);
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(r.cursor, r.cursor);
    });
  };
  const gravador = useGravador();
  // Emoji no ponto do cursor (ou no fim), e o cursor depois dele.
  const inserirEmoji = (emoji: string) => {
    const t = caixaTexto.current;
    const ini = t?.selectionStart ?? texto.length;
    const fim = t?.selectionEnd ?? texto.length;
    setTexto(texto.slice(0, ini) + emoji + texto.slice(fim));
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(ini + emoji.length, ini + emoji.length);
    });
  };
  const enviarVoz = useMutation({
    mutationFn: async () => {
      const voz = await gravador.terminar();
      parou();
      if (!voz) throw new Error("Nada foi gravado.");
      if (voz.size > MAX_BYTES) throw new Error("Áudio grande demais (até 16 MB).");
      const form = new FormData();
      form.set("chatId", conversa.id);
      form.set("voz", "1");
      form.set("arquivo", voz);
      const r = await fetch("/api/whatsapp/arquivo", { method: "POST", body: form });
      const corpo = (await r.json().catch(() => ({}))) as { erro?: string };
      if (!r.ok) throw new Error(corpo.erro ?? "Não foi possível enviar o áudio.");
      return corpo;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", conversa.id] }),
  });
  // No teto de tempo, envia o que gravou.
  useEffect(() => {
    if (gravador.gravando && gravador.segundos >= MAX_SEGUNDOS_VOZ && !enviarVoz.isPending) enviarVoz.mutate();
  }, [gravador.gravando, gravador.segundos, enviarVoz]);
  // Gravando: "gravando áudio…" para quem está do outro lado (renovado enquanto grava).
  useEffect(() => {
    if (gravador.gravando) escrevendo("gravando");
  }, [gravador.gravando, gravador.segundos, escrevendo]);
  const modo = useQuery({ queryKey: ["whatsapp", "modo"], queryFn: () => modoEnvioWhatsApp(), staleTime: Infinity });
  // Como no WhatsApp Web: a mensagem entra na conversa na hora (com o relógio) e a caixa já
  // fica livre; a confirmação do servidor troca pela de verdade. Se der erro, o que não saiu volta.
  const chaveMensagens = ["whatsapp", "mensagens", conversa.id];
  const enviar = useMutation({
    onMutate: async (v: Envio) => {
      // A conversa fica no alto da lista até a mensagem nova chegar (não volta ao lugar do rascunho).
      setTextoLocal("");
      guardarRascunho(conversa.id, "", { enviado: true });
      setMencoes([]);
      setConsulta(null);
      onResposta?.();
      setArquivos([]);
      setAvisoArquivos(null);
      parou();
      if (seletor.current) seletor.current.value = "";
      await qc.cancelQueries({ queryKey: chaveMensagens });
      const base = { deMim: true, autor: null, status: null, pendente: true, em: new Date().toISOString() } as const;
      const citada = v.citada?.waId ? { waId: v.citada.waId, texto: v.citada.texto, autorId: v.citada.deMim ? null : (v.citada.autorId ?? null) } : null;
      const pendentes: MensagemWhatsApp[] = v.arquivos.length
        ? v.arquivos.map((f, i) => ({ ...base, id: `pendente-${crypto.randomUUID()}`, tipo: tipoDoArquivo(f), texto: i === 0 ? v.texto.trim() || null : null, arquivo: f.name, citada: null }))
        : [{ ...base, id: `pendente-${crypto.randomUUID()}`, tipo: "texto", texto: v.texto.trim() || null, arquivo: null, citada }];
      qc.setQueryData<MensagemWhatsApp[]>(chaveMensagens, (atual) => [...(atual ?? []), ...pendentes]);
      return { pendentes: new Set(pendentes.map((p) => p.id)) };
    },
    onError: (e: FalhaDoEnvio, v, ctx) => {
      qc.setQueryData<MensagemWhatsApp[]>(chaveMensagens, (atual) => (atual ?? []).filter((m) => !ctx?.pendentes.has(m.id)));
      // Volta o que não saiu (os arquivos que já foram não se repetem).
      if (!v.arquivos.length || e.primeiroFalhou) {
        setTexto(v.texto);
        setMencoes(v.mencoes);
      }
      setArquivos(e.restantes ?? v.arquivos);
    },
    mutationFn: async ({ texto, arquivos, citada, mencoes }: Envio) => {
      if (!arquivos.length) {
        const final = textoParaEnviar(texto, mencoes);
        return enviarMensagemWhatsApp({
          data: {
            chatId: conversa.id,
            texto: final.texto,
            ...(final.jids.length ? { mencoes: final.jids } : {}),
            ...(final.todos ? { mencionarTodos: true } : {}),
            ...(citada?.waId
              ? {
                  citada: {
                    waId: citada.waId,
                    deMim: citada.deMim,
                    autorId: citada.autorId ?? null,
                    texto: citada.texto,
                    // Responder em particular: a citada é do grupo.
                    ...(citada.deOutraConversa ? { jid: citada.deOutraConversa.jid } : {}),
                  },
                }
              : {}),
          },
        });
      }
      for (let i = 0; i < arquivos.length; i++) {
        const arquivo = arquivos[i]!;
        try {
          await enviarArquivo(conversa.id, arquivo, i === 0 ? texto : "", (pct) => setProgresso({ nome: arquivo.name, pct }));
        } catch (error) {
          throw Object.assign(error instanceof Error ? error : new Error("Não foi possível enviar o arquivo."), { restantes: arquivos.slice(i), primeiroFalhou: i === 0 });
        } finally {
          setProgresso(null);
        }
      }
      return { modo: "real" as const };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chaveMensagens });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
  const submeter = (e: FormEvent) => {
    e.preventDefault();
    if (texto.trim() || arquivos.length) enviar.mutate({ texto, arquivos, citada: respondendo, mencoes });
  };
  // Editor de imagem (02/12/2026): a foto anexada antes de enviar (indice) ou uma foto da conversa,
  // minha ou recebida, que vai editada como mensagem nova (indice null) sem mexer no que está na caixa.
  const [editando, setEditando] = useState<{ arquivo: Blob; nome: string; indice: number | null } | null>(null);
  const [legendaDaEditada, setLegendaDaEditada] = useState("");
  useEffect(() => {
    let vivo = true;
    const abrir = (e: Event) => {
      const d = (e as CustomEvent<PedidoDeEdicao>).detail;
      if (d?.chatId !== conversa.id) return;
      void fetch(d.url)
        .then(async (r) => {
          const blob = r.ok ? await r.blob() : null;
          if (!blob?.type.startsWith("image/")) throw new Error("não é imagem");
          if (!vivo) return;
          setLegendaDaEditada("");
          setEditando({ arquivo: blob, nome: d.nome, indice: null });
        })
        .catch(() => void avisar("Não foi possível abrir a imagem para editar."));
    };
    window.addEventListener(EVENTO_EDITAR_IMAGEM, abrir);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_EDITAR_IMAGEM, abrir);
    };
  }, [conversa.id]);
  const enviarEditada = useMutation({
    mutationFn: async (v: { arquivo: File; legenda: string }) => {
      try {
        await enviarArquivo(conversa.id, v.arquivo, v.legenda, (pct) => setProgresso({ nome: v.arquivo.name, pct }));
      } finally {
        setProgresso(null);
      }
    },
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: chaveMensagens });
      const pendente: MensagemWhatsApp = {
        deMim: true,
        autor: null,
        status: null,
        pendente: true,
        em: new Date().toISOString(),
        id: `pendente-${crypto.randomUUID()}`,
        tipo: "imagem",
        texto: v.legenda.trim() || null,
        arquivo: v.arquivo.name,
        citada: null,
      };
      qc.setQueryData<MensagemWhatsApp[]>(chaveMensagens, (atual) => [...(atual ?? []), pendente]);
      return { id: pendente.id };
    },
    onError: (_e, _v, ctx) => qc.setQueryData<MensagemWhatsApp[]>(chaveMensagens, (atual) => (atual ?? []).filter((m) => m.id !== ctx?.id)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chaveMensagens });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
  const editor = editando && (
    <Suspense fallback={null}>
      <EditorDeImagem
        arquivo={editando.arquivo}
        nome={editando.nome}
        rotuloConcluir={editando.indice === null ? "Enviar" : "Concluir"}
        legenda={
          editando.indice === null
            ? { valor: legendaDaEditada, aoMudar: setLegendaDaEditada }
            : editando.indice === 0
              ? { valor: texto, aoMudar: setTexto }
              : undefined
        }
        aoCancelar={() => setEditando(null)}
        aoConcluir={(editado) => {
          const { indice } = editando;
          setEditando(null);
          if (indice === null) enviarEditada.mutate({ arquivo: editado, legenda: legendaDaEditada });
          else setArquivos((as) => as.map((f, j) => (j === indice ? editado : f)));
          requestAnimationFrame(() => caixaTexto.current?.focus());
        }}
      />
    </Suspense>
  );
  if (modo.data?.modo === "desligado") {
    return <footer className="border-t border-linha bg-superficie px-5 py-3 text-sm text-muted">O envio pelo WhatsApp está desligado neste ambiente.</footer>;
  }
  return (
    <form onSubmit={submeter} className="border-t border-linha bg-superficie px-5 py-3">
      {respondendo && <RespondendoA m={respondendo} onFechar={() => onResposta?.()} />}
      {modo.data?.modo === "ensaio" && <p className="mb-1 text-xs text-muted">Modo de ensaio: a mensagem fica registrada no Omni e não sai pelo WhatsApp.</p>}
      {conversa.temporarias ? (
        <p className="mb-1 flex items-center gap-1 text-xs text-muted">
          <Timer size={12} aria-hidden /> Mensagens temporárias: as novas somem em {NOME_TEMPORARIAS[conversa.temporarias] ?? "pouco tempo"}.
        </p>
      ) : null}
      {enviar.isError && <p className="mb-1 text-sm text-vermelho">{(enviar.error as Error).message}</p>}
      {enviarEditada.isError && <p className="mb-1 text-sm text-vermelho">{(enviarEditada.error as Error).message}</p>}
      {editor}
      {(enviarVoz.isError || gravador.erro) && (
        <p role="alert" className="mb-1 text-sm text-vermelho">
          {gravador.erro ?? (enviarVoz.error as Error).message}
        </p>
      )}
      {enviarVoz.isPending && <p className="mb-1 text-sm text-muted">Enviando o áudio…</p>}
      {progresso && (
        <div className="mb-2 text-sm text-muted" role="status">
          <p className="truncate">
            Enviando {progresso.nome}… {progresso.pct}%
          </p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-superficie-2">
            <div className="h-full rounded-full bg-floresta transition-[width]" style={{ width: `${progresso.pct}%` }} />
          </div>
        </div>
      )}
      {arquivos.length > 0 && (
        <div className="mb-2">
          <ul aria-label="Arquivos para enviar" className="flex gap-2 overflow-x-auto pb-1">
            {arquivos.map((f, i) => (
              <Miniatura
                key={`${f.name}-${f.size}-${f.lastModified}-${i}`}
                arquivo={f}
                tirar={() => setArquivos((as) => as.filter((_, j) => j !== i))}
                editar={IMAGEM_EDITAVEL.test(f.type) && !vaiEmPartes(f.size) ? () => setEditando({ arquivo: f, nome: f.name, indice: i }) : undefined}
              />
            ))}
          </ul>
          <p className="text-xs text-muted">
            {arquivos.length === 1 ? "1 arquivo" : `${arquivos.length} arquivos`}
            {arquivos.length > 1 ? " · a legenda vai com o primeiro" : ""}
            {avisoArquivos ? ` · ${avisoArquivos}` : ""}
          </p>
        </div>
      )}
      {arquivos.length === 0 && avisoArquivos && (
        <p className="mb-2 text-xs text-vermelho" role="alert">
          {avisoArquivos}
        </p>
      )}
      {gravador.gravando ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              gravador.cancelar();
              parou();
            }}
            aria-label="Descartar a gravação"
            title="Descartar"
            className="flex size-10 items-center justify-center rounded-md border border-linha text-vermelho hover:bg-superficie-2"
          >
            <Trash2 size={18} />
          </button>
          <p className="flex flex-1 items-center gap-2 rounded-md border border-linha bg-superficie-2 px-3 py-2" aria-live="polite">
            <span className="size-2.5 animate-pulse rounded-full bg-vermelho" aria-hidden />
            <span className="font-mono tabular-nums">{relogio(gravador.segundos)}</span>
            <span className="text-sm text-muted">Gravando…</span>
          </p>
          <button
            type="button"
            onClick={() => enviarVoz.mutate()}
            disabled={enviarVoz.isPending}
            aria-label="Enviar o áudio"
            className="flex size-10 items-center justify-center rounded-md bg-floresta text-white disabled:opacity-60"
          >
            <Send size={18} />
          </button>
        </div>
      ) : (
        <div className="relative flex items-end gap-2">
          {consulta === null && consultaR !== null && respostas.length > 0 && (
            <ul role="listbox" aria-label="Respostas rápidas" className="absolute bottom-12 left-0 right-0 z-30 max-h-64 overflow-y-auto rounded-lg border border-linha bg-superficie py-1 shadow-xl">
              {respostas.map((r, i) => (
                <li key={r.id} role="option" aria-selected={i === destaque}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => usarResposta(r)}
                    className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-superficie-2 ${i === destaque ? "bg-superficie-2" : ""}`}
                  >
                    <b className="font-mono text-xs text-floresta-texto">/{r.atalho}</b>
                    <span className="block truncate text-muted">{r.mensagem}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {consulta !== null && (sugestoes.length > 0 || (dados.isPending && !conhecidos.length)) && (
            <ul role="listbox" aria-label="Marcar alguém" className="absolute bottom-12 left-0 right-0 z-30 max-h-64 overflow-y-auto rounded-lg border border-linha bg-superficie py-1 shadow-xl">
              {dados.isPending && !sugestoes.length ? (
                <li className="px-3 py-2 text-sm text-muted">Carregando os participantes…</li>
              ) : (
                sugestoes.map((p, i) => (
                  <li key={p.jid} role="option" aria-selected={i === destaque}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => marcar(p)}
                      className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm hover:bg-superficie-2 ${i === destaque ? "bg-superficie-2" : ""}`}
                    >
                      <span className="truncate font-medium">{p.nome}</span>
                      {p.perfil && <span className="truncate text-xs text-muted">~ {p.perfil}</span>}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
          <BotaoEmojis aoEscolher={inserirEmoji} comAtalho />
          <BotaoFigurinhas chatId={conversa.id} comAtalho />
          <input
            ref={seletor}
            type="file"
            hidden
            multiple
            accept={TIPOS}
            onChange={(e) => {
              adicionar([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <MenuDeAnexar conversa={conversa} abrirArquivos={() => seletor.current?.click()} />
          <textarea
            ref={caixaTexto}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              conferirMencao(e.target.value, e.target.selectionStart);
              conferirResposta(e.target.value, e.target.selectionStart);
              if (e.target.value.trim()) escrevendo();
              else parou();
            }}
            onSelect={(e) => {
              conferirMencao(e.currentTarget.value, e.currentTarget.selectionStart);
              conferirResposta(e.currentTarget.value, e.currentTarget.selectionStart);
            }}
            onBlur={() =>
              setTimeout(() => {
                setConsulta(null);
                setConsultaR(null);
              }, 150)
            }
            onPaste={(e) => {
              // Colar imagem (print) ou arquivo: entra como anexo, como no WhatsApp Web.
              const colados = [...e.clipboardData.files];
              if (!colados.length) return;
              e.preventDefault();
              adicionar(colados.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `imagem-colada-${i + 1}.${f.type.split("/")[1] ?? "png"}`, { type: f.type }))));
            }}
            onKeyDown={(e) => {
              // A lista aberta (marcar alguém ou respostas rápidas) pega as setas, Enter, Tab e Esc.
              const lista = consulta !== null && sugestoes.length ? { n: sugestoes.length, escolher: (i: number) => marcar(sugestoes[i]!), fechar: () => setConsulta(null) }
                : consultaR !== null && respostas.length ? { n: respostas.length, escolher: (i: number) => usarResposta(respostas[i]!), fechar: () => setConsultaR(null) }
                : null;
              if (lista) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setDestaque((d) => (d + (e.key === "ArrowDown" ? 1 : lista.n - 1)) % lista.n);
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  lista.escolher(Math.min(destaque, lista.n - 1));
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  lista.fechar();
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) submeter(e);
            }}
            rows={1}
            maxLength={4096}
            placeholder={arquivos.length ? "Legenda (opcional)" : `Responder pelo ${conversa.numero.rotulo}…`}
            aria-label="Mensagem"
            className="max-h-40 min-h-10 flex-1 resize-y rounded-md border border-linha bg-superficie-2 px-3 py-2"
          />
          {texto.trim() || arquivos.length ? (
            <button type="submit" disabled={enviar.isPending} aria-label="Enviar" className="flex size-10 items-center justify-center rounded-md bg-floresta text-white disabled:opacity-60">
              <Send size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void gravador.iniciar()}
              disabled={enviarVoz.isPending}
              aria-label="Gravar mensagem de voz"
              title="Gravar mensagem de voz"
              className="flex size-10 items-center justify-center rounded-md bg-floresta text-white disabled:opacity-60"
            >
              <Mic size={18} />
            </button>
          )}
        </div>
      )}
    </form>
  );
}

/** Arrastar arquivos para a conversa (como no WhatsApp Web): a área mostra "Solte para enviar". */
export function useSoltarNaConversa(ativo: boolean, anexar: AnexarNaCaixa) {
  const [sobre, setSobre] = useState(false);
  const contador = useRef(0);
  const temArquivos = (e: DragEvent) => ativo && [...e.dataTransfer.types].includes("Files");
  return {
    sobre,
    props: {
      onDragEnter: (e: DragEvent) => {
        if (!temArquivos(e)) return;
        e.preventDefault();
        contador.current += 1;
        setSobre(true);
      },
      onDragOver: (e: DragEvent) => {
        if (!temArquivos(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (e: DragEvent) => {
        if (!temArquivos(e)) return;
        contador.current = Math.max(0, contador.current - 1);
        if (!contador.current) setSobre(false);
      },
      onDrop: (e: DragEvent) => {
        if (!temArquivos(e)) return;
        e.preventDefault();
        contador.current = 0;
        setSobre(false);
        anexar.current?.([...e.dataTransfer.files]);
      },
    },
  };
}
