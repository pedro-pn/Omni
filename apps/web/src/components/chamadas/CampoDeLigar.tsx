import { formatarTelefone } from "@omni/core";
import { useQuery } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { useMemo, useState } from "react";

import { contatosParaLigar } from "../../lib/chamadas-fns.ts";
import { buscarParaLigar, numeroParaLigar, type ContatoParaLigar } from "../../lib/ligar-busca.ts";
import { Avatar, fotoDoContato } from "../conversas/Avatar.tsx";

const campo = "w-full rounded-md border border-linha bg-superficie px-3 py-2 text-sm";
const botaoVerde = "inline-flex items-center gap-1.5 rounded-md bg-floresta px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40";

const mostrarTelefone = (t: string) => formatarTelefone(t) ?? `+${t}`;

/**
 * Campo de ligar em Chamadas (03/12/2026): acha o contato pelo nome ou por parte do número, nas
 * conversas e na agenda do celular, como a busca do WhatsApp; aceita também o número digitado.
 * Escolher na lista preenche o campo; Ligar (ou Enter de novo) chama.
 */
export function CampoDeLigar({ numberId, desabilitado, aoLigar }: { numberId: string; desabilitado: boolean; aoLigar: (telefone: string, nome: string | null) => void }) {
  const [termo, setTermo] = useState("");
  const [escolhido, setEscolhido] = useState<ContatoParaLigar | null>(null);
  const [foco, setFoco] = useState(false);
  const [ativo, setAtivo] = useState(-1);
  const [aviso, setAviso] = useState("");
  const contatos = useQuery({
    queryKey: ["chamadas", "contatos", numberId],
    queryFn: () => contatosParaLigar({ data: { numberId } }),
    enabled: Boolean(numberId) && (foco || termo.length > 0),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const lista = contatos.data ?? [];
  const sugestoes = useMemo(() => (escolhido ? [] : buscarParaLigar(lista, termo)), [lista, termo, escolhido]);
  const digitado = escolhido ? null : numeroParaLigar(termo, lista);
  // O número digitado que não é de nenhum contato da lista vira a última opção.
  const opcoes: ContatoParaLigar[] = useMemo(
    () => (digitado && !sugestoes.some((c) => c.telefone === digitado) ? [...sugestoes, { telefone: digitado, nome: null, conversa: false, recente: null }] : sugestoes),
    [sugestoes, digitado],
  );
  const aberta = foco && opcoes.length > 0;

  const escolher = (c: ContatoParaLigar) => {
    setEscolhido(c);
    setTermo(c.nome ?? mostrarTelefone(c.telefone));
    setAtivo(-1);
    setAviso("");
  };
  const ligar = () => {
    if (desabilitado) return;
    const destino = escolhido ?? (digitado ? (lista.find((c) => c.telefone === digitado) ?? { telefone: digitado, nome: null, conversa: false, recente: null }) : null);
    if (!destino) {
      setAviso(sugestoes.length ? "Escolha um contato da lista." : "Nenhum contato com esse nome. Digite o número com DDD.");
      return;
    }
    setAviso("");
    aoLigar(destino.telefone, destino.nome);
  };

  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (aberta && ativo >= 0 && opcoes[ativo]) escolher(opcoes[ativo]);
        else ligar();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <input
            className={campo}
            role="combobox"
            aria-label="Contato ou número para ligar"
            aria-autocomplete="list"
            aria-expanded={aberta}
            aria-controls="omni-ligar-sugestoes"
            aria-activedescendant={aberta && ativo >= 0 ? `omni-ligar-${ativo}` : undefined}
            autoComplete="off"
            placeholder="Nome do contato ou DDI + DDD + número"
            value={termo}
            onFocus={() => setFoco(true)}
            onBlur={() => setFoco(false)}
            onChange={(e) => {
              setFoco(true);
              setTermo(e.target.value);
              setEscolhido(null);
              setAviso("");
              // Com letras, o primeiro da lista já fica marcado (Enter escolhe); com número, Enter liga.
              setAtivo(/\p{L}/u.test(e.target.value) ? 0 : -1);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && opcoes.length) {
                e.preventDefault();
                setFoco(true);
                setAtivo((i) => (i + 1) % opcoes.length);
              } else if (e.key === "ArrowUp" && opcoes.length) {
                e.preventDefault();
                setAtivo((i) => (i <= 0 ? opcoes.length - 1 : i - 1));
              } else if (e.key === "Escape" && aberta) {
                e.preventDefault();
                setAtivo(-1);
                setFoco(false);
              }
            }}
          />
          {aberta && (
            <ul id="omni-ligar-sugestoes" role="listbox" aria-label="Contatos" className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-md border border-linha bg-superficie py-1 shadow-lg">
              {opcoes.map((c, i) => (
                <li
                  key={c.telefone}
                  id={`omni-ligar-${i}`}
                  role="option"
                  aria-selected={i === ativo}
                  className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === ativo ? "bg-superficie-2" : "hover:bg-superficie-2"}`}
                  // mousedown: escolhe antes de o campo perder o foco (que fecharia a lista).
                  onMouseDown={(e) => {
                    e.preventDefault();
                    escolher(c);
                  }}
                  onMouseEnter={() => setAtivo(i)}
                >
                  {c.nome ? (
                    <Avatar src={fotoDoContato(numberId, c.telefone)} nome={c.nome} tamanho="size-8" />
                  ) : (
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-superficie-2 text-muted">
                      <Phone size={16} aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.nome ?? `Ligar para ${mostrarTelefone(c.telefone)}`}</span>
                    {c.nome && (
                      <span className="block truncate text-xs text-muted">
                        {mostrarTelefone(c.telefone)}
                        {c.conversa ? "" : " · agenda"}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" className={botaoVerde} disabled={desabilitado}>
          <Phone size={16} /> Ligar
        </button>
      </div>
      {escolhido?.nome && <p className="text-xs text-muted">{mostrarTelefone(escolhido.telefone)}</p>}
      {aviso && (
        <p role="alert" className="text-xs text-vermelho">
          {aviso}
        </p>
      )}
    </form>
  );
}
