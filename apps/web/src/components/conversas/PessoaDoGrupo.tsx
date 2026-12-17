import { formatarTelefone } from "@omni/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle, UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";

import { telefoneDoJid } from "../../lib/nomes-whatsapp.ts";
import { abrirConversaNova } from "../../lib/whatsapp-aparelho-fns.ts";
import { dadosDaPessoaDoGrupo } from "../../lib/whatsapp-grupos-fns.ts";
import { DialogoContato } from "./AcoesDaMensagem.tsx";
import { FotoDoAutor } from "./AutorDoGrupo.tsx";
import { DadosComerciais } from "./DadosDaConversa.tsx";

/** Quem escreveu no grupo, como a conversa já mostra (o painel abre com isto e completa pelo servidor). */
export type PessoaDoGrupo = {
  chatId: string;
  jid: string;
  nome: string | null;
  perfil: string | null;
  /** Número do grupo (a agenda em que a pessoa é salva). */
  numberId: string;
  /** Meu número em que abre a conversa com ela; sem ele, não há o botão Conversar. */
  numeroParaConversar: string | null;
};

/**
 * Dados de quem escreveu no grupo (17/12/2026), ao lado, como no WhatsApp Web: abre ao tocar no nome ou na
 * foto da pessoa na conversa. Foto, nome, telefone, recado, dados comerciais, Conversar e Adicionar contato.
 */
export function PainelDaPessoa({ pessoa, onFechar }: { pessoa: PessoaDoGrupo; onFechar: () => void }) {
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      // Com um diálogo aberto por cima (Adicionar contato), o Esc é dele.
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) onFechar();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);
  const q = useQuery({
    queryKey: ["whatsapp", "pessoa-do-grupo", pessoa.chatId, pessoa.jid],
    queryFn: () => dadosDaPessoaDoGrupo({ data: { chatId: pessoa.chatId, jid: pessoa.jid } }),
    staleTime: 5 * 60_000,
  });
  const telefone = q.data?.telefone ?? telefoneDoJid(pessoa.jid);
  const nome = q.data?.nome ?? pessoa.nome ?? formatarTelefone(telefone) ?? "Participante";
  const perfil = q.data ? q.data.perfil : pessoa.perfil;
  const numeroFormatado = formatarTelefone(telefone);
  const conversar = useMutation({
    // Com o "+": o número já tem o DDI (sem ele, o de outro país viraria DDD do Brasil).
    mutationFn: () => abrirConversaNova({ data: { numberId: pessoa.numeroParaConversar!, telefone: `+${telefone}`, nome: null } }),
    onSuccess: (r) => window.dispatchEvent(new CustomEvent("omni:abrir-conversa", { detail: r.chatId })),
  });
  return (
    <div className="flex h-full min-h-0 flex-col bg-fundo">
      <header className="flex items-center gap-3 border-b border-linha bg-superficie px-4 py-3">
        <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-md p-1.5 hover:bg-superficie-2">
          <X size={20} />
        </button>
        <h2 className="font-semibold">Dados do contato</h2>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-6">
        <section className="flex flex-col items-center gap-2 bg-superficie px-4 py-6 text-center">
          <FotoDoAutor chatId={pessoa.chatId} autorId={pessoa.jid} nome={nome} tamanho="size-32 text-4xl" />
          <h3 className="max-w-full break-words text-lg font-semibold">{nome}</h3>
          {perfil && <p className="max-w-full break-words text-sm text-muted">~ {perfil}</p>}
          {numeroFormatado && numeroFormatado !== nome && <p className="text-sm text-muted">{numeroFormatado}</p>}
          {!telefone && !q.isError && <p className="text-sm text-muted">{q.isPending ? "Buscando o telefone…" : "O WhatsApp não informou o telefone desta pessoa."}</p>}
          {telefone && (pessoa.numeroParaConversar || q.data?.podeSalvar) && (
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {pessoa.numeroParaConversar && (
                <button
                  type="button"
                  onClick={() => conversar.mutate()}
                  disabled={conversar.isPending}
                  className="flex items-center gap-1.5 rounded-md bg-floresta px-3 py-1.5 text-sm font-medium text-white hover:bg-floresta-escura disabled:opacity-60"
                >
                  <MessageCircle size={16} aria-hidden /> {conversar.isPending ? "Abrindo…" : "Conversar"}
                </button>
              )}
              {q.data?.podeSalvar && (
                <button type="button" onClick={() => setSalvando(true)} className="flex items-center gap-1.5 rounded-md border border-linha px-3 py-1.5 text-sm font-medium hover:bg-superficie-2">
                  <UserPlus size={16} aria-hidden /> Adicionar contato
                </button>
              )}
            </div>
          )}
          {conversar.isError && (
            <p role="alert" className="text-xs text-vermelho">
              {conversar.error instanceof Error && conversar.error.message ? conversar.error.message : "Não deu para abrir a conversa. Tente de novo."}
            </p>
          )}
          {aviso && (
            <p role="status" className="text-xs text-floresta-texto">
              {aviso}
            </p>
          )}
        </section>
        {q.isError && (
          <p role="alert" className="bg-superficie px-4 py-3 text-sm text-vermelho">
            {q.error instanceof Error && q.error.message ? q.error.message : "Não foi possível carregar os dados."}
          </p>
        )}
        <DadosComerciais perfil={q.data} />
      </div>
      {salvando && telefone && <DialogoContato numberId={pessoa.numberId} telefone={telefone} sugestao={perfil ?? ""} fechar={() => setSalvando(false)} aoSalvar={setAviso} />}
    </div>
  );
}
