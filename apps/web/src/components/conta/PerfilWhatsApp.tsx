import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Camera, Lock, Trash2, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { fotoDoMeuPerfil, meuPerfilWhatsApp, minhaPrivacidade, mudarPrivacidade, salvarMeuPerfil, salvarPerfilComercial } from "../../lib/perfil-whatsapp-fns.ts";
import { Carregando } from "../comum/Carregando.tsx";
import { Catalogo, RespostasRapidas } from "../conversas/Comercial.tsx";
import { avisar, confirmar } from "../comum/Confirmacao.tsx";

/**
 * Meu perfil no WhatsApp, como no WhatsApp Web (30/11/2026): foto, nome e recado; na conta
 * comercial, a descrição, o endereço, o e-mail e os sites do perfil. Muda no WhatsApp de verdade
 * (todos os aparelhos), só com o envio real.
 */

const erroDe = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);
const campo = "w-full rounded-md border border-linha bg-superficie px-3 py-2 outline-none focus:border-floresta";

async function base64(f: File): Promise<string> {
  if (f.size > 5 * 1024 * 1024) throw new Error("Imagem de até 5 MB.");
  return new Promise((ok, falhou) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => falhou(new Error("Não foi possível ler a imagem."));
    r.readAsDataURL(f);
  });
}

