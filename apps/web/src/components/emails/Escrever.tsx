import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Forward, Paperclip, Send, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";

import { separarImagens, textoComoParagrafos, type ImagemDoCorpo } from "../../lib/corpo-email.ts";
import { contextoEnvio, enviarEmailDaMissao, type ContextoEnvio } from "../../lib/emails-fns.ts";
import { apagarRascunho, guardarRascunho, idDoRascunho, lerRascunho, temOQueGuardar, type Rascunho, type RascunhoGuardado } from "../../lib/rascunhos-email.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { confirmar } from "../comum/Confirmacao.tsx";
import { AnexosParaEnviar } from "./AnexosParaEnviar.tsx";
import { AssinaturaDoEmail, AssinaturaNaMensagem } from "./AssinaturaDoEmail.tsx";
import { CampoDeDestinatarios, useDestinatarios } from "./CampoDeDestinatarios.tsx";
import type { ControleDoEditor, EstadoDaMensagem } from "./EditorDeEmail.tsx";

const EditorDeEmail = lazy(() => import("./EditorDeEmail.tsx"));

type AnexoEnviado = { nome: string; tipo: string; base64: string };
export type EmailMontado = {
  para: string[];
  cc: string[];
  cco: string[];
  assunto: string;
  html: string;
  imagens: ImagemDoCorpo[];
  responderA?: string;
  encaminhar?: string;
  anexos: AnexoEnviado[];
  semAssinatura: boolean;
};

/** Limite do Graph por pedido (4 MB): até 3 MB no total, contando as imagens da mensagem e da assinatura. */
const MAX_ANEXOS = 3 * 1024 * 1024;
const MAX_ARQUIVOS = 10;
/** Pausa na digitação antes de guardar o rascunho. */
const ESPERA_RASCUNHO_MS = 800;
const kb = (b: number) => (b < 1024 ** 2 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);
const emBase64 = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(f);
  });
const lista = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const enderecoDe = (s: string) => s.match(/<([^>]+)>/)?.[1] ?? s;
const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const previaDe = (html: string) => (new DOMParser().parseFromString(html.replace(/<\/(p|h[1-3]|li|td|th)>/g, " $&").replace(/src="data:[^"]*"/g, ""), "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

export function useContextoEnvio() {
  return useQuery({ queryKey: ["emails", "contexto-envio"], queryFn: () => contextoEnvio(), staleTime: 60_000 });
}

type Props = {
  missionId?: string;
  inicial: Rascunho;
  sugestoes: string[];
  onFechar: () => void;
  /** Sem missão (aba E-mails): quem envia. */
  enviar?: (d: EmailMontado) => Promise<{ modo: "ensaio" | "real" }>;
};

/** Escrever ou responder um e-mail da própria caixa; continua do rascunho guardado, se houver. Fora da produção, só ensaio. */
export function Escrever(props: Props) {
  const ctx = useContextoEnvio();
  const [id] = useState(() => idDoRascunho(props.inicial));
  const [guardado, setGuardado] = useState<RascunhoGuardado | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    lerRascunho(id).then(
      (r) => vivo && setGuardado(r ?? null),
      () => vivo && setGuardado(null),
    );
    return () => {
      vivo = false;
    };
  }, [id]);
  if (ctx.isPending || guardado === undefined) return <Carregando />;
  if (ctx.isError && !ctx.data) return <p className="text-sm text-vermelho">Não foi possível preparar o envio.</p>;
  if (!ctx.data.caixa) {
    return (
      <div className="rounded-md bg-superficie-2 p-3 text-sm">
        Sua caixa de e-mail ainda não está conectada ao Omni (ela entra sozinha no seu primeiro acesso, se estiver liberada no Microsoft 365).{" "}
        <button type="button" onClick={props.onFechar} className="text-floresta-texto hover:underline">
          Fechar
        </button>
      </div>
    );
  }
  return <Formulario {...props} id={id} ctx={ctx.data} guardado={guardado} />;
}

