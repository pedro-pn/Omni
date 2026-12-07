import { useSyncExternalStore } from "react";

/**
 * Baixar o arquivo de uma mensagem do WhatsApp sem sair do Omni (07/12/2026). O link ia direto para
 * a rota do arquivo e, quando o WhatsApp não tinha mais o arquivo (encaminhado de algo que saiu do
 * celular do dono, mídia antiga), o navegador abria uma página só com "O arquivo não está mais
 * disponível no WhatsApp.". Agora a tela pede o arquivo, salva com o nome dele quando vem e, quando
 * não vem, guarda o motivo por mensagem: o balão vermelho embaixo da mensagem mostra
 * (`FalhaAoBaixar`). Vale para o documento no balão, o "Baixar" do menu e os documentos dos dados
 * da conversa. Até 64 MB (o limite da rota), em memória enquanto baixa.
 */

export type EstadoDoDownload = { baixando: true } | { baixando: false; erro: string };

export const FALHA_GENERICA = "Não foi possível baixar o arquivo agora.";
export const SEM_CONEXAO = "Sem conexão com o Omni. Tente de novo.";
const MAX_MENSAGEM = 200;

/**
 * O que mostrar quando a rota não entregou o arquivo: o texto dela, que é para a tela (texto puro e
 * curto), ou a mensagem genérica — a página de manutenção do Caddy e qualquer HTML nunca aparecem.
 */
export function mensagemDaFalha(tipo: string | null, corpo: string): string {
  const texto = corpo.trim();
  if (!tipo?.toLowerCase().startsWith("text/plain") || !texto || texto.length > MAX_MENSAGEM || texto.includes("<")) return FALHA_GENERICA;
  return texto;
}

/** Nome do arquivo pelo `Content-Disposition` da rota (`filename*` primeiro), senão o de reserva. */
export function nomeDoArquivo(disposicao: string | null, reserva: string): string {
  const estrela = disposicao?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  if (estrela) {
    try {
      const nome = decodeURIComponent(estrela.trim());
      if (nome) return nome;
    } catch {
      // Codificação quebrada: tenta o filename simples.
    }
  }
  const simples = disposicao?.match(/filename\s*=\s*"([^"]*)"/i)?.[1]?.trim();
  return simples || reserva;
}

const estados = new Map<string, EstadoDoDownload>();
const ouvintes = new Set<() => void>();

function definir(chave: string, estado: EstadoDoDownload | null) {
  if (estado) estados.set(chave, estado);
  else estados.delete(chave);
  for (const f of ouvintes) f();
}

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}

/** Baixando ou o motivo da última falha do arquivo desta mensagem (nada depois de um download bom). */
export function useEstadoDoDownload(chave: string): EstadoDoDownload | undefined {
  return useSyncExternalStore(
    assinar,
    () => estados.get(chave),
    () => undefined,
  );
}

/**
 * Pede o arquivo e salva com `nome` (sem ele, o nome que a rota mandar). `chave` é a da mensagem: o
 * balão dela mostra "baixando" e a falha. Um pedido por mensagem de cada vez.
 */
export async function baixarMidia(url: string, chave: string, nome?: string | null): Promise<void> {
  if (estados.get(chave)?.baixando) return;
  definir(chave, { baixando: true });
  let r: Response;
  try {
    r = await fetch(url, { credentials: "same-origin" });
  } catch {
    definir(chave, { baixando: false, erro: SEM_CONEXAO });
    return;
  }
  try {
    if (!r.ok) {
      const corpo = await r.text().catch(() => "");
      definir(chave, { baixando: false, erro: mensagemDaFalha(r.headers.get("content-type"), corpo) });
      return;
    }
    const arquivo = await r.blob();
    const endereco = URL.createObjectURL(arquivo);
    const a = document.createElement("a");
    a.href = endereco;
    a.download = nome || nomeDoArquivo(r.headers.get("content-disposition"), "arquivo");
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
    // O navegador já começou a salvar; o endereço sai depois, para não cortar o download.
    setTimeout(() => URL.revokeObjectURL(endereco), 60_000);
    definir(chave, null);
  } catch {
    definir(chave, { baixando: false, erro: FALHA_GENERICA });
  }
}
