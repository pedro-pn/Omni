/**
 * Aviso de versão nova (01/12/2026, como o "Nova versão disponível" do Foco e do filtroAPP): a tela
 * sabe com que versão foi aberta (OMNI_VERSAO gravada no JS no build) e compara com a do servidor
 * (/api/saude). Sem versão conhecida (desenvolvimento, CI), não avisa.
 */
export const SEM_VERSAO = "desconhecida";

export function haVersaoNova(minha: string, doServidor: unknown): boolean {
  if (!minha || minha === SEM_VERSAO) return false;
  if (typeof doServidor !== "string" || !doServidor || doServidor === SEM_VERSAO) return false;
  // Diferente vale nos dois sentidos: a versão nova ou a volta para a anterior (os arquivos mudaram).
  return doServidor !== minha;
}
