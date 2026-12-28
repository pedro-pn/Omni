/**
 * Limite de requisições (E10, pilar 10.1). Contagem por janela fixa, em memória do processo web (o
 * Omni roda um web só; com mais de um, cada um conta o seu e o limite efetivo multiplica).
 *
 * - Rotas públicas ou de login: por IP.
 * - Teto geral contra enxurrada: por sessão (no escritório várias pessoas saem pelo mesmo IP) e,
 *   sem sessão, por IP.
 * - Ações caras (IA, envio de mensagens, Prisma, chaves): por sessão e por função.
 */

export type RegraDeLimite = { nome: string; max: number; janelaMs: number };

const MIN = 60_000;
const HORA = 60 * MIN;

/** Rotas com limite próprio, por IP. A primeira que casar vale; webhooks internos ficam de fora. */
const ROTAS: Array<{ casa: (caminho: string) => boolean; regra: RegraDeLimite }> = [
  { casa: (c) => c.startsWith("/auth/"), regra: { nome: "login", max: 20, janelaMs: MIN } },
  { casa: (c) => c.startsWith("/api/v1/"), regra: { nome: "api-v1", max: 120, janelaMs: MIN } },
  { casa: (c) => c.startsWith("/api/prisma-authorization/") || c.startsWith("/integracoes/prisma/"), regra: { nome: "prisma-autorizacao", max: 30, janelaMs: MIN } },
  { casa: (c) => c.startsWith("/api/calendar/"), regra: { nome: "agenda-ics", max: 60, janelaMs: MIN } },
  { casa: (c) => c.startsWith("/api/graph/avisos"), regra: { nome: "graph-avisos", max: 1200, janelaMs: MIN } },
];

/**
 * Envios de arquivo, por sessão. O arquivo grande do WhatsApp conta uma vez, ao começar
 * (`/api/whatsapp/arquivo-grande`); as partes (PUT, até 128 num arquivo de 2 GB) ficam no teto geral.
 */
const UPLOADS = [
  "/api/whatsapp/arquivo",
  "/api/whatsapp/arquivo-grande",
  "/api/whatsapp/postar-status",
  "/api/whatsapp/fundo",
  // Figurinha com som (18/12/2026): o vídeo ou o áudio vai ao ffmpeg da Evolution.
  "/api/whatsapp/figurinha/preparar",
  "/api/canais/arquivo",
  "/api/tarefas/anexo",
];
export const LIMITE_UPLOAD: RegraDeLimite = { nome: "upload", max: 30, janelaMs: MIN };

export const LIMITE_GERAL_SESSAO: RegraDeLimite = { nome: "geral-sessao", max: 600, janelaMs: MIN };
export const LIMITE_GERAL_ANONIMO: RegraDeLimite = { nome: "geral-anonimo", max: 300, janelaMs: MIN };

/** Chamadas de serviços internos (com segredo próprio) e o que o navegador busca sozinho. */
export function semLimite(caminho: string): boolean {
  return (
    caminho === "/api/saude" ||
    caminho.startsWith("/api/whatsapp/webhook") ||
    caminho.startsWith("/api/chamadas/eventos") ||
    caminho.startsWith("/assets/") ||
    caminho.startsWith("/marca/") ||
    caminho.startsWith("/icones/") ||
    caminho === "/sw.js" ||
    caminho === "/manifest.webmanifest" ||
    caminho === "/favicon.ico"
  );
}

export function regraDaRota(caminho: string): RegraDeLimite | null {
  for (const r of ROTAS) if (r.casa(caminho)) return r.regra;
  if (UPLOADS.some((u) => caminho === u || caminho.startsWith(`${u}/`))) return null; // uploads: por sessão (abaixo)
  return null;
}

export function ehUpload(metodo: string, caminho: string): boolean {
  return metodo === "POST" && UPLOADS.includes(caminho);
}