export function PerfilWhatsApp() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["whatsapp", "meu-perfil"], queryFn: () => meuPerfilWhatsApp(), staleTime: 60_000 });
  const [nome, setNome] = useState("");
  const [recado, setRecado] = useState("");
  const [comercial, setComercial] = useState({ descricao: "", endereco: "", email: "", site1: "", site2: "" });
  useEffect(() => {
    if (!q.data) return;
    setNome(q.data.nome ?? "");
    setRecado(q.data.recado ?? "");
    const c = q.data.comercial;
    if (c) setComercial({ descricao: c.descricao ?? "", endereco: c.endereco ?? "", email: c.email ?? "", site1: c.sites[0] ?? "", site2: c.sites[1] ?? "" });
  }, [q.data]);
  const atualizar = () => void qc.invalidateQueries({ queryKey: ["whatsapp", "meu-perfil"] });
  const salvar = useMutation({
    mutationFn: () =>
      salvarMeuPerfil({ data: { ...(nome !== (q.data?.nome ?? "") ? { nome } : {}), ...(recado !== (q.data?.recado ?? "") ? { recado } : {}) } }),
    onSuccess: atualizar,
  });
  const foto = useMutation({ mutationFn: async (f: File | null) => fotoDoMeuPerfil({ data: { imagem: f ? await base64(f) : null } }), onSuccess: atualizar });
  const salvarComercial = useMutation({
    mutationFn: () =>
      salvarPerfilComercial({
        data: { descricao: comercial.descricao, endereco: comercial.endereco, email: comercial.email, sites: [comercial.site1, comercial.site2] },
      }),
    onSuccess: atualizar,
  });
  const arquivo = useRef<HTMLInputElement>(null);
  if (q.isPending) return <Carregando />;
  if (q.isError) return <p className="text-sm text-vermelho">{erroDe(q.error, "Não foi possível ler o seu perfil no WhatsApp.")}</p>;
  const p = q.data;
  const mudou = nome !== (p.nome ?? "") || recado !== (p.recado ?? "");
  return (
    <section id="perfil" aria-labelledby="titulo-perfil" className="space-y-4 rounded-lg border border-linha bg-superficie p-4">
      <h2 id="titulo-perfil" className="flex items-center gap-2 font-semibold">
        <UserRound size={18} aria-hidden /> Perfil no WhatsApp
      </h2>
      {!p.real && <p className="rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).</p>}
      <div className="flex items-center gap-4">
        <div className="relative">
          {p.foto ? (
            <img src={p.foto} alt="Sua foto no WhatsApp" className="size-24 rounded-full object-cover" />
          ) : (
            <span className="flex size-24 items-center justify-center rounded-full bg-floresta text-white">
              <UserRound size={40} aria-hidden />
            </span>
          )}
          {p.real && (
            <button
              type="button"
              onClick={() => arquivo.current?.click()}
              aria-label="Trocar a foto"
              className="absolute bottom-0 right-0 flex size-8 items-center justify-center rounded-full bg-floresta text-white shadow"
            >
              <Camera size={16} />
            </button>
          )}
          <input
            ref={arquivo}
            type="file"
            accept="image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) foto.mutate(f);
              e.target.value = "";
            }}
          />
        </div>
        <div className="space-y-1 text-sm">
          {p.real && p.foto && (
            <button type="button" onClick={async () => (await confirmar("Tirar a sua foto do WhatsApp?", { confirmar: "Tirar a foto", perigo: true })) && foto.mutate(null)} className="flex items-center gap-1 text-vermelho">
              <Trash2 size={14} aria-hidden /> Tirar a foto
            </button>
          )}
          {foto.isPending && <p className="text-muted">Trocando…</p>}
          {foto.isError && <p className="text-vermelho">{erroDe(foto.error, "Não foi possível trocar a foto.")}</p>}
          {foto.isSuccess && <p className="text-muted">Feito. Pode levar alguns minutos para aparecer.</p>}
        </div>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          salvar.mutate();
        }}
      >
        <label className="block text-sm">
          <span className="text-muted">Nome</span>
          <input value={nome} maxLength={25} disabled={!p.real} onChange={(e) => setNome(e.target.value)} className={`mt-1 ${campo}`} />
          <span className="text-xs text-muted">Este não é o seu nome de usuário. Ele aparece para quem não tem você na agenda.</span>
        </label>
        <label className="block text-sm">
          <span className="text-muted">Recado</span>
          <input value={recado} maxLength={139} disabled={!p.real} onChange={(e) => setRecado(e.target.value)} className={`mt-1 ${campo}`} />
        </label>
        {p.real && (
          <button type="submit" disabled={!mudou || salvar.isPending} className="rounded-md bg-floresta px-3 py-1.5 font-medium text-white disabled:opacity-60">
            {salvar.isPending ? "Salvando…" : "Salvar"}
          </button>
        )}
        {salvar.isError && <p role="alert" className="text-sm text-vermelho">{erroDe(salvar.error, "Não foi possível salvar.")}</p>}
        {salvar.isSuccess && !mudou && <p className="text-sm text-muted">Salvo no WhatsApp.</p>}
      </form>
      {p.comercial && (
        <form
          className="space-y-3 border-t border-linha pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvarComercial.mutate();
          }}
        >
          <h3 className="flex items-center gap-2 font-medium">
            <Briefcase size={16} aria-hidden /> Perfil comercial{p.comercial.categoria ? ` · ${p.comercial.categoria}` : ""}
          </h3>
          <label className="block text-sm">
            <span className="text-muted">Descrição da empresa</span>
            <textarea
              value={comercial.descricao}
              maxLength={512}
              rows={3}
              disabled={!p.real}
              onChange={(e) => setComercial((c) => ({ ...c, descricao: e.target.value }))}
              className={`mt-1 ${campo}`}
            />
          </label>
          <label className="block text-sm">
            <span className="text-muted">Endereço</span>
            <input value={comercial.endereco} maxLength={256} disabled={!p.real} onChange={(e) => setComercial((c) => ({ ...c, endereco: e.target.value }))} className={`mt-1 ${campo}`} />
          </label>
          <label className="block text-sm">
            <span className="text-muted">E-mail</span>
            <input type="email" value={comercial.email} maxLength={128} disabled={!p.real} onChange={(e) => setComercial((c) => ({ ...c, email: e.target.value }))} className={`mt-1 ${campo}`} />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["site1", "site2"] as const).map((k, i) => (
              <label key={k} className="block text-sm">
                <span className="text-muted">Site {i + 1}</span>
                <input
                  type="url"
                  value={comercial[k]}
                  maxLength={256}
                  placeholder="https://"
                  disabled={!p.real}
                  onChange={(e) => setComercial((c) => ({ ...c, [k]: e.target.value }))}
                  className={`mt-1 ${campo}`}
                />
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">O WhatsApp só grava os campos preenchidos: para apagar um campo, use o celular.</p>
          {p.real && (
            <button type="submit" disabled={salvarComercial.isPending} className="rounded-md bg-floresta px-3 py-1.5 font-medium text-white disabled:opacity-60">
              {salvarComercial.isPending ? "Salvando…" : "Salvar perfil comercial"}
            </button>
          )}
          {salvarComercial.isError && <p role="alert" className="text-sm text-vermelho">{erroDe(salvarComercial.error, "Não foi possível salvar.")}</p>}
          {salvarComercial.isSuccess && <p className="text-sm text-muted">Salvo no WhatsApp.</p>}
        </form>
      )}
      {p.comercial && (
        <>
          <RespostasRapidas />
          <details className="rounded-lg border border-linha p-3">
            <summary className="cursor-pointer font-medium">Meu catálogo</summary>
            <div className="mt-3">
              <Catalogo />
            </div>
          </details>
        </>
      )}
    </section>
  );
}

