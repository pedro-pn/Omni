import { formatarTelefone } from "@omni/core";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { previaDeLink } from "../../lib/conversas-fns.ts";
import { useJaApareceu } from "../../lib/ja-apareceu.ts";
import { pedacosDoTexto } from "../../lib/links.ts";
import type { Mencao } from "../../lib/nomes-whatsapp.ts";
import { filaComRitmo, Ritmo } from "../../lib/ritmo.ts";
import { TextoFormatado, TextoLongo, type TrechoComToque } from "../comum/TextoFormatado.tsx";

/**
 * Links nas mensagens do WhatsApp: clicáveis (abrem em outra aba) e, o primeiro, com prévia, como no
 * WhatsApp Web — também o domínio sozinho, sem https:// nem www. (regras em lib/links.ts). Telefones
 * escritos de qualquer jeito também (09/12/2026; telefonesEscritos em @omni/core): o toque abre a
 * conversa com o número, se ele tiver WhatsApp.
 */
export { primeiroLink } from "../../lib/links.ts";

const MENCAO = /@(\d{5,20})\b/g;

/** O texto em pedaços: texto puro e marcações conhecidas ("@<chave>" de uma das menções). */
export function pedacosComMencoes(texto: string, mencoes: Mencao[] | undefined): Array<string | Mencao> {
  if (!mencoes?.length) return [texto];
  const porChave = new Map(mencoes.map((m) => [m.chave, m]));
  const r: Array<string | Mencao> = [];
  let ultimo = 0;
  for (const x of texto.matchAll(MENCAO)) {
    const m = porChave.get(x[1]!);
    if (!m) continue;
    if (x.index > ultimo) r.push(texto.slice(ultimo, x.index));
    r.push(m);
    ultimo = x.index + x[0].length;
  }
  if (ultimo < texto.length) r.push(texto.slice(ultimo));
  return r;
}

/**
 * O texto de uma mensagem como no WhatsApp: a formatação (TextoFormatado), com as marcações, os links e
 * os telefones no lugar deles, e "Ler mais" no texto comprido.
 */
export function TextoComLinks({
  texto,
  deMim,
  mencoes,
  onMencao,
  onTelefone,
  dddPadrao,
}: {
  texto: string;
  deMim: boolean;
  mencoes?: Mencao[];
  /** Clique numa marcação com telefone: abrir a conversa com a pessoa. */
  onMencao?: (m: Mencao) => void;
  /** Clique num telefone escrito no texto (dígitos com DDI): abrir a conversa com ele. Sem isto, o número fica como texto. */
  onTelefone?: (telefone: string) => Promise<void>;
  /** DDD de quem escreveu, para o número escrito sem DDD. */
  dddPadrao?: string | null;
}) {
  const cor = deMim ? "text-white" : "text-azul";
  const comToque: TrechoComToque[] = [];
  let pos = 0;
  for (const p of pedacosComMencoes(texto, mencoes)) {
    if (typeof p !== "string") {
      const fim = pos + 1 + p.chave.length;
      comToque.push({ inicio: pos, fim, desenhar: () => <MencaoNoTexto m={p} cor={cor} onMencao={onMencao} /> });
      pos = fim;
      continue;
    }
    for (const x of pedacosDoTexto(p, { dddPadrao })) {
      const fim = pos + x.texto.length;
      if (x.telefone && onTelefone) {
        comToque.push({ inicio: pos, fim, desenhar: () => <TelefoneNoTexto texto={x.texto} telefone={x.telefone!} deMim={deMim} onAbrir={onTelefone} /> });
      } else if (x.href) {
        comToque.push({
          inicio: pos,
          fim,
          desenhar: () => (
            <a href={x.href} target="_blank" rel="noopener noreferrer nofollow" className={`break-all underline underline-offset-2 ${cor}`}>
              {x.texto}
            </a>
          ),
        });
      }
      pos = fim;
    }
  }
  return (
    <TextoLongo texto={texto} deMim={deMim}>
      <TextoFormatado texto={texto} deMim={deMim} comToque={comToque} />
    </TextoLongo>
  );
}

function MencaoNoTexto({ m, cor, onMencao }: { m: Mencao; cor: string; onMencao?: (m: Mencao) => void }) {
  if (!m.telefone || !onMencao) return <span className={`font-semibold ${cor}`}>@{m.nome}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onMencao(m);
      }}
      title={`Conversar com ${m.nome}`}
      className={`font-semibold hover:underline ${cor}`}
    >
      @{m.nome}
    </button>
  );
}

/** Telefone no texto: o toque confere no WhatsApp e abre a conversa (ou avisa que o número não tem WhatsApp). */
function TelefoneNoTexto({ texto, telefone, deMim, onAbrir }: { texto: string; telefone: string; deMim: boolean; onAbrir: (telefone: string) => Promise<void> }) {
  const [abrindo, setAbrindo] = useState(false);
  return (
    <button
      type="button"
      // Dentro do parágrafo, como o link: quebra junto com o texto e não vira um bloco.
      className={`inline cursor-pointer break-all text-left underline underline-offset-2 ${deMim ? "text-white" : "text-azul"} ${abrindo ? "cursor-wait opacity-60" : ""}`}
      title={`Conversar com ${formatarTelefone(telefone) ?? `+${telefone}`} no WhatsApp`}
      aria-busy={abrindo || undefined}
      disabled={abrindo}
      onClick={(e) => {
        // Não seleciona a mensagem nem abre o menu dela.
        e.stopPropagation();
        setAbrindo(true);
        void onAbrir(telefone).finally(() => setAbrindo(false));
      }}
    >
      {texto}
    </button>
  );
}

/**
 * A prévia só é buscada quando a mensagem aparece na tela, numa fila de 3 por vez e no ritmo de até
 * 15 de uma vez e 40 por minuto (03/12/2026): o servidor aceita 60 por minuto (`link-previa` em
 * packages/core/src/limites.ts) e uma conversa cheia de links abria todas de uma vez e batia nele.
 */
const naFila = filaComRitmo(new Ritmo(15, 40), 3);

export function PreviaDoLink({ url, deMim }: { url: string; deMim: boolean }) {
  const marca = useRef<HTMLSpanElement>(null);
  const apareceu = useJaApareceu(marca);
  const q = useQuery({
    queryKey: ["whatsapp", "link-previa", url],
    queryFn: ({ signal }) => naFila(() => previaDeLink({ data: { url } }), signal),
    enabled: apareceu,
    staleTime: Infinity,
    gcTime: 3600_000,
    retry: false,
  });
  const p = q.data;
  if (!p) return <span ref={marca} aria-hidden className="block" />;
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={`mb-1 block overflow-hidden rounded-md ${deMim ? "bg-black/15" : "bg-superficie-2"} hover:opacity-90`}
    >
      {p.imagem && <img src={p.imagem} alt="" loading="lazy" className="max-h-48 w-full object-cover" />}
      <span className="block px-2.5 py-2">
        <span className="line-clamp-2 block text-[13px] font-semibold">{p.titulo}</span>
        {p.descricao && <span className={`mt-0.5 line-clamp-2 block text-xs ${deMim ? "text-white/80" : "text-muted"}`}>{p.descricao}</span>}
        <span className={`mt-0.5 block text-[11px] ${deMim ? "text-white/70" : "text-muted"}`}>{p.site}</span>
      </span>
    </a>
  );
}