/** Server functions caras, pelo nome da função (o mesmo do código). Todas as regras da lista valem. */
export const LIMITES_FUNCOES: Record<string, RegraDeLimite[]> = {
  // IA
  criarAlertaPorComando: [{ nome: "ia-alerta", max: 10, janelaMs: MIN }, { nome: "ia-alerta-hora", max: 60, janelaMs: HORA }],
  pedirResumoChamada: [{ nome: "ia-resumo-chamada", max: 10, janelaMs: HORA }],
  // Mensagens que saem para fora
  // Gatilhos de automação: o teste chama o robô de verdade (gasta execução da rotina).
  testarGatilho: [{ nome: "gatilho-teste", max: 5, janelaMs: MIN }],
  salvarGatilho: [{ nome: "gatilho-salvar", max: 20, janelaMs: MIN }],
  enviarMensagemWhatsApp: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  enviarEmailDaMissao: [{ nome: "email-envio", max: 10, janelaMs: MIN }],
  enviarDaMinhaCaixa: [{ nome: "email-envio", max: 10, janelaMs: MIN }],
  // Excluir e-mail muda a caixa no Microsoft 365.
  excluirDaMinhaCaixa: [{ nome: "email-excluir", max: 60, janelaMs: MIN }],
  // A tela renova o QR code a cada 5 s (12/min) enquanto o celular não lê: o limite cobre isso com folga.
  conectarMeuWhatsApp: [{ nome: "whatsapp-conectar", max: 20, janelaMs: MIN }, { nome: "whatsapp-conectar-hora", max: 300, janelaMs: HORA }],
  // Grupos do WhatsApp (mudam o WhatsApp de verdade): editar, foto, participantes, configurar, link, sair, criar.
  editarGrupo: [{ nome: "whatsapp-grupo", max: 20, janelaMs: MIN }],
  fotoDoGrupo: [{ nome: "whatsapp-grupo", max: 20, janelaMs: MIN }],
  participantesDoGrupo: [{ nome: "whatsapp-grupo", max: 20, janelaMs: MIN }, { nome: "whatsapp-grupo-participantes-hora", max: 200, janelaMs: HORA }],
  configurarGrupo: [{ nome: "whatsapp-grupo", max: 20, janelaMs: MIN }],
  linkDoGrupo: [{ nome: "whatsapp-grupo-link", max: 20, janelaMs: MIN }],
  sairDoGrupo: [{ nome: "whatsapp-grupo", max: 20, janelaMs: MIN }],
  criarGrupo: [{ nome: "whatsapp-grupo-criar", max: 5, janelaMs: MIN }, { nome: "whatsapp-grupo-criar-hora", max: 30, janelaMs: HORA }],
  // Meu perfil do WhatsApp (muda o WhatsApp de verdade).
  salvarMeuPerfil: [{ nome: "whatsapp-perfil", max: 10, janelaMs: MIN }],
  fotoDoMeuPerfil: [{ nome: "whatsapp-perfil", max: 10, janelaMs: MIN }],
  salvarPerfilComercial: [{ nome: "whatsapp-perfil", max: 10, janelaMs: MIN }],
  // Figurinhas: enviar (mensagem para fora) e guardar (baixa do WhatsApp).
  enviarFigurinha: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  // Transcrever mensagem de voz: chama a IA (OpenAI) a cada pedido novo.
  transcreverAudio: [{ nome: "ia-transcricao", max: 10, janelaMs: MIN }],
  // WhatsApp Business: mudam a conta do WhatsApp; o catálogo pergunta ao WhatsApp.
  etiquetarConversa: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  criarEtiqueta: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  salvarRespostaRapida: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  apagarRespostaRapida: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  catalogoDoWhatsApp: [{ nome: "whatsapp-catalogo", max: 10, janelaMs: MIN }],
  // Dados de quem escreveu no grupo: pergunta o recado ao WhatsApp a cada pessoa tocada.
  dadosDaPessoaDoGrupo: [{ nome: "whatsapp-pessoa", max: 60, janelaMs: MIN }],
  votarEnquete: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  responderOpcaoDeEmpresa: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  // GIFs: a busca pergunta ao GIPHY; o envio manda para fora.
  buscarGifs: [{ nome: "gifs-busca", max: 60, janelaMs: MIN }],
  enviarGif: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  compartilharContato: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  apagarMeuStatus: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  enviarEnqueteWhatsApp: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  enviarContatoNaConversa: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  enviarLocalizacaoWhatsApp: [{ nome: "whatsapp-envio", max: 30, janelaMs: MIN }],
  guardarFigurinha: [{ nome: "whatsapp-figurinha-guardar", max: 30, janelaMs: MIN }],
  // Traz do celular as figurinhas enviadas e as favoritas (baixa do WhatsApp); a tela chama ao abrir
  // o painel, no máximo uma vez por minuto.
  atualizarFigurinhas: [{ nome: "whatsapp-figurinha-celular", max: 20, janelaMs: MIN }],
  // Presença (online a cada 20 s, digitando a cada 5 s): vai ao WhatsApp em nome da pessoa.
  presencaNaConversa: [{ nome: "whatsapp-presenca", max: 60, janelaMs: MIN }],
  // Controle da conversa e privacidade: mudam a conta do WhatsApp da pessoa.
  silenciarConversa: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  apagarConversa: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  bloquearContato: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  mudarTemporarias: [{ nome: "whatsapp-conversa", max: 20, janelaMs: MIN }],
  mudarPrivacidade: [{ nome: "whatsapp-perfil", max: 10, janelaMs: MIN }],
  // Prisma (escreve no CRM em nome de quem clicou)
  registrarNoPrisma: [{ nome: "prisma-escrita", max: 30, janelaMs: MIN }],
  registrarNoPrismaEmLote: [{ nome: "prisma-lote", max: 5, janelaMs: MIN }],
  enviarParticipanteAoPrisma: [{ nome: "prisma-escrita", max: 30, janelaMs: MIN }],
  enviarContatoAoPrisma: [{ nome: "prisma-escrita", max: 30, janelaMs: MIN }],
  // Prévia dos links do WhatsApp: o servidor busca a página (com cache).
  previaDeLink: [{ nome: "link-previa", max: 60, janelaMs: MIN }],
  // Credenciais
  criarChave: [{ nome: "chave-api", max: 5, janelaMs: MIN }],
  // Login interno (0078): o banco já limita a recuperação e a confirmação por conta; aqui, por IP/sessão.
  pedirRecuperacaoDeSenha: [{ nome: "senha-recuperar", max: 5, janelaMs: MIN }, { nome: "senha-recuperar-hora", max: 20, janelaMs: HORA }],
  pedirConfirmacaoDeEmail: [{ nome: "senha-email", max: 5, janelaMs: MIN }],
  lerLinkInterno: [{ nome: "senha-link", max: 30, janelaMs: MIN }],
  usarLinkDeSenha: [{ nome: "senha-link", max: 30, janelaMs: MIN }],
  confirmarEmailPeloLink: [{ nome: "senha-link", max: 30, janelaMs: MIN }],
  trocarMinhaSenha: [{ nome: "senha-trocar", max: 10, janelaMs: MIN }],
  criarAcessoInterno: [{ nome: "acesso-interno", max: 20, janelaMs: MIN }],
  novoLinkDeSenha: [{ nome: "acesso-interno", max: 20, janelaMs: MIN }],
};