const OPCOES_PRIVACIDADE: Array<{ campo: "last" | "online" | "profile" | "status" | "groupadd"; rotulo: string; opcoes: Array<[string, string]> }> = [
  { campo: "last", rotulo: "Visto por último", opcoes: [["all", "Todos"], ["contacts", "Meus contatos"], ["none", "Ninguém"]] },
  { campo: "online", rotulo: "Quem pode ver quando estou online", opcoes: [["all", "Todos"], ["match_last_seen", "Igual ao visto por último"]] },
  { campo: "profile", rotulo: "Foto do perfil", opcoes: [["all", "Todos"], ["contacts", "Meus contatos"], ["none", "Ninguém"]] },
  { campo: "status", rotulo: "Recado", opcoes: [["all", "Todos"], ["contacts", "Meus contatos"], ["none", "Ninguém"]] },
  { campo: "groupadd", rotulo: "Quem pode me adicionar a grupos", opcoes: [["all", "Todos"], ["contacts", "Meus contatos"]] },
];

/**
 * Privacidade, como em Configurações → Privacidade do WhatsApp Web (30/11/2026): vale na conta (todos
 * os aparelhos); mudar só com o envio real. "Meus contatos, exceto…" aparece se estiver assim no
 * celular, mas a lista de exceções só muda pelo celular.
 */
export function PrivacidadeWhatsApp() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["whatsapp", "privacidade"], queryFn: () => minhaPrivacidade(), staleTime: 60_000 });
  const mudar = useMutation({
    mutationFn: (v: { campo: (typeof OPCOES_PRIVACIDADE)[number]["campo"] | "readreceipts"; valor: string } | { campo: "temporarias"; valor: 0 | 86400 | 604800 | 7776000 }) =>
      mudarPrivacidade({ data: v }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["whatsapp", "privacidade"] }),
  });
  if (q.isPending) return <Carregando />;
  if (q.isError) return <p className="text-sm text-vermelho">{erroDe(q.error, "Não foi possível ler a privacidade.")}</p>;
  const { privacidade: p, real } = q.data;
  if (!p) return null;
  return (
    <section id="privacidade" aria-labelledby="titulo-privacidade" className="space-y-4 rounded-lg border border-linha bg-superficie p-4">
      <h2 id="titulo-privacidade" className="flex items-center gap-2 font-semibold">
        <Lock size={18} aria-hidden /> Privacidade
      </h2>
      {!real && <p className="rounded-md bg-amber-100 px-3 py-2 text-xs text-amber-950">Neste ambiente as mudanças não vão ao WhatsApp (modo de ensaio).</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {OPCOES_PRIVACIDADE.map((o) => (
          <label key={o.campo} className="block text-sm">
            <span className="text-muted">{o.rotulo}</span>
            <select
              value={p[o.campo] ?? ""}
              disabled={!real || mudar.isPending}
              onChange={(e) => mudar.mutate({ campo: o.campo, valor: e.target.value })}
              className={`mt-1 ${campo}`}
            >
              {!p[o.campo] && <option value="">—</option>}
              {p[o.campo] === "contact_blacklist" && (
                <option value="contact_blacklist" disabled>
                  Meus contatos, exceto… (muda no celular)
                </option>
              )}
              {o.opcoes.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="block text-sm">
          <span className="text-muted">Mensagens temporárias nas conversas novas</span>
          <select
            defaultValue=""
            disabled={!real || mudar.isPending}
            onChange={(e) => e.target.value && mudar.mutate({ campo: "temporarias", valor: Number(e.target.value) as 0 | 86400 | 604800 | 7776000 })}
            className={`mt-1 ${campo}`}
          >
            <option value="">Escolha para mudar…</option>
            <option value="86400">24 horas</option>
            <option value="604800">7 dias</option>
            <option value="7776000">90 dias</option>
            <option value="0">Desativadas</option>
          </select>
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={p.readreceipts !== "none"}
          disabled={!real || mudar.isPending}
          onChange={(e) => mudar.mutate({ campo: "readreceipts", valor: e.target.checked ? "all" : "none" })}
          className="mt-1 accent-floresta"
        />
        <span>
          Confirmações de leitura
          <span className="block text-xs text-muted">Desligada, você não envia nem recebe os ✓✓ azuis (nos grupos, sempre valem).</span>
        </span>
      </label>
      {mudar.isError && <p role="alert" className="text-sm text-vermelho">{erroDe(mudar.error, "Não foi possível mudar.")}</p>}
      {mudar.isSuccess && <p className="text-sm text-muted">Salvo no WhatsApp.</p>}
    </section>
  );
}
