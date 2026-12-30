/**
 * Limite dos anexos de um e-mail, no total, contando as imagens da mensagem e da assinatura (30/12/2026; antes,
 * 3 MB). O Exchange aceita por padrão mensagens de até 35 MB já codificadas, e a codificação aumenta os arquivos
 * em um terço: 25 MB de arquivos. É também o limite do Gmail; quem recebe pode ter um menor.
 */
export const MAX_ANEXOS_BYTES = 25 * 1024 * 1024;
export const ANEXOS_GRANDES_DEMAIS = "Anexos grandes demais: até 25 MB no total por e-mail, contando as imagens da mensagem e da assinatura. Para arquivos maiores, use um link do SharePoint.";