export type ResultadoDoLimite = { ok: boolean; esperarSegundos: number; primeiroBloqueio: boolean };

/** Contador por janela fixa, em memória. `agora` injetável para os testes. */
export class Limitador {
  private readonly contagens = new Map<string, { inicio: number; n: number; bloqueado: boolean }>();

  constructor(private readonly agora: () => number = () => Date.now()) {}

  usar(chave: string, regra: RegraDeLimite): ResultadoDoLimite {
    const t = this.agora();
    const k = `${regra.nome}|${chave}`;
    let c = this.contagens.get(k);
    if (!c || t - c.inicio >= regra.janelaMs) {
      c = { inicio: t, n: 0, bloqueado: false };
      this.contagens.set(k, c);
      if (this.contagens.size > 50_000) this.limpar(t);
    }
    c.n += 1;
    if (c.n <= regra.max) return { ok: true, esperarSegundos: 0, primeiroBloqueio: false };
    const primeiroBloqueio = !c.bloqueado;
    c.bloqueado = true;
    return { ok: false, esperarSegundos: Math.max(1, Math.ceil((c.inicio + regra.janelaMs - t) / 1000)), primeiroBloqueio };
  }

  /** Tira as janelas vencidas (a maior janela usada é de 1 hora). */
  limpar(t = this.agora()): void {
    for (const [k, c] of this.contagens) if (t - c.inicio >= HORA) this.contagens.delete(k);
  }

  get tamanho(): number {
    return this.contagens.size;
  }
}
