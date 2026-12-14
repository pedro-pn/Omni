import { useQuery } from "@tanstack/react-query";
import { Building2, History, Target, Users } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { destinatariosSugeridos } from "../../lib/emails-fns.ts";
import { enderecosNoCampo, escolherNoCampo, juntarDestinatarios, sugerirDestinatarios, trechoNoCursor, type Destinatario } from "../../lib/destinatarios.ts";

/**
 * Sugestões para Para, Cc e Cco, como o Outlook: quem já recebeu e-mail da pessoa, os contatos da
 * missão (`daMissao`) e a lista de endereços da empresa. Lidas uma vez (10 min) e filtradas no
 * navegador a cada letra; sem elas (falha ou sem o módulo), o campo segue como texto livre.
 */
export function useDestinatarios(daMissao: string[]): Destinatario[] {
  const q = useQuery({ queryKey: ["emails", "destinatarios"], queryFn: () => destinatariosSugeridos(), staleTime: 10 * 60_000, retry: false });
  const chave = daMissao.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => juntarDestinatarios(q.data ?? { enviados: [], empresa: [] }, daMissao), [q.data, chave]);
}

const ICONE: Record<Destinatario["origem"], typeof History> = { enviado: History, missao: Target, empresa: Building2 };
const DICA: Record<Destinatario["origem"], string> = { enviado: "Você já mandou e-mail", missao: "Contato da missão", empresa: "Da empresa" };

/**
 * Campo de endereços separados por vírgula com a lista de sugestões do trecho que está sendo
 * digitado: ↑/↓ escolhem, Enter ou Tab põem o endereço no campo, Esc fecha.
 */
export function CampoDeDestinatarios({
  rotulo,
  valor,
  onMudar,
  destinatarios,
  obrigatorio = false,
  placeholder,
  className,
}: {
  rotulo: string;
  valor: string;
  onMudar: (v: string) => void;
  destinatarios: Destinatario[];
  obrigatorio?: boolean;
  placeholder?: string;
  className: string;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [trecho, setTrecho] = useState<{ inicio: number; fim: number; termo: string } | null>(null);
  const [destaque, setDestaque] = useState(0);
  const sugeridos = useMemo(
    () => (trecho?.termo ? sugerirDestinatarios(destinatarios, trecho.termo, enderecosNoCampo(valor, trecho)) : []),
    [destinatarios, trecho, valor],
  );
  const aberta = sugeridos.length > 0;
  const atual = Math.min(destaque, sugeridos.length - 1);
  const acompanhar = (el: HTMLInputElement) => {
    setTrecho(trechoNoCursor(el.value, el.selectionStart ?? el.value.length));
    setDestaque(0);
  };
  const escolher = (d: Destinatario) => {
    if (!trecho) return;
    const r = escolherNoCampo(valor, trecho, d.email);
    onMudar(r.valor);
    setTrecho(null);
    requestAnimationFrame(() => {
      campo.current?.focus();
      campo.current?.setSelectionRange(r.cursor, r.cursor);
    });
  };
  return (
    <div className="relative block text-sm">
      <label htmlFor={id} className="text-muted">
        {rotulo}
      </label>
      <input
        id={id}
        ref={campo}
        value={valor}
        onChange={(e) => {
          onMudar(e.target.value);
          acompanhar(e.target);
        }}
        onKeyDown={(e) => {
          if (!aberta) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setDestaque((atual + (e.key === "ArrowDown" ? 1 : sugeridos.length - 1)) % sugeridos.length);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            escolher(sugeridos[atual]!);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setTrecho(null);
          }
        }}
        onBlur={() => setTrecho(null)}
        required={obrigatorio}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={aberta}
        aria-controls={`${id}-lista`}
        aria-activedescendant={aberta ? `${id}-${atual}` : undefined}
        className={className}
      />
      {aberta && (
        <ul id={`${id}-lista`} role="listbox" aria-label={`Sugestões para ${rotulo}`} className="absolute inset-x-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-linha bg-superficie shadow-lg">
          {sugeridos.map((d, i) => {
            const Icone = d.grupo ? Users : ICONE[d.origem];
            return (
              <li
                key={d.email}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === atual}
                // mousedown, não click: o campo não perde o foco antes da escolha.
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(d);
                }}
                onMouseEnter={() => setDestaque(i)}
                className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 ${i === atual ? "bg-floresta-clara" : "hover:bg-superficie-2"}`}
              >
                <span title={d.grupo ? "Grupo da empresa" : DICA[d.origem]} className="shrink-0 text-floresta-texto">
                  <Icone size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${d.ativa ? "" : "text-muted"}`}>{d.nome ?? d.email}</span>
                  <span className="block truncate text-xs text-muted">
                    {d.nome ? d.email : ""}
                    {d.cargo ? `${d.nome ? " · " : ""}${d.cargo}` : ""}
                  </span>
                </span>
                {d.origem === "enviado" && <span className="shrink-0 text-[11px] text-muted">você já enviou</span>}
                {d.grupo && <span className="shrink-0 text-[11px] text-muted">grupo</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
