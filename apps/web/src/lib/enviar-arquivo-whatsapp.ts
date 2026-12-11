import { MAX_ARQUIVO_DIRETO, MAX_ARQUIVO_WHATSAPP, porcentagem, vaiEmPartes } from "./arquivo-grande.ts";
import { fotoEmPe } from "./foto-em-pe.ts";

/**
 * Mandar um arquivo numa conversa do WhatsApp pelo Omni (a caixa de escrever e o envio para
 * vários da aba Contatos da missão): até 16 MB direto pela Evolution; acima, em partes.
 */

const MAX_BYTES = MAX_ARQUIVO_DIRETO;

export async function enviarArquivo(chatId: string, original: File, legenda: string, aoProgredir?: (pct: number) => void) {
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
