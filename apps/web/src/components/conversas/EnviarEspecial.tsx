import { formatarTelefone } from "@omni/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartBar, FileText, LocateFixed, MapPin, Paperclip, Plus, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";

import { coordenadasDoTexto } from "../../lib/coordenadas.ts";
import { enviarContatoNaConversa, enviarEnqueteWhatsApp, enviarLocalizacaoWhatsApp, type ConversaResumo } from "../../lib/conversas-fns.ts";
import { contatosDoWhatsApp } from "../../lib/whatsapp-aparelho-fns.ts";
import { avisarEnvioNaConversa } from "../../lib/whatsapp-tela.ts";
import { Avatar, fotoDoContato } from "./Avatar.tsx";

/**
 * O clipe da caixa de escrever, como o "+" do WhatsApp Web (30/11/2026): fotos e documentos,
 * contato (cartão), localização e enquete. Cada um sai pelo caminho das mensagens (limite, registro,
 * ensaio/real).
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);
const campo = "w-full rounded-md border border-linha bg-superficie-2 px-3 py-2 outline-none focus:border-floresta";

function useEnviado(chatId: string, fechar: () => void) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens", chatId] });
    void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    avisarEnvioNaConversa(chatId);
    fechar();
  };
}

/**
 * O diálogo vai para o body (portal): o menu fica dentro do <form> da caixa de escrever, e um form
 * dentro de outro faria o "Enviar" submeter a caixa (e recarregar a página).
 */
