/**
 * Arquivos para enviar na conversa, como no WhatsApp Web (02/12/2026): colar, escolher ou arrastar
 * abre a prévia sobre a conversa (PreviaDosAnexos.tsx), com uma legenda por arquivo; colar de novo
 * acrescenta. Regras puras aqui.
 */

/** Print colado chega como "image.png" (ou sem nome): ganha um nome que não se repete na lista. */
export function nomearColados(colados: File[], jaNaLista: number): File[] {
  return colados.map((f, i) => {
    if (f.name && f.name !== "image.png") return f;
    const ext = (f.type.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
    return new File([f], `imagem-colada-${jaNaLista + i + 1}.${ext}`, { type: f.type, lastModified: f.lastModified || Date.now() });
  });
}

/** Qual fica à vista depois de tirar um da lista (`total`: quantos havia antes de tirar). */
export function selecionadoDepoisDeTirar(total: number, tirado: number, atual: number): number {
  if (total <= 1) return 0;
  if (atual > tirado) return atual - 1;
  if (atual === tirado) return Math.min(tirado, total - 2);
  return atual;
}

/**
 * Onde colar acrescenta arquivo: com a prévia aberta, em qualquer lugar dela ou fora de outro campo;
 * fechada, só fora de um campo de texto (a caixa de escrever trata o próprio colar) e sem diálogo
 * aberto por cima.
 */
export function colarAcrescenta(p: { previaAberta: boolean; naPrevia: boolean; emCampo: boolean; dialogoAberto: boolean }): boolean {
  if (p.previaAberta && p.naPrevia) return true;
  return !p.emCampo && !p.dialogoAberto;
}

/** Tamanho para mostrar no cartão do documento. */
export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return mb < 1024 ? `${mb.toFixed(1).replace(".", ",")} MB` : `${(mb / 1024).toFixed(1).replace(".", ",")} GB`;
}
