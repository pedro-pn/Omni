import type { DadosDoGrupo, PerfilComercial, PerfilWhatsApp } from "./evolution.ts";

/**
 * WhatsApp do Omni (ADR 0004): o que as telas e o worker usam, sem saber qual
 * provedor está por trás. Hoje a Evolution (pareamento por QR code); um número
 * banido pode passar para a Cloud API oficial trocando só a implementação.
 */

export class WhatsAppError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "WhatsAppError";
  }
}

/** Figurinha de uma mensagem guardada na Evolution: o `sha256` (base64 do arquivo) é o mesmo que identifica a favorita do celular. */
/** `som`: figurinha com som (o som vem por `midia(…, { som: true })`). */
export type FigurinhaNaMensagem = { waId: string; deMim: boolean; em: Date; sha256: string; lottie: boolean; som: boolean };

export type EstadoConexao = "conectado" | "conectando" | "desconectado" | "inexistente";

export type ConfigWebhook = { url: string; segredo: string };

/** Uma mensagem no WhatsApp: a conversa, se é minha, o id e, no grupo, quem escreveu. */
export type ChaveDaMensagem = { remoteJid: string; fromMe: boolean; id: string; participant?: string | null };

export interface WhatsApp {
  /** Cria o número no provedor (sem parear), com o webhook do Omni e as configurações seguras. */
  criarNumero(instancia: string, webhook: ConfigWebhook): Promise<void>;
  /** Reaplica webhook e configurações (idempotente). */
  configurarNumero(instancia: string, webhook: ConfigWebhook): Promise<void>;
  /** Grava as configurações de novo só se alguma difere das do Omni; devolve se gravou. */
  garantirConfiguracao(instancia: string): Promise<boolean>;
  /** Grava o webhook de novo só se faltar algum evento que o Omni lê. */
  garantirEventosDoWebhook(instancia: string, webhook: ConfigWebhook): Promise<void>;
  /** QR code para parear (imagem PNG em data URL); null se já conectado. */
  qrCode(instancia: string): Promise<{ imagem: string | null; codigoPareamento: string | null; estado: EstadoConexao }>;
  /** Estado da conexão e o número do aparelho pareado. */
  estado(instancia: string): Promise<{ estado: EstadoConexao; telefone: string | null; nomePerfil: string | null }>;
  /** Desconecta o aparelho (o número continua cadastrado; pareia de novo pelo QR). */
  desconectar(instancia: string): Promise<void>;
  /** Apaga o número do provedor. */
  remover(instancia: string): Promise<void>;
  /** Envia texto para uma pessoa (número com DDI) ou grupo (JID); com `citada`, como resposta a ela. */
  enviarTexto(instancia: string, para: string, texto: string, opcoes?: { citada?: ChaveDaMensagem & { texto?: string | null }; /** JIDs marcados com @ (grupo). */ mencoes?: string[]; /** "@todos": marca todo o grupo. */ mencionarTodos?: boolean }): Promise<{ id: string; jid: string }>;
  /** Reage a uma mensagem (emoji vazio tira a reação). */
  reagir(instancia: string, chave: ChaveDaMensagem, emoji: string): Promise<void>;
  /** Apaga para todos (só mensagem minha). */
  apagarParaTodos(instancia: string, chave: ChaveDaMensagem): Promise<void>;
  /** Edita o texto de uma mensagem minha. */
  editar(instancia: string, chave: ChaveDaMensagem, texto: string): Promise<void>;
  /** Envia um arquivo (imagem, vídeo, áudio ou documento) com legenda opcional. */
  /** `tipo`: como aparece do outro lado (foto, vídeo, áudio ou documento); sem ele, pelo começo do mimetype. */
  enviarArquivo(
    instancia: string,
    para: string,
    arquivo: { conteudo: Buffer; mimetype: string; nome: string; legenda?: string; tipo?: "imagem" | "video" | "audio" | "documento" },
  ): Promise<{ id: string; jid: string }>;
  /** Envia uma mensagem de voz (o provedor converte para OGG/Opus, como as gravadas no celular). */
  enviarAudio(instancia: string, para: string, audio: Buffer): Promise<{ id: string; jid: string }>;
  /** Conversas que o provedor guardou (inclui as do histórico recebido no pareamento). */
  /** Lista de conversas da Evolution; `foto` é o endereço da foto no WhatsApp (vence em alguns dias). */
  conversas(instancia: string): Promise<{ jid: string; grupo: boolean; nome: string | null; foto: string | null; ultimaEm: Date | null }[]>;
  /**
   * Lista de contatos da Evolution: o nome salvo na agenda do celular (sincronizado
   * pelo WhatsApp, muitas vezes no @lid da pessoa) ou o nome do perfil, e a foto.
   */
  contatos(instancia: string): Promise<{ jid: string; nome: string | null; foto: string | null; /** O mesmo contato pelo outro identificador (@lid ↔ número), quando a Evolution sabe. */ outro: string | null }[]>;
  /**
   * Confere no WhatsApp se cada número (só dígitos, com DDI) tem conta e devolve o
   * endereço certo (o WhatsApp pode tirar o 9 de celulares antigos do Brasil).
   */
  numerosNoWhatsApp(instancia: string, numeros: string[]): Promise<{ numero: string; existe: boolean; jid: string | null }[]>;
  /** Endereço da foto de perfil de alguém (participante de grupo), ou null (sem foto ou privada). */
  fotoDoPerfil(instancia: string, jid: string): Promise<string | null>;
  /** Nome e tamanho de um grupo; null se não responder a tempo. */
  infoGrupo(instancia: string, jid: string): Promise<{ nome: string | null; participantes: number | null } | null>;
  /** Mensagens guardadas no provedor, em páginas (registros no formato do provedor; ler com lerMensagemEvolution). */
  mensagens(instancia: string, filtro: { jid?: string; desde?: Date }, pagina: number, porPagina?: number): Promise<{ registros: unknown[]; paginas: number; total: number }>;
  /** Arquivo de uma mensagem com mídia (imagem, áudio, vídeo, documento). */
  /** Duração (s) dos áudios da conversa guardados na Evolution, pelo id da mensagem (sem baixar arquivo). */
  duracoesDosAudios(instancia: string, jids: string[], maxPaginas?: number): Promise<Map<string, number>>;
  /** Figurinhas das mensagens guardadas na Evolution (histórico e as que chegaram depois), das mais novas, sem baixar arquivo. */
  figurinhasDasMensagens(instancia: string, maxPaginas?: number): Promise<FigurinhaNaMensagem[]>;
  /**
   * `sinal`: o pedido de quem quer o arquivo; abortado, a espera para (WhatsAppError 499 "cancelado").
   * `som`: da figurinha com som, o som e não a imagem (sem som: "inexistente").
   */
  midia(instancia: string, waId: string, opcoes?: { sinal?: AbortSignal; som?: boolean }): Promise<{ conteudo: Buffer; mimetype: string; nome: string | null }>;
  /** Perfil de um número (nome de perfil, recado, foto e dados da conta comercial). */
  perfil(instancia: string, numero: string): Promise<PerfilWhatsApp | null>;
  /** Catálogo de uma conta comercial (o próprio número sem `numero`). */
  catalogo(instancia: string, numero?: string): Promise<{ comercial: boolean; produtos: ProdutoDoCatalogo[] }>;
  /** Enquete, cartão de contato e localização. */
  enviarEnquete(instancia: string, para: string, e: { pergunta: string; opcoes: string[]; multipla: boolean }): Promise<{ id: string; jid: string }>;
  enviarContato(instancia: string, para: string, contatos: Array<{ nome: string; telefone: string }>): Promise<{ id: string; jid: string }>;
  enviarLocalizacao(instancia: string, para: string, l: { lat: number; lng: number; nome?: string | null; endereco?: string | null }): Promise<{ id: string; jid: string }>;
  /** Figurinha (imagem até 1 MB; o provedor converte). */
  enviarFigurinha(instancia: string, para: string, imagem: Buffer): Promise<{ id: string; jid: string }>;
  /** Meu perfil: nome (até 25), recado (até 139), foto; e o perfil da conta comercial. */
  mudarMeuNome(instancia: string, nome: string): Promise<void>;
  mudarMeuRecado(instancia: string, recado: string): Promise<void>;
  mudarMinhaFoto(instancia: string, imagem: Buffer): Promise<void>;
  tirarMinhaFoto(instancia: string): Promise<void>;
  perfilComercial(instancia: string, numero: string): Promise<PerfilComercial | null>;
  /** Grupos, como no WhatsApp Web: dados, editar, participantes, configurações, link, sair e criar. */
  dadosDoGrupo(instancia: string, jid: string): Promise<DadosDoGrupo | null>;
  /** Nome de todos os grupos do número numa leitura só (número recém-conectado, com muitos grupos sem nome). */
  nomesDosGrupos(instancia: string): Promise<Array<{ jid: string; nome: string | null }>>;
  mudarNomeDoGrupo(instancia: string, jid: string, nome: string): Promise<void>;
  mudarDescricaoDoGrupo(instancia: string, jid: string, descricao: string): Promise<void>;
  mudarFotoDoGrupo(instancia: string, jid: string, imagem: Buffer): Promise<void>;
  participantesDoGrupo(instancia: string, jid: string, acao: "add" | "remove" | "promote" | "demote", participantes: string[]): Promise<void>;
  configurarGrupo(instancia: string, jid: string, acao: "announcement" | "not_announcement" | "locked" | "unlocked"): Promise<void>;
  linkDoGrupo(instancia: string, jid: string, novo?: boolean): Promise<string>;
  sairDoGrupo(instancia: string, jid: string): Promise<void>;
  criarGrupo(instancia: string, nome: string, participantes: string[], descricao?: string): Promise<string>;
}

/** Produto do catálogo de uma conta comercial (preço na moeda, não em milésimos). */
export type ProdutoDoCatalogo = { id: string; nome: string; descricao: string | null; preco: number | null; moeda: string | null; link: string | null; imagem: string | null };
