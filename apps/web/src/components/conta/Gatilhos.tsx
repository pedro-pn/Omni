import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_CONVERSAS_DO_GATILHO, MAX_GATILHOS, separarChaveDoEndereco } from "@omni/core";
import { Plus, Webhook, X } from "lucide-react";
import { useState } from "react";

import { listarConversas, type ConversaResumo } from "../../lib/conversas-fns.ts";
import { excluirGatilho, listarGatilhos, salvarGatilho, testarGatilho, type Gatilho } from "../../lib/gatilhos-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { avisar, confirmar } from "../comum/Confirmacao.tsx";
import { EscolherConversas } from "../conversas/EscolherConversas.tsx";

/** API e automações → Gatilhos do WhatsApp (0128): mensagem nova numa conversa escolhida chama o robô (Grok Bot ou OpenBot). */

const data = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const erroDe = (e: unknown) => (e instanceof Error && e.message ? e.message : "Não foi possível concluir. Tente de novo.");
const campo = "w-full rounded-md border border-linha bg-superficie px-2 py-1.5";
const secundario = "rounded-md border border-linha px-3 py-1 hover:bg-superficie-2 disabled:opacity-60";

type Rascunho = { id?: string; nome: string; url: string; chave: string; incluirMinhas: boolean; ativo: boolean; conversas: string[] };
const comoRascunho = (g: Gatilho): Rascunho => ({ id: g.id, nome: g.nome, url: g.url, chave: "", incluirMinhas: g.incluirMinhas, ativo: g.ativo, conversas: g.conversas });