function Formulario({ missionId, inicial, sugestoes, onFechar, enviar: enviarFn, id, ctx, guardado }: Props & { id: string; ctx: ContextoEnvio; guardado: RascunhoGuardado | null }) {
  // Para, Cc e Cco sugerem como o Outlook: quem já recebeu e-mail seu, os contatos da missão e a empresa.
  const destinatarios = useDestinatarios(sugestoes);
  const [r, setR] = useState(() => ({ para: guardado?.para ?? inicial.para, cc: guardado?.cc ?? inicial.cc, cco: guardado?.cco ?? inicial.cco, assunto: guardado?.assunto ?? inicial.assunto }));
  const [mostrarCc, setMostrarCc] = useState(Boolean(r.cc || r.cco));
  const [incluirAssinatura, setIncluirAssinatura] = useState(guardado?.incluirAssinatura ?? true);
  const [anexos, setAnexos] = useState<File[]>(guardado?.anexos ?? []);
  const [htmlInicial] = useState(() => guardado?.html ?? (inicial.texto ? textoComoParagrafos(inicial.texto) : ""));
  const [mensagem, setMensagem] = useState<EstadoDaMensagem>({ vazia: guardado?.vazia ?? !inicial.texto.trim(), bytesDasImagens: 0 });
  const editor = useRef<ControleDoEditor | null>(null);
  const seletor = useRef<HTMLInputElement>(null);

  // ---- rascunho: guarda sozinho, sem botão
  const [salvo, setSalvo] = useState<{ em: Date } | "falhou" | null>(guardado ? { em: new Date(guardado.em) } : null);
  const mexeu = useRef(false);
  const encerrado = useRef(false);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const atual = useRef({ r, anexos, incluirAssinatura, mensagem });
  atual.current = { r, anexos, incluirAssinatura, mensagem };
  const guardarAgora = () => {
    clearTimeout(espera.current);
    if (!mexeu.current || encerrado.current) return;
    mexeu.current = false;
    const a = atual.current;
    const html = editor.current?.html() ?? htmlInicial;
    const missao = missionId ?? inicial.missionId;
    const novo: RascunhoGuardado = {
      id,
      ...a.r,
      ...(missao ? { missionId: missao } : {}),
      ...(inicial.responderA ? { responderA: inicial.responderA } : {}),
      ...(inicial.encaminhar ? { encaminhar: inicial.encaminhar } : {}),
      html,
      vazia: a.mensagem.vazia,
      previa: previaDe(html),
      anexos: a.anexos,
      incluirAssinatura: a.incluirAssinatura,
      em: new Date().toISOString(),
    };
    // Um rascunho aberto pela lista traz os campos dele como iniciais: apagar tudo o que se escreveu apaga o rascunho.
    const base: Rascunho = guardado && !inicial.responderA && !inicial.encaminhar ? { para: "", cc: "", cco: "", assunto: "", texto: "" } : inicial;
    const gravar = temOQueGuardar(novo, base) ? guardarRascunho(novo).then(() => setSalvo({ em: new Date(novo.em) })) : apagarRascunho(id).then(() => setSalvo(null));
    gravar.catch(() => {
      mexeu.current = true;
      setSalvo("falhou");
    });
  };
  const guardar = useRef(guardarAgora);
  guardar.current = guardarAgora;
  const mudou = () => {
    mexeu.current = true;
    clearTimeout(espera.current);
    espera.current = setTimeout(() => guardar.current(), ESPERA_RASCUNHO_MS);
  };
  // Trocar de aba do Omni desmonta a tela (layout: antes de o editor sair); trocar de aba do navegador, fechar ou recarregar a esconde.
  useLayoutEffect(() => {
    const esconder = () => document.visibilityState === "hidden" && guardar.current();
    const sair = () => guardar.current();
    document.addEventListener("visibilitychange", esconder);
    window.addEventListener("pagehide", sair);
    return () => {
      document.removeEventListener("visibilitychange", esconder);
      window.removeEventListener("pagehide", sair);
      guardar.current();
    };
  }, []);

  const mudarCampo = (campo: keyof typeof r, valor: string) => {
    setR((x) => ({ ...x, [campo]: valor }));
    mudou();
  };
  const juntarAnexos = (novos: File[]) => {
    if (!novos.length) return;
    setAnexos((l) => [...l, ...novos].slice(0, MAX_ARQUIVOS));
    mudou();
  };

  const totalAnexos = anexos.reduce((t, a) => t + a.size, 0) + mensagem.bytesDasImagens;
  // As imagens da assinatura vão no mesmo pedido: o que sobra dos 3 MB é dos anexos e das imagens da mensagem.
  const limiteAnexos = MAX_ANEXOS - (incluirAssinatura ? ctx.assinaturaBytes : 0);
  const enviar = useMutation({
    mutationFn: async () => {
      if (totalAnexos > limiteAnexos) throw new Error("Anexos grandes demais: até 3 MB no total por e-mail, contando as imagens da mensagem e da assinatura.");
      if (!editor.current) throw new Error("A caixa da mensagem ainda está abrindo. Tente de novo.");
      // Encaminhar pode ir sem mensagem, como no Outlook.
      if (mensagem.vazia && !inicial.encaminhar) throw new Error("Escreva a mensagem.");
      const { html, imagens } = separarImagens(editor.current.html());
      const d: EmailMontado = {
        para: lista(r.para),
        cc: lista(r.cc),
        cco: lista(r.cco),
        assunto: r.assunto,
        html,
        imagens,
        anexos: await Promise.all(anexos.map(async (a) => ({ nome: a.name, tipo: a.type || "application/octet-stream", base64: await emBase64(a) }))),
        semAssinatura: !incluirAssinatura,
        ...(inicial.responderA ? { responderA: inicial.responderA } : {}),
        ...(inicial.encaminhar ? { encaminhar: inicial.encaminhar.id } : {}),
      };
      const resultado = await (enviarFn ? enviarFn(d) : enviarEmailDaMissao({ data: { missionId: missionId!, ...d } }));
      // Saiu: o rascunho não serve mais (também se a pessoa já trocou de aba).
      encerrado.current = true;
      clearTimeout(espera.current);
      await apagarRascunho(id).catch(() => undefined);
      return resultado;
    },
  });
  const descartar = async () => {
    if (temOQueGuardar({ ...r, vazia: mensagem.vazia, anexos }, inicial) || guardado) {
      if (!(await confirmar("Descartar este e-mail?", { detalhe: "A mensagem, os anexos e o rascunho são apagados.", confirmar: "Descartar", perigo: true }))) return;
    }
    encerrado.current = true;
    clearTimeout(espera.current);
    await apagarRascunho(id).catch(() => undefined);
    onFechar();
  };

  if (enviar.isSuccess) {
    return (
      <div className="rounded-md bg-floresta-clara p-3 text-sm text-floresta-texto">
        {enviar.data.modo === "ensaio"
          ? "Ensaio registrado: o e-mail foi montado com a sua assinatura, mas não foi enviado (fora da produção o Omni não envia e-mails)."
          : `E-mail ${inicial.encaminhar ? "encaminhado" : "enviado"}. Ele aparece aqui na próxima leitura da caixa.`}{" "}
        <button type="button" onClick={onFechar} className="font-medium hover:underline">
          Fechar
        </button>
      </div>
    );
  }
  const campo = "w-full rounded-md border border-linha bg-superficie px-2 py-1.5 text-sm";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!enviar.isPending) enviar.mutate();
      }}
      className="space-y-2 rounded-lg border border-linha bg-superficie p-3"
    >
      {ctx.modo !== "real" && (
        <p className="rounded-md bg-superficie-2 px-2 py-1.5 text-xs text-muted">
          {ctx.modo === "ensaio" ? "Modo de ensaio: o e-mail é montado e registrado, mas não sai (fora da produção)." : "O envio de e-mail pelo Omni está desligado."}
        </p>
      )}
      {guardado && <p className="rounded-md bg-floresta-clara px-2 py-1.5 text-xs text-floresta-texto">Rascunho recuperado: continue de onde parou.</p>}
      <p className="text-xs text-muted">De: {ctx.caixa}</p>
      <CampoDeDestinatarios rotulo="Para" valor={r.para} onMudar={(v) => mudarCampo("para", v)} destinatarios={destinatarios} obrigatorio className={campo} placeholder="Nome ou e-mail" />
      {mostrarCc ? (
        <>
          <CampoDeDestinatarios rotulo="Cc" valor={r.cc} onMudar={(v) => mudarCampo("cc", v)} destinatarios={destinatarios} className={campo} />
          <CampoDeDestinatarios rotulo="Cco" valor={r.cco} onMudar={(v) => mudarCampo("cco", v)} destinatarios={destinatarios} className={campo} />
        </>
      ) : (
        <button type="button" onClick={() => setMostrarCc(true)} className="text-xs text-floresta-texto hover:underline">
          Cc e Cco
        </button>
      )}
      <label className="block text-sm">
        <span className="text-muted">Assunto</span>
        <input value={r.assunto} onChange={(e) => mudarCampo("assunto", e.target.value)} required maxLength={300} className={campo} />
      </label>
      <div className="space-y-1 text-sm">
        <p className="text-muted">
          Mensagem <span className="text-xs">(@ menciona alguém e o põe em Para)</span>
        </p>
        <Suspense fallback={<Carregando className="flex h-80 items-center justify-center rounded-md border border-linha" />}>
          <EditorDeEmail
            inicial={htmlInicial}
            pessoas={ctx.pessoas}
            aoMencionar={(p) => {
              const email = p.email.toLowerCase();
              setR((x) => {
                const jaEsta = [...lista(x.para), ...lista(x.cc), ...lista(x.cco)].some((y) => enderecoDe(y).toLowerCase() === email);
                return jaEsta ? x : { ...x, para: [x.para.trim().replace(/,$/, ""), email].filter(Boolean).join(", ") };
              });
              mudou();
            }}
            aoMudar={(estado, mexeuNele) => {
              setMensagem(estado);
              if (mexeuNele) mudou();
            }}
            aoReceberArquivos={juntarAnexos}
            aoPronto={(c) => (editor.current = c)}
            assinatura={incluirAssinatura && (ctx.assinaturaHtml || ctx.assinatura) ? <AssinaturaNaMensagem ctx={ctx} /> : undefined}
          />
        </Suspense>
      </div>
      {inicial.encaminhar && (
        <div className="space-y-1.5 rounded-md bg-superficie-2 px-2.5 py-2 text-xs text-muted">
          <p className="flex items-center gap-1.5">
            <Forward size={13} aria-hidden className="shrink-0" /> O e-mail original vai abaixo da sua mensagem
            {inicial.encaminhar.anexos.length > 0 ? ", com os anexos:" : "."}
          </p>
          {inicial.encaminhar.anexos.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Anexos do e-mail original">
              {inicial.encaminhar.anexos.map((nome, i) => (
                <li key={`${nome}-${i}`} className="flex items-center gap-1 rounded-md border border-linha bg-superficie px-2 py-0.5 text-ink">
                  <Paperclip size={12} aria-hidden /> <span className="max-w-48 truncate">{nome}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="space-y-2 text-sm">
        <input
          ref={seletor}
          type="file"
          multiple
          hidden
          aria-label="Anexar arquivo"
          onChange={(e) => {
            juntarAnexos(Array.from(e.target.files ?? []));
            // Escolher de novo o mesmo arquivo, depois de tirá-lo, volta a valer.
            e.target.value = "";
          }}
        />
        <AnexosParaEnviar
          anexos={anexos}
          aoTirar={(a) => {
            setAnexos((l) => l.filter((x) => x !== a));
            mudou();
          }}
          aoPorNaMensagem={(a) => {
            if (!editor.current) return;
            editor.current.inserirImagens([a]);
            setAnexos((l) => l.filter((x) => x !== a));
            mudou();
          }}
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" onClick={() => seletor.current?.click()} className="flex items-center gap-1 text-xs text-floresta-texto hover:underline">
            <Paperclip size={13} aria-hidden /> Anexar arquivo ou imagem
          </button>
          <span className={`text-xs ${totalAnexos > limiteAnexos ? "text-vermelho" : "text-muted"}`}>
            {totalAnexos ? `${kb(totalAnexos)} de ${kb(limiteAnexos)}` : `até ${kb(limiteAnexos)} no total (arraste para a mensagem para anexar; cole uma imagem para pô-la no texto)`}
          </span>
        </div>
      </div>
      <AssinaturaDoEmail
        ctx={ctx}
        incluir={incluirAssinatura}
        onIncluir={(v) => {
          setIncluirAssinatura(v);
          mudou();
        }}
      />
      {enviar.isError && (
        <p role="alert" className="text-sm text-vermelho">
          {enviar.error instanceof Error && enviar.error.message ? enviar.error.message : "O e-mail não foi enviado."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={enviar.isPending || ctx.modo === "desligado" || totalAnexos > limiteAnexos} className="flex items-center gap-1.5 rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          <Send size={14} aria-hidden /> {enviar.isPending ? "Enviando…" : ctx.modo === "real" ? "Enviar" : "Enviar (ensaio)"}
        </button>
        <button type="button" onClick={onFechar} title="O rascunho fica guardado" className="rounded-md px-3 py-1.5 text-sm text-muted hover:bg-superficie-2">
          Fechar
        </button>
        <span role="status" className={`ml-auto flex items-center gap-1 text-xs ${salvo === "falhou" ? "text-vermelho" : "text-muted"}`}>
          {salvo === "falhou" ? (
            "O rascunho não pôde ser salvo neste aparelho."
          ) : salvo ? (
            <>
              <Check size={13} aria-hidden /> Rascunho salvo às {hora(salvo.em)}
            </>
          ) : null}
        </span>
        <button type="button" disabled={enviar.isPending} onClick={() => void descartar()} className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-superficie-2 hover:text-vermelho disabled:opacity-50">
          <Trash2 size={14} aria-hidden /> Descartar
        </button>
      </div>
    </form>
  );
}
