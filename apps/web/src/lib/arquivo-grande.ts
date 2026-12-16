/**
 * Tamanho do arquivo pelo WhatsApp (02/12/2026): até 16 MB, o caminho de sempre (foto e vídeo saem
 * como mídia, pela Evolution); acima disso e até 2 GB (o limite do WhatsApp; até 16/12/2026, 500 MB),
 * o arquivo sobe em partes para o servidor do Omni e sai como documento pela ponte de ações, em fluxo
 * — a Evolution só aceita o arquivo em base64 num JSON de até 136 MB.
 * Regras puras, usadas pela tela e pelo servidor. O mesmo teto está na ponte (acoes.mjs) e no banco (0124).
 */
export const MB = 1024 * 1024;
export const MAX_ARQUIVO_DIRETO = 16 * MB;
export const MAX_ARQUIVO_WHATSAPP = 2048 * MB;
export const LIMITE_DO_ARQUIVO = "2 GB";
/** Cada parte que sobe do navegador (um pedido por parte). */
export const PARTE_DO_ARQUIVO = 8 * MB;
/** Acima de 500 MB, partes de 16 MB: numa internet rápida, as de 8 MB chegariam perto do teto de pedidos por minuto. */
export const parteDoArquivo = (tamanho: number) => (tamanho > 500 * MB ? 2 * PARTE_DO_ARQUIVO : PARTE_DO_ARQUIVO);

export const vaiEmPartes = (tamanho: number) => tamanho > MAX_ARQUIVO_DIRETO;

/** As partes [início, fim) do arquivo a partir de `desde` (para continuar de onde o servidor parou). */
export function partesDoArquivo(tamanho: number, desde = 0, parte = PARTE_DO_ARQUIVO): Array<[number, number]> {
  const r: Array<[number, number]> = [];
  for (let i = Math.max(0, desde); i < tamanho; i += parte) r.push([i, Math.min(tamanho, i + parte)]);
  return r;
}

export const porcentagem = (feito: number, total: number) => (total > 0 ? Math.min(100, Math.floor((feito / total) * 100)) : 0);