export function Gatilhos() {
  const qc = useQueryClient();
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const gatilhos = useQuery({ queryKey: ["gatilhos"], queryFn: () => listarGatilhos() });
  const conversas = useQuery({ queryKey: ["whatsapp", "conversas"], queryFn: () => listarConversas() });
  const reler = () => void qc.invalidateQueries({ queryKey: ["gatilhos"] });
  const ligar = useMutation({ mutationFn: (g: Gatilho) => salvarGatilho({ data: { ...comoRascunho(g), ativo: !g.ativo } }), onSuccess: reler, onError: (e) => void avisar(erroDe(e)) });
  const excluir = useMutation({ mutationFn: (id: string) => excluirGatilho({ data: { id } }), onSuccess: reler, onError: (e) => void avisar(erroDe(e)) });
  const testar = useMutation({
    mutationFn: (id: string) => testarGatilho({ data: { id } }),
    onSuccess: (r) => {
      reler();
      void avisar(r.enviado ? `O ${r.robo} aceitou o teste. Confira na conversa do robô se a rotina começou.` : "Este Omni está em ensaio: o gatilho está certo, mas o aviso não saiu.");
    },
    onError: (e) => void avisar(erroDe(e)),
  });
  const nomeDe = (id: string) => conversas.data?.find((c) => c.id === id)?.nome ?? (conversas.isLoading ? "…" : "Conversa");
  const lista = gatilhos.data ?? [];

  return (
    <section className="rounded-lg border border-linha bg-superficie p-4" aria-labelledby="titulo-gatilhos">
      <h2 id="titulo-gatilhos" className="flex items-center gap-2 font-semibold">
        <Webhook size={18} aria-hidden /> Gatilhos do WhatsApp
      </h2>
      <p className="mt-1 text-sm text-muted">
        Quando chega mensagem nas conversas que você escolher, o Omni chama a sua rotina do Grok Bot ou do OpenBot. As mensagens seguidas viram um aviso só, em até 2 minutos. O aviso leva o link da
        conversa, sem o texto, o nome nem o telefone.
      </p>
      {gatilhos.isLoading && <Carregando className="mt-2" />}
      {gatilhos.isError && (
        <p role="alert" className="mt-2 text-sm text-vermelho">
          {erroDe(gatilhos.error)}
        </p>
      )}
      <ul className="mt-2 divide-y divide-linha text-sm">
        {lista.map((g) =>
          editando?.id === g.id ? (
            <li key={g.id} className="py-3">
              <Formulario inicial={editando} conversas={conversas.data ?? []} nomeDe={nomeDe} fechar={() => setEditando(null)} salvo={reler} />
            </li>
          ) : (
            <li key={g.id} className="grid gap-2 py-3">
              <div>
                <p className="font-medium">
                  {g.nome} <span className={`font-normal ${g.ativo ? "text-floresta-texto" : "text-muted"}`}>· {g.ativo ? "ligado" : "desligado"}</span>
                </p>
                <p className="text-muted">{g.conversas.map(nomeDe).join(", ") || "Nenhuma conversa escolhida"}</p>
                <p className="text-xs text-muted">Último aviso: {g.avisadoEm ? data(g.avisadoEm) : "nenhum ainda"}</p>
                {g.erro && (
                  <p role="alert" className="text-vermelho">
                    {g.erro}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secundario} onClick={() => setEditando(comoRascunho(g))}>
                  Editar
                </button>
                <button type="button" className={secundario} disabled={testar.isPending} onClick={() => testar.mutate(g.id)}>
                  {testar.isPending && testar.variables === g.id ? "Testando…" : "Testar"}
                </button>
                <button type="button" className={secundario} disabled={ligar.isPending || !g.conversas.length} onClick={() => ligar.mutate(g)}>
                  {g.ativo ? "Desligar" : "Ligar"}
                </button>
                <button
                  type="button"
                  className={`${secundario} text-vermelho`}
                  disabled={excluir.isPending}
                  onClick={() => void confirmar(`Excluir o gatilho "${g.nome}"?`, { detalhe: "O robô deixa de ser avisado destas conversas.", confirmar: "Excluir", perigo: true }).then((ok) => ok && excluir.mutate(g.id))}
                >
                  Excluir
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      {editando && !editando.id ? (
        <Formulario inicial={editando} conversas={conversas.data ?? []} nomeDe={nomeDe} fechar={() => setEditando(null)} salvo={reler} />
      ) : (
        gatilhos.data &&
        lista.length < MAX_GATILHOS && (
          <button
            type="button"
            onClick={() => setEditando({ nome: "", url: "", chave: "", incluirMinhas: false, ativo: true, conversas: [] })}
            className="mt-2 flex items-center gap-1.5 rounded-md bg-floresta px-4 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura"
          >
            <Plus size={16} aria-hidden /> Novo gatilho
          </button>
        )
      )}
    </section>
  );
}

function Formulario({ inicial, conversas, nomeDe, fechar, salvo }: { inicial: Rascunho; conversas: ConversaResumo[]; nomeDe: (id: string) => string; fechar: () => void; salvo: () => void }) {
  const [r, setR] = useState(inicial);
  const [escolhendo, setEscolhendo] = useState(false);
  const mudar = (v: Partial<Rascunho>) => setR((x) => ({ ...x, ...v }));
  // A URL do OpenBot traz a chave no fim: vai para o campo dela, que não fica à vista.
  const mudarUrl = (texto: string) => {
    const { url, chave } = separarChaveDoEndereco(texto);
    mudar(chave ? { url, chave } : { url });
  };
  const salvar = useMutation({
    mutationFn: () => salvarGatilho({ data: r }),
    onSuccess: () => {
      salvo();
      fechar();
    },
  });
  return (
    <>
      <form
        className="mt-3 grid gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          salvar.mutate();
        }}
      >
        <label className="grid gap-1">
          Nome
          <input value={r.nome} onChange={(e) => mudar({ nome: e.target.value })} required minLength={2} maxLength={60} placeholder="Ex.: Robô dos grupos de obra" className={campo} />
        </label>
        <label className="grid gap-1">
          URL do webhook
          <input value={r.url} onChange={(e) => mudarUrl(e.target.value)} required type="url" inputMode="url" autoComplete="off" placeholder="https://…" className={campo} />
          <span className="text-xs text-muted">
            No Grok Bot, copie a URL e a chave da rotina. No OpenBot, gere o segredo da rotina, toque em “O remetente não consegue assinar?” (“Sender cannot sign?”) e cole aqui a URL com segredo: a chave vem junto.
          </span>
        </label>
        <label className="grid gap-1">
          Chave do webhook
          <input
            value={r.chave}
            onChange={(e) => mudar({ chave: e.target.value })}
            required={!r.id}
            type="password"
            autoComplete="new-password"
            placeholder={r.id ? "Em branco, mantém a chave atual" : "Copie na rotina do robô"}
            className={campo}
          />
        </label>
        <div className="grid gap-1">
          <span>Conversas que chamam o robô</span>
          <ul className="flex flex-wrap gap-2">
            {r.conversas.map((id) => (
              <li key={id} className="flex max-w-full items-center gap-1 rounded-full bg-floresta-clara py-1 pl-3 pr-1 text-floresta-texto">
                <span className="truncate">{nomeDe(id)}</span>
                <button type="button" aria-label={`Tirar ${nomeDe(id)}`} onClick={() => mudar({ conversas: r.conversas.filter((x) => x !== id) })} className="rounded-full p-1 hover:bg-superficie-2">
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
            {r.conversas.length < MAX_CONVERSAS_DO_GATILHO && (
              <li>
                <button type="button" onClick={() => setEscolhendo(true)} className="flex items-center gap-1 rounded-full border border-linha px-3 py-1 hover:bg-superficie-2">
                  <Plus size={14} aria-hidden /> Escolher conversas
                </button>
              </li>
            )}
          </ul>
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={r.incluirMinhas} onChange={(e) => mudar({ incluirMinhas: e.target.checked })} className="mt-1" />
          <span>
            Avisar também das mensagens que eu mando pelo celular
            <span className="block text-xs text-muted">O que sai pelo Omni nunca avisa: é por aqui que o robô escreve, e ele chamaria a si mesmo.</span>
          </span>
        </label>
        {salvar.isError && (
          <p role="alert" className="text-vermelho">
            {erroDe(salvar.error)}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" disabled={salvar.isPending || !r.conversas.length} className="rounded-md bg-floresta px-4 py-1.5 font-medium text-white hover:bg-floresta-escura disabled:opacity-60">
            {salvar.isPending ? "Salvando…" : "Salvar gatilho"}
          </button>
          <button type="button" onClick={fechar} className={secundario}>
            Cancelar
          </button>
        </div>
      </form>
      {escolhendo && (
        <EscolherConversas
          titulo="Conversas que chamam o robô"
          conversas={conversas}
          excluir={r.conversas}
          maximo={MAX_CONVERSAS_DO_GATILHO - r.conversas.length}
          botao={{ rotulo: "Adicionar", ocupado: "Adicionando…", icone: Plus }}
          ocupado={false}
          erro={null}
          onEnviar={(ids) => {
            mudar({ conversas: [...r.conversas, ...ids] });
            setEscolhendo(false);
          }}
          fechar={() => setEscolhendo(false)}
        />
      )}
    </>
  );
}
