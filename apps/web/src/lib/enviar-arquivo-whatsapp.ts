import { LIMITE_DO_ARQUIVO, MAX_ARQUIVO_DIRETO, MAX_ARQUIVO_WHATSAPP, porcentagem, vaiEmPartes } from "./arquivo-grande.ts";
import { fotoEmPe } from "./foto-em-pe.ts";
import { pedirAoOmni } from "./pedir-ao-omni.ts";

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
  await pedirAoOmni("/api/whatsapp/arquivo", { method: "POST", body: form }, `Não foi possível enviar ${arquivo.name}.`);
}

type RespostaDoEnvio = { erro?: string; id?: string; parte?: number; recebidos?: number; enviando?: boolean };
/** Na manutenção a /api responde um código no lugar da mensagem: fica a frase deste envio. */
async function lerResposta(r: Response): Promise<RespostaDoEnvio> {
  const { erro, ...resto } = (await r.json().catch(() => ({}))) as RespostaDoEnvio;
  return erro && erro !== "manutencao" ? { ...resto, erro } : resto;
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Falhas seguidas toleradas: 2 GB levam tempo para subir, e a internet pode cair por alguns segundos no meio. */
const FALHAS_SEGUIDAS = 8;
/** Servidor sem responder (reiniciando) ou limite de pedidos: passa sozinho, tenta de novo. */
const passageira = (r: Response | null) => !r || r.status === 429 || r.status === 502 || r.status === 503 || r.status === 504;
/** 1 s, 2 s, 3 s… até 10 s entre as tentativas; no limite de pedidos, o tempo que o servidor pede (até 1 min). */
const pausa = (r: Response | null, falhas: number) =>
  esperar(r?.status === 429 ? Math.min(60, Number(r.headers.get("retry-after")) || 10) * 1000 : Math.min(10, falhas) * 1000);

/**
 * Arquivo acima de 16 MB, até 2 GB (02/12/2026): sobe em partes, em ordem; se uma parte falha, o
 * servidor diz de onde continuar e ela vai de novo. Com tudo lá, o servidor manda como documento, o que
 * pode levar minutos: a tela pergunta até terminar (perguntar de novo não manda outra vez). Desistiu ou
 * deu erro: o que subiu é apagado.
 */
async function enviarEmPartes(chatId: string, arquivo: File, legenda: string, aoProgredir?: (pct: number) => void) {
  if (arquivo.size > MAX_ARQUIVO_WHATSAPP) throw new Error(`${arquivo.name}: grande demais (até ${LIMITE_DO_ARQUIVO}).`);
  const naoDeu = `Não foi possível enviar ${arquivo.name}.`;
  const comeco = await pedirAoOmni<RespostaDoEnvio>(
    "/api/whatsapp/arquivo-grande",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, nome: arquivo.name, mimetype: arquivo.type, tamanho: arquivo.size, legenda }),
    },
    naoDeu,
  );
  if (!comeco.id || !comeco.parte) throw new Error(naoDeu);
  const { parte } = comeco;
  const endereco = `/api/whatsapp/arquivo-grande/${comeco.id}`;
  try {
    let feito = 0;
    let falhas = 0;
    aoProgredir?.(0);
    while (feito < arquivo.size) {
      const r = await fetch(`${endereco}?inicio=${feito}`, { method: "PUT", body: arquivo.slice(feito, Math.min(arquivo.size, feito + parte)) }).catch(() => null);
      const c = r ? await lerResposta(r) : {};
      if (r?.ok && typeof c.recebidos === "number") {
        feito = c.recebidos;
        falhas = 0;
        aoProgredir?.(porcentagem(feito, arquivo.size));
        continue;
      }
      // Rede que caiu ou parte que não chegou inteira: continua de onde o servidor parou.
      const daPraContinuar = passageira(r) || ((r!.status === 400 || r!.status === 409) && typeof c.recebidos === "number");
      if (!daPraContinuar || ++falhas > FALHAS_SEGUIDAS) throw new Error(c.erro ?? `${arquivo.name} não subiu inteiro. Tente de novo.`);
      if (typeof c.recebidos === "number") feito = c.recebidos;
      await pausa(r, falhas);
    }
    // Do primeiro pedido em diante o arquivo pode já ter saído: sem resposta, quem mandou confere antes de repetir.
    let saindo = false;
    for (falhas = 0; ; ) {
      const r = await fetch(endereco, { method: "POST" }).catch(() => null);
      const c = r ? await lerResposta(r) : {};
      if (r?.ok && !c.enviando) return;
      if (r?.ok) {
        saindo = true;
        falhas = 0;
        continue;
      }
      if (passageira(r) && ++falhas <= FALHAS_SEGUIDAS) {
        saindo = true;
        await pausa(r, falhas);
        continue;
      }
      // 404 depois de começar: o servidor reiniciou e não sabe mais deste envio.
      if (passageira(r) || (saindo && r!.status === 404)) {
        throw new Error(`Não deu para confirmar o envio de ${arquivo.name}. Confira na conversa se ele saiu antes de mandar de novo.`);
      }
      throw new Error(c.erro ?? naoDeu);
    }
  } catch (error) {
    void fetch(endereco, { method: "DELETE" }).catch(() => {});
    throw error;
  }
}