function Dialogo({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">{titulo}</h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** O limite do próprio WhatsApp (o servidor confere também). */
const MAX_OPCOES = 12;

export function DialogoEnquete({ conversa, fechar }: { conversa: ConversaResumo; fechar: () => void }) {
  const [pergunta, setPergunta] = useState("");
  const [opcoes, setOpcoes] = useState(["", ""]);
  const [multipla, setMultipla] = useState(true);
  const enviado = useEnviado(conversa.id, fechar);
  const enviar = useMutation({
    mutationFn: () => enviarEnqueteWhatsApp({ data: { chatId: conversa.id, pergunta, opcoes: opcoes.map((o) => o.trim()).filter(Boolean), multipla } }),
    onSuccess: enviado,
  });
  const preenchidas = opcoes.filter((o) => o.trim()).length;
  const ultima = useRef<HTMLInputElement>(null);
  const adicionar = () => {
    // Na tela já no toque, para o foco (e o teclado do celular) ir para a opção nova.
    flushSync(() => setOpcoes((os) => (os.length < MAX_OPCOES ? [...os, ""] : os)));
    ultima.current?.focus();
  };
  return (
    <Dialogo titulo="Criar enquete" fechar={fechar}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          // Pelo portal, o evento do React ainda subiria até o form da caixa de escrever.
          e.stopPropagation();
          enviar.mutate();
        }}
      >
        <label className="block text-sm">
          <span className="text-muted">Pergunta</span>
          <input autoFocus value={pergunta} maxLength={255} onChange={(e) => setPergunta(e.target.value)} className={`mt-1 ${campo}`} placeholder="Faça uma pergunta" />
        </label>
        <fieldset className="space-y-2 text-sm">
          <legend className="mb-1 text-muted">Opções</legend>
          {opcoes.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                ref={i === opcoes.length - 1 ? ultima : undefined}
                value={o}
                maxLength={100}
                aria-label={`Opção ${i + 1}`}
                placeholder={`Opção ${i + 1}`}
                onChange={(e) => {
                  const v = e.target.value;
                  setOpcoes((os) => {
                    const novas = os.map((x, j) => (j === i ? v : x));
                    // Como no WhatsApp: escreveu na última, aparece mais uma.
                    return i === novas.length - 1 && v.trim() && novas.length < MAX_OPCOES ? [...novas, ""] : novas;
                  });
                }}
                className={campo}
              />
              {opcoes.length > 2 && (
                <button type="button" onClick={() => setOpcoes((os) => os.filter((_, j) => j !== i))} aria-label={`Tirar a opção ${i + 1}`} className="rounded p-1 text-muted hover:text-vermelho">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
          {opcoes.length < MAX_OPCOES ? (
            <button type="button" onClick={adicionar} className="flex items-center gap-1.5 rounded-md px-2 py-1.5 font-medium text-floresta-texto hover:bg-superficie-2">
              <Plus size={16} aria-hidden /> Adicionar opção
            </button>
          ) : (
            <p className="text-xs text-muted">O WhatsApp aceita até {MAX_OPCOES} opções.</p>
          )}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={multipla} onChange={(e) => setMultipla(e.target.checked)} className="accent-floresta" /> Permitir mais de uma resposta
        </label>
        {enviar.isError && <p className="text-sm text-vermelho">{erroDe(enviar.error, "A enquete não saiu.")}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={!pergunta.trim() || preenchidas < 2 || enviar.isPending} className="rounded-md bg-floresta px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {enviar.isPending ? "Enviando…" : "Enviar"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

export function DialogoContato({ conversa, fechar }: { conversa: ConversaResumo; fechar: () => void }) {
  const [busca, setBusca] = useState("");
  const [escolhidos, setEscolhidos] = useState<Array<{ nome: string; telefone: string }>>([]);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const agenda = useQuery({ queryKey: ["whatsapp", "contatos", conversa.numero.id], queryFn: () => contatosDoWhatsApp({ data: { numberId: conversa.numero.id } }), staleTime: 5 * 60_000, retry: false });
  const enviado = useEnviado(conversa.id, fechar);
  const enviar = useMutation({ mutationFn: () => enviarContatoNaConversa({ data: { chatId: conversa.id, contatos: escolhidos } }), onSuccess: enviado });
  const termo = busca.trim().toLowerCase();
  const lista = (agenda.data ?? []).filter((c) => c.nome && (!termo || c.nome.toLowerCase().includes(termo) || c.telefone.includes(termo.replace(/\D/g, "") || "§"))).slice(0, 300);
  const escolhido = (t: string) => escolhidos.some((e) => e.telefone === t);
  const alternar = (c: { nome: string; telefone: string }) =>
    setEscolhidos((es) => (es.some((e) => e.telefone === c.telefone) ? es.filter((e) => e.telefone !== c.telefone) : es.length < 10 ? [...es, c] : es));
  return (
    <Dialogo titulo="Enviar contato" fechar={fechar}>
      <div className="space-y-3 text-sm">
        {agenda.isSuccess && (
          <>
            <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar nos contatos" aria-label="Pesquisar nos contatos" className={campo} />
            <ul className="max-h-56 overflow-y-auto rounded-md border border-linha">
              {lista.map((c) => (
                <li key={c.jid}>
                  <label className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-superficie-2">
                    <input type="checkbox" checked={escolhido(c.telefone)} onChange={() => alternar({ nome: c.nome!, telefone: c.telefone })} className="accent-floresta" />
                    <Avatar src={fotoDoContato(conversa.numero.id, c.telefone)} nome={c.nome ?? ""} tamanho="size-8" />
                    <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                    <span className="shrink-0 text-xs text-muted">{formatarTelefone(c.telefone) ?? c.telefone}</span>
                  </label>
                </li>
              ))}
              {!lista.length && <li className="px-3 py-3 text-muted">Nenhum contato encontrado.</li>}
            </ul>
          </>
        )}
        <fieldset className="space-y-2 rounded-md border border-linha p-3">
          <legend className="px-1 text-muted">{agenda.isSuccess ? "Ou outro contato" : "Contato"}</legend>
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} placeholder="Nome" aria-label="Nome do contato" className={campo} />
          <div className="flex gap-2">
            <input value={telefone} onChange={(e) => setTelefone(e.target.value)} maxLength={30} inputMode="tel" placeholder="Telefone com DDD" aria-label="Telefone do contato" className={campo} />
            <button
              type="button"
              disabled={!nome.trim() || telefone.replace(/\D/g, "").length < 10 || escolhidos.length >= 10}
              onClick={() => {
                alternar({ nome: nome.trim(), telefone: telefone.trim() });
                setNome("");
                setTelefone("");
              }}
              className="shrink-0 rounded-md border border-linha px-3 font-medium hover:bg-superficie-2 disabled:opacity-50"
            >
              Incluir
            </button>
          </div>
        </fieldset>
        {escolhidos.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Contatos escolhidos">
            {escolhidos.map((e) => (
              <li key={e.telefone} className="flex items-center gap-1 rounded-full bg-floresta-clara px-2.5 py-0.5 text-xs text-floresta-texto">
                {e.nome}
                <button type="button" onClick={() => alternar(e)} aria-label={`Tirar ${e.nome}`}>
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {enviar.isError && <p className="text-vermelho">{erroDe(enviar.error, "O contato não saiu.")}</p>}
        <div className="flex justify-end">
          <button type="button" onClick={() => enviar.mutate()} disabled={!escolhidos.length || enviar.isPending} className="rounded-md bg-floresta px-4 py-1.5 font-medium text-white disabled:opacity-60">
            {enviar.isPending ? "Enviando…" : escolhidos.length > 1 ? `Enviar ${escolhidos.length} contatos` : "Enviar"}
          </button>
        </div>
      </div>
    </Dialogo>
  );
}

export function DialogoLocalizacao({ conversa, fechar }: { conversa: ConversaResumo; fechar: () => void }) {
  const [ponto, setPonto] = useState<{ lat: number; lng: number; precisao?: number } | null>(null);
  const [link, setLink] = useState("");
  const [nome, setNome] = useState("");
  const [endereco, setEndereco] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const enviado = useEnviado(conversa.id, fechar);
  const enviar = useMutation({
    mutationFn: () => enviarLocalizacaoWhatsApp({ data: { chatId: conversa.id, lat: ponto!.lat, lng: ponto!.lng, nome: nome.trim() || null, endereco: endereco.trim() || null } }),
    onSuccess: enviado,
  });
  const atual = () => {
    if (!navigator.geolocation) return setAviso("Este navegador não informa a localização.");
    setBuscando(true);
    setAviso(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBuscando(false);
        setLink("");
        setPonto({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)), precisao: Math.round(p.coords.accuracy) });
      },
      (e) => {
        setBuscando(false);
        setAviso(e.code === e.PERMISSION_DENIED ? "O navegador não deixou ver a localização. Libere nas permissões do site ou cole um link do mapa." : "Não foi possível achar a localização agora.");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  return (
    <Dialogo titulo="Enviar localização" fechar={fechar}>
      <div className="space-y-3 text-sm">
        <button type="button" onClick={atual} disabled={buscando} className="flex w-full items-center justify-center gap-2 rounded-md border border-linha px-3 py-2 font-medium hover:bg-superficie-2 disabled:opacity-60">
          <LocateFixed size={16} aria-hidden /> {buscando ? "Procurando…" : "Usar minha localização atual"}
        </button>
        <label className="block">
          <span className="text-muted">Ou cole um link do mapa ou as coordenadas</span>
          <input
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              const c = coordenadasDoTexto(e.target.value);
              setPonto(c);
              setAviso(e.target.value.trim() && !c ? "Não achei o ponto neste link. Abra o lugar no mapa e copie o link completo (o curto não traz o ponto)." : null);
            }}
            placeholder="https://www.google.com/maps/… ou -26.9078, -48.6619"
            className={`mt-1 ${campo}`}
          />
        </label>
        {aviso && <p className="text-xs text-muted">{aviso}</p>}
        {ponto && (
          <p className="flex items-center gap-2 rounded-md bg-superficie-2 px-3 py-2">
            <MapPin size={16} aria-hidden className="shrink-0 text-floresta-texto" />
            <span className="flex-1 tabular-nums">
              {ponto.lat.toFixed(5)}, {ponto.lng.toFixed(5)}
              {ponto.precisao ? <span className="text-xs text-muted"> · precisão de {ponto.precisao} m</span> : null}
            </span>
            <a href={`https://www.google.com/maps/search/?api=1&query=${ponto.lat},${ponto.lng}`} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-floresta-texto hover:underline">
              Conferir no mapa
            </a>
          </p>
        )}
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} placeholder="Nome do lugar (opcional)" aria-label="Nome do lugar" className={campo} />
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)} maxLength={300} placeholder="Endereço (opcional)" aria-label="Endereço" className={campo} />
        {enviar.isError && <p className="text-vermelho">{erroDe(enviar.error, "A localização não saiu.")}</p>}
        <div className="flex justify-end">
          <button type="button" onClick={() => enviar.mutate()} disabled={!ponto || enviar.isPending} className="rounded-md bg-floresta px-4 py-1.5 font-medium text-white disabled:opacity-60">
            {enviar.isPending ? "Enviando…" : "Enviar"}
          </button>
        </div>
      </div>
    </Dialogo>
  );
}

/** O clipe: menu com fotos e documentos, contato, localização e enquete. */
export function MenuDeAnexar({ conversa, abrirArquivos }: { conversa: ConversaResumo; abrirArquivos: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [dialogo, setDialogo] = useState<"enquete" | "contato" | "localizacao" | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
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
  const itens: Array<{ rotulo: string; icone: typeof Plus; fazer: () => void }> = [
    { rotulo: "Fotos e documentos", icone: FileText, fazer: abrirArquivos },
    { rotulo: "Contato", icone: UserRound, fazer: () => setDialogo("contato") },
    { rotulo: "Localização", icone: MapPin, fazer: () => setDialogo("localizacao") },
    { rotulo: "Enquete", icone: ChartBar, fazer: () => setDialogo("enquete") },
  ];
  return (
    <div ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-haspopup="menu"
        aria-label="Anexar"
        title="Anexar (arquivos também podem ser colados ou arrastados para a conversa)"
        className="flex size-10 items-center justify-center rounded-md border border-linha hover:bg-superficie-2"
      >
        <Paperclip size={18} />
      </button>
      {aberto && (
        <ul role="menu" className="absolute bottom-12 left-0 z-30 w-56 rounded-lg border border-linha bg-superficie py-1 shadow-xl">
          {itens.map((i) => (
            <li key={i.rotulo} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAberto(false);
                  i.fazer();
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-superficie-2"
              >
                <i.icone size={18} aria-hidden className="text-floresta-texto" /> {i.rotulo}
              </button>
            </li>
          ))}
        </ul>
      )}
      {dialogo === "enquete" && <DialogoEnquete conversa={conversa} fechar={() => setDialogo(null)} />}
      {dialogo === "contato" && <DialogoContato conversa={conversa} fechar={() => setDialogo(null)} />}
      {dialogo === "localizacao" && <DialogoLocalizacao conversa={conversa} fechar={() => setDialogo(null)} />}
    </div>
  );
}
