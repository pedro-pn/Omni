import { z } from "zod";

import { WhatsAppError } from "./tipos.ts";

/**
 * Cliente da ponte de ações do Omni dentro da Evolution (experiments/whatsapp-chamada/
 * evolution-bridge/acoes.mjs): a agenda do celular (só os contatos salvos, com o nome salvo),
 * adicionar contato (salva no celular), fixar conversa, favoritar e fixar mensagem. Rede
 * interna do compose, com token; a linha é achada pelo telefone do número.
 */

/** Ferramentas da conta comercial: etiquetas (cor 0–19), as conversas de cada uma e respostas rápidas. */
export type ContaComercial = {
  etiquetas: Array<{ id: string; nome: string; cor: number; predefinida: boolean }>;
  /** JID da conversa → ids das etiquetas. */
  porConversa: Record<string, string[]>;
  respostas: Array<{ id: string; atalho: string; mensagem: string }>;
};

/** Privacidade da conta, nos valores do WhatsApp ("all", "contacts", "contact_blacklist", "none", "match_last_seen"). */
export type PrivacidadeWhatsApp = Record<"last" | "online" | "profile" | "status" | "readreceipts" | "groupadd", string | null>;

export type ContatoSalvo = { jid: string; lid: string | null; telefone: string | null; nome: string };
/** O que o WhatsApp mandou na leitura (o Baileys não devolve erro quando a coleção falha). */
export type DiagnosticoDaAgenda = Record<string, number | null>;

/** Uma ligação feita ou recebida no celular (ponte, ação "ligacoes"); início em segundos desde 1970. */
export type LigacaoDoCelular = {
  callId: string;
  jid: string;
  recebida: boolean;
  video: boolean;
  resultado: "atendida" | "perdida" | "recusada" | "nao_atendida" | "atendida_em_outro" | "falhou";
  inicio: number;
  duracao: number;
};

const contatoSchema = z.object({ jid: z.string().max(80), lid: z.string().max(80).nullable(), telefone: z.string().max(80).nullable(), nome: z.string().min(1).max(120) });

export class PonteDeAcoes {
  private readonly base: string;
  constructor(private readonly o: { url: string; token: string; fetch?: typeof fetch; timeoutMs?: number }) {
    const u = new URL(o.url);
    if (u.protocol !== "http:" || u.pathname !== "/" || u.username || o.token.length < 32) throw new WhatsAppError("Ponte de ações mal configurada", 500, "configuracao");
    this.base = `${u.protocol}//${u.host}`;
  }

  private async chamar(corpo: Record<string, unknown>, timeoutMs?: number): Promise<unknown> {
    let r: Response;
    try {
      r = await (this.o.fetch ?? fetch)(`${this.base}/v1/acoes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.o.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(timeoutMs ?? this.o.timeoutMs ?? 15_000),
        redirect: "error",
      });
    } catch (erro) {
      // Sem resposta no prazo (504) não é o mesmo que fora do ar (503): ver evolution.ts.
      if (erro instanceof Error && erro.name === "TimeoutError") throw new WhatsAppError("Ponte de ações sem resposta no prazo", 504, "indisponivel");
      throw new WhatsAppError("Ponte de ações fora do ar", 503, "indisponivel");
    }
    const dados = (await r.json().catch(() => null)) as { erro?: string } | null;
    if (!r.ok) throw new WhatsAppError(`Ponte de ações respondeu ${r.status}`, r.status, dados?.erro ?? undefined);
    return dados;
  }

  /** Os contatos salvos na agenda do celular deste número (a primeira leitura baixa a agenda de novo) e o diagnóstico. */
  async contatos(
    telefone: string,
    recarregar = false,
  ): Promise<{ contatos: ContatoSalvo[]; completa: boolean; diagnostico: DiagnosticoDaAgenda | null; mensagens: string[] }> {
    const d = await this.chamar({ telefone, acao: "contatos", recarregar }, 90_000);
    const lista = z
      .object({
        contatos: z.array(z.unknown()),
        completa: z.boolean().optional(),
        diagnostico: z.record(z.string(), z.number().nullable()).optional(),
        mensagens: z.array(z.string().max(500)).max(20).optional(),
      })
      .safeParse(d);
    if (!lista.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return {
      contatos: lista.data.contatos.flatMap((c) => {
        const p = contatoSchema.safeParse(c);
        return p.success ? [p.data] : [];
      }),
      // Sem o campo (ponte antiga): só a coleção baixada valia, então a lista era completa.
      completa: lista.data.completa ?? true,
      diagnostico: lista.data.diagnostico ?? null,
      mensagens: lista.data.mensagens ?? [],
    };
  }

  /** Marcações: o telefone (só dígitos) por trás de cada @lid, pelo que a sessão já sabe, e o @lid do próprio número. */
  async lids(telefone: string, lids: string[]): Promise<{ mapa: Record<string, string | null>; eu: string | null }> {
    const d = await this.chamar({ telefone, acao: "lids", lids }, 5_000);
    const r = z
      .object({ mapa: z.record(z.string().regex(/^\d{5,20}@lid$/), z.string().regex(/^\d{8,15}$/).nullable()), eu: z.string().regex(/^\d{5,20}@lid$/).nullable() })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Figurinhas favoritas do celular (lidas do app state; a ponte guarda por 10 min). `som`: favorita com som. */
  async figurinhas(telefone: string, recarregar = false): Promise<Array<{ id: string; mimetype: string; animada: boolean; som: boolean }>> {
    const d = await this.chamar({ telefone, acao: "figurinhas", recarregar }, 60_000);
    const r = z
      .object({ figurinhas: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9+/=_-]{4,120}$/), mimetype: z.string().max(60), animada: z.boolean(), som: z.boolean().optional() }).loose()).max(500) })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data.figurinhas.map(({ id, mimetype, animada, som }) => ({ id, mimetype, animada, som: som === true }));
  }

  /**
   * Figurinha com som (18/12/2026): a figurinha (WebP; PNG/JPEG a ponte converte) e o som (Ogg Opus ou
   * MP4/M4A, até 1 MB e 30 s) numa mensagem só, como o WhatsApp manda. Na conversa temporária, com a expiração.
   */
  async enviarFigurinhaComSom(telefone: string, jid: string, f: { imagem: Buffer; som: Buffer; segundos: number; expiracao?: number | null }): Promise<{ id: string; jid: string }> {
    const d = await this.chamar(
      { telefone, acao: "figurinha-com-som", jid, base64: f.imagem.toString("base64"), som: { base64: f.som.toString("base64"), segundos: f.segundos }, ...(f.expiracao ? { expiracao: f.expiracao } : {}) },
      120_000,
    );
    const r = z.object({ id: z.string().min(1).max(128), jid: z.string().max(80) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /**
   * Prepara uma figurinha com som pelo ffmpeg da imagem da Evolution: de um vídeo, a animação (WebP 512×512,
   * até 8 s) e o som dele (null se o vídeo é mudo); de um áudio, só o som (Ogg Opus, até 30 s). Até 16 MB.
   */
  async prepararFigurinha(origem: Buffer, opcoes: { video: boolean; inicio?: number }): Promise<{ imagem: Buffer | null; som: Buffer | null; segundos: number | null }> {
    const d = await this.chamar({ acao: "preparar-figurinha", base64: origem.toString("base64"), video: opcoes.video, ...(opcoes.inicio ? { inicio: opcoes.inicio } : {}) }, 120_000);
    const r = z
      .object({ imagem: z.string().max(1_500_000).nullable(), som: z.string().max(1_400_000).nullable(), segundos: z.number().int().min(1).max(30).nullable() })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return { imagem: r.data.imagem ? Buffer.from(r.data.imagem, "base64") : null, som: r.data.som ? Buffer.from(r.data.som, "base64") : null, segundos: r.data.segundos };
  }

  /**
   * Presença, como o WhatsApp Web: "online" enquanto a pessoa usa o Omni (renovar a cada 20 s; a
   * ponte volta a "offline" sozinha 45 s depois da última renovação, ou 3 s depois de "ausente"),
   * "digitando"/"gravando"/"pausado" na conversa e acompanhar a presença de quem está nela (o
   * WhatsApp só manda a presença dos outros a quem está online).
   */
  async presenca(telefone: string, estado: "online" | "ausente" | "digitando" | "gravando" | "pausado", jid?: string): Promise<void> {
    await this.chamar({ telefone, acao: "presenca", estado, ...(jid ? { jid } : {}) }, 10_000);
  }

  /** Privacidade da conta (visto por último, online, foto, recado, confirmação de leitura, grupos). */
  async privacidade(telefone: string): Promise<PrivacidadeWhatsApp> {
    const d = await this.chamar({ telefone, acao: "privacidade" }, 20_000);
    const valor = z.string().max(40).nullable();
    const r = z.object({ privacidade: z.object({ last: valor, online: valor, profile: valor, status: valor, readreceipts: valor, groupadd: valor }) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data.privacidade;
  }

  /** Muda um campo da privacidade (ou "temporarias": a duração padrão nas conversas novas, em segundos). */
  async mudarPrivacidade(telefone: string, campo: keyof PrivacidadeWhatsApp | "temporarias", valor: string | number): Promise<void> {
    await this.chamar({ telefone, acao: "mudar-privacidade", campo, valor }, 20_000);
  }

  /** GIF: vídeo MP4 que toca sozinho, sem som (a Evolution não manda com gifPlayback). */
  async enviarGif(telefone: string, jid: string, video: Buffer, opcoes: { legenda?: string; expiracao?: number | null } = {}): Promise<{ id: string; jid: string }> {
    const d = await this.chamar(
      { telefone, acao: "gif", jid, base64: video.toString("base64"), ...(opcoes.legenda ? { legenda: opcoes.legenda } : {}), ...(opcoes.expiracao ? { expiracao: opcoes.expiracao } : {}) },
      120_000,
    );
    const r = z.object({ id: z.string().min(1).max(128), jid: z.string().max(80) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /**
   * Arquivo grande (acima de 16 MB, até 2 GB; 02/12/2026) como documento, em fluxo: o corpo do pedido
   * é o próprio arquivo e os dados vão no cabeçalho X-Omni-Envio (JSON em base64url). Por node:http e
   * não pelo fetch: a resposta só vem depois que o arquivo sobe ao WhatsApp, o que pode passar dos 5 min
   * que o fetch do Node espera.
   */
  async enviarArquivo(
    telefone: string,
    jid: string,
    arquivo: { corpo: AsyncIterable<Uint8Array>; tamanho: number; mimetype: string; nome: string; legenda?: string; expiracao?: number | null },
    // Tempo sem nada na conexão: com tudo entregue à ponte, é quanto o arquivo leva para subir ao WhatsApp.
    timeoutMs = 60 * 60_000,
  ): Promise<{ id: string; jid: string }> {
    const http = await import("node:http");
    const { pipeline } = await import("node:stream/promises");
    const dados = Buffer.from(
      JSON.stringify({ telefone, jid, tamanho: arquivo.tamanho, mimetype: arquivo.mimetype, nome: arquivo.nome, ...(arquivo.legenda ? { legenda: arquivo.legenda } : {}), ...(arquivo.expiracao ? { expiracao: arquivo.expiracao } : {}) }),
    ).toString("base64url");
    const resposta = await new Promise<{ status: number; corpo: string }>((ok, falha) => {
      const req = http.request(
        `${this.base}/v1/arquivo`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${this.o.token}`, "Content-Type": "application/octet-stream", "Content-Length": String(arquivo.tamanho), "X-Omni-Envio": dados },
          timeout: timeoutMs,
        },
        (res) => {
          let corpo = "";
          res.setEncoding("utf8");
          res.on("data", (p: string) => {
            if (corpo.length < 10_000) corpo += p;
          });
          res.on("end", () => ok({ status: res.statusCode ?? 0, corpo }));
          res.on("error", falha);
        },
      );
      req.on("timeout", () => req.destroy(new Error("tempo esgotado")));
      req.on("error", falha);
      // A ponte pode responder antes do fim (erro): o que falta do arquivo não importa mais.
      pipeline(arquivo.corpo, req).catch(() => {});
    }).catch(() => {
      throw new WhatsAppError("Ponte de ações fora do ar", 503, "indisponivel");
    });
    let corpo: { erro?: string } | null = null;
    try {
      corpo = JSON.parse(resposta.corpo) as { erro?: string };
    } catch {
      corpo = null;
    }
    if (resposta.status < 200 || resposta.status >= 300) throw new WhatsAppError(`Ponte de ações respondeu ${resposta.status}`, resposta.status, corpo?.erro ?? undefined);
    const r = z.object({ id: z.string().min(1).max(128), jid: z.string().max(80) }).safeParse(corpo);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Postar no meu status, só para a lista de contatos (a agenda). Texto (com cor e fonte) ou foto/vídeo com legenda. */
  async postarStatus(
    telefone: string,
    s: { contatos: string[]; texto?: string; fundo?: string; fonte?: number; arquivo?: { tipo: "imagem" | "video"; mimetype: string; conteudo: Buffer } },
  ): Promise<{ id: string; contatos: number }> {
    const d = await this.chamar(
      {
        telefone,
        acao: "status",
        contatos: s.contatos,
        ...(s.texto ? { texto: s.texto } : {}),
        ...(s.fundo ? { fundo: s.fundo } : {}),
        ...(s.fonte !== undefined ? { fonte: s.fonte } : {}),
        ...(s.arquivo ? { arquivo: { tipo: s.arquivo.tipo, mimetype: s.arquivo.mimetype, base64: s.arquivo.conteudo.toString("base64") } } : {}),
      },
      180_000,
    );
    const r = z.object({ id: z.string().max(128), contatos: z.number() }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Apagar o meu status: a revogação vai aos contatos da lista (a agenda) e aos meus outros aparelhos. */
  async apagarStatus(telefone: string, s: { id: string; contatos: string[] }): Promise<void> {
    await this.chamar({ telefone, acao: "apagar-status", id: s.id, contatos: s.contatos }, 120_000);
  }

  /** Quem recebeu e quem leu (segundos) as minhas mensagens nos grupos; null = a ponte não sabe. */
  async recibos(telefone: string, ids: string[]): Promise<Record<string, Array<{ quem: string; entregue: number | null; lida: number | null }> | null>> {
    const d = await this.chamar({ telefone, acao: "recibos", ids: ids.slice(0, 50) }, 15_000);
    const r = z
      .object({ recibos: z.record(z.string(), z.array(z.object({ quem: z.string().max(80), entregue: z.number().nullable(), lida: z.number().nullable() })).max(1100).nullable()) })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data.recibos;
  }

  /** Voto numa enquete (a escolha inteira; vazia tira o voto). */
  async votar(telefone: string, v: { jid: string; enqueteId: string; deMim: boolean; autor: string | null; segredo: string; opcoes: string[] }): Promise<void> {
    await this.chamar({ telefone, acao: "votar", ...v }, 30_000);
  }

  /**
   * Tocar numa opção de uma mensagem de empresa (robô de atendimento): a resposta no formato do
   * WhatsApp (lista, botões, modelo ou fluxo), citando a mensagem. `autor` só no grupo.
   */
  async responderOpcao(
    telefone: string,
    r: {
      jid: string;
      mensagemId: string;
      autor: string | null;
      citadaTexto: string | null;
      formato: "botoes" | "lista" | "modelo" | "fluxo";
      opcaoId: string;
      texto: string;
      descricao?: string;
      indice?: number;
      lista?: boolean;
      expiracao?: number | null;
    },
  ): Promise<{ id: string; jid: string }> {
    const { expiracao, ...resto } = r;
    const d = await this.chamar({ telefone, acao: "responder-opcao", ...resto, ...(expiracao ? { expiracao } : {}) }, 30_000);
    const p = z.object({ id: z.string().min(1).max(128), jid: z.string().max(80) }).safeParse(d);
    if (!p.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return p.data;
  }

  /** Etiquetas, as conversas de cada uma e respostas rápidas (a ponte guarda por 5 min). */
  async comercial(telefone: string, recarregar = false): Promise<ContaComercial> {
    const d = await this.chamar({ telefone, acao: "comercial", recarregar }, 90_000);
    const r = z
      .object({
        etiquetas: z.array(z.object({ id: z.string().max(12), nome: z.string().max(60), cor: z.number().int().min(0).max(19).catch(0), predefinida: z.boolean() })).max(200),
        porConversa: z.record(z.string().max(80), z.array(z.string().max(12)).max(50)),
        respostas: z.array(z.object({ id: z.string().max(16), atalho: z.string().max(25), mensagem: z.string().max(4096) })).max(500),
      })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  async etiquetar(telefone: string, jid: string, etiqueta: string, marcar: boolean): Promise<void> {
    await this.chamar({ telefone, acao: "etiquetar", jid, etiqueta, marcar }, 30_000);
  }

  async criarEtiqueta(telefone: string, nome: string, cor: number): Promise<{ id: string }> {
    const d = await this.chamar({ telefone, acao: "criar-etiqueta", nome, cor }, 90_000);
    const r = z.object({ id: z.string().max(12) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Criar/editar (com id) ou apagar uma resposta rápida. */
  async respostaRapida(telefone: string, r: { id?: string | null; atalho?: string; mensagem?: string; apagar?: boolean }): Promise<void> {
    await this.chamar({ telefone, acao: "resposta-rapida", ...r }, 30_000);
  }

  /** A lista de bloqueados da conta (JIDs de pessoa). */
  async bloqueados(telefone: string): Promise<string[]> {
    const d = await this.chamar({ telefone, acao: "bloqueados" }, 20_000);
    const r = z.object({ bloqueados: z.array(z.string().regex(/^\d{5,20}@(s\.whatsapp\.net|lid)$/)).max(5000) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data.bloqueados;
  }

  async bloquear(telefone: string, jid: string, bloquear: boolean): Promise<void> {
    await this.chamar({ telefone, acao: "bloquear", jid, bloquear }, 20_000);
  }

  /** Apaga a conversa com uma pessoa em todos os aparelhos (precisa da última mensagem dela; em: ms desde 1970). */
  async apagarConversa(telefone: string, jid: string, ultima: { id: string; fromMe: boolean; em: number }): Promise<void> {
    await this.chamar({ telefone, acao: "apagar-conversa", jid, ultima }, 30_000);
  }

  /** Silenciar até (ms desde 1970), para sempre (-1) ou deixar de silenciar (null); vale no celular também. */
  async silenciar(telefone: string, jid: string, ate: number | null): Promise<void> {
    await this.chamar({ telefone, acao: "silenciar", jid, ate }, 30_000);
  }

  /** As conversas silenciadas no celular (até quando; -1 = sempre). */
  async silenciadas(telefone: string): Promise<{ silenciadas: Array<{ jid: string; ate: number }>; completa: boolean }> {
    const d = await this.chamar({ telefone, acao: "silenciadas" }, 90_000);
    const r = z.object({ silenciadas: z.array(z.object({ jid: z.string().max(80), ate: z.number() })).max(5000), versao: z.number().optional() }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    // Sem versão (a coleção não veio), a lista não é completa: só acrescenta.
    return { silenciadas: r.data.silenciadas, completa: (r.data.versao ?? 0) > 0 };
  }

  /**
   * Ligações do celular (0108): as do histórico do pareamento (só números pareados com o
   * patch-historico-ligacoes) e as do app state (as que terminaram depois da conexão). Só leitura.
   */
  async ligacoes(telefone: string): Promise<{ ligacoes: LigacaoDoCelular[]; doHistorico: number }> {
    const d = await this.chamar({ telefone, acao: "ligacoes" }, 90_000);
    const r = z
      .object({
        ligacoes: z
          .array(
            z.object({
              callId: z.string().regex(/^[A-Za-z0-9_.:-]{4,128}$/),
              jid: z.string().regex(/^\d{5,20}@(s\.whatsapp\.net|lid)$/),
              recebida: z.boolean(),
              video: z.boolean(),
              resultado: z.enum(["atendida", "perdida", "recusada", "nao_atendida", "atendida_em_outro", "falhou"]),
              inicio: z.number().int().positive(),
              duracao: z.number().int().min(0).max(172_800),
            }),
          )
          .max(10_000),
        doHistorico: z.number().int().min(0),
      })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Arquivar/desarquivar ou marcar como lida/não lida também no celular (a última mensagem da conversa). */
  async arquivar(telefone: string, jid: string, arquivar: boolean, ultima: { id: string; fromMe: boolean; em: number }): Promise<void> {
    await this.chamar({ telefone, acao: "arquivar", jid, arquivar, ultima }, 30_000);
  }

  async marcarLida(telefone: string, jid: string, lida: boolean, ultima: { id: string; fromMe: boolean; em: number }): Promise<void> {
    await this.chamar({ telefone, acao: "marcar-lida", jid, lida, ultima }, 30_000);
  }

  /** Mensagens temporárias: 86400, 604800 ou 7776000 segundos; 0 desliga. */
  async temporarias(telefone: string, jid: string, segundos: number): Promise<void> {
    await this.chamar({ telefone, acao: "temporarias", jid, segundos }, 30_000);
  }

  /** Envio numa conversa com mensagens temporárias (com a expiração, que a Evolution não põe). */
  async enviar(
    telefone: string,
    jid: string,
    expiracao: number,
    conteudo: {
      texto?: string;
      arquivo?: { tipo: "imagem" | "video" | "documento"; mimetype: string; nome: string; conteudo: Buffer };
      citada?: { id: string; fromMe: boolean; jid?: string | null; participante?: string | null; texto?: string | null };
    },
  ): Promise<{ id: string; jid: string }> {
    const d = await this.chamar(
      {
        telefone,
        acao: "enviar",
        jid,
        expiracao,
        texto: conteudo.texto ?? "",
        ...(conteudo.arquivo ? { arquivo: { tipo: conteudo.arquivo.tipo, mimetype: conteudo.arquivo.mimetype, nome: conteudo.arquivo.nome, base64: conteudo.arquivo.conteudo.toString("base64") } } : {}),
        ...(conteudo.citada ? { citada: conteudo.citada } : {}),
      },
      120_000,
    );
    const r = z.object({ id: z.string().min(1).max(128), jid: z.string().max(80) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data;
  }

  /** Confirmação de leitura (✓✓ azul) das mensagens recebidas; o WhatsApp respeita a privacidade da conta. */
  async ler(telefone: string, jid: string, mensagens: Array<{ id: string; participante?: string | null }>): Promise<void> {
    if (!mensagens.length) return;
    await this.chamar({ telefone, acao: "ler", jid, mensagens: mensagens.slice(0, 100).map((m) => ({ id: m.id, ...(m.participante ? { participante: m.participante } : {}) })) }, 15_000);
  }

  /** A imagem de uma figurinha favorita do celular (até 1 MB) e, se ela tem, o som (até 1 MB). */
  async figurinha(telefone: string, id: string): Promise<{ mimetype: string; conteudo: Buffer; som?: { mimetype: string; conteudo: Buffer; segundos: number | null } }> {
    const d = await this.chamar({ telefone, acao: "figurinha", id }, 45_000);
    const r = z
      .object({
        mimetype: z.string().max(60),
        base64: z.string().max(1_500_000),
        som: z.object({ mimetype: z.string().max(60), base64: z.string().max(1_400_000), segundos: z.number().int().min(1).max(30).nullable() }).optional(),
      })
      .safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    const som = r.data.som;
    return { mimetype: r.data.mimetype, conteudo: Buffer.from(r.data.base64, "base64"), ...(som ? { som: { mimetype: som.mimetype, conteudo: Buffer.from(som.base64, "base64"), segundos: som.segundos } } : {}) };
  }

  /** Conta comercial: descrição, endereço, e-mail e sites (só os preenchidos mudam). */
  perfilComercial(telefone: string, dados: { descricao?: string; endereco?: string; email?: string; sites?: string[] }) {
    return this.chamar({ telefone, acao: "perfil-comercial", ...dados }).then(() => undefined);
  }

  salvarContato(telefone: string, jid: string, nome: string) {
    return this.chamar({ telefone, acao: "contato", jid, nome }).then(() => undefined);
  }

  fixarConversa(telefone: string, jid: string, fixar: boolean) {
    return this.chamar({ telefone, acao: "fixar-conversa", jid, fixar }).then(() => undefined);
  }

  favoritar(telefone: string, jid: string, id: string, fromMe: boolean, favorita: boolean) {
    return this.chamar({ telefone, acao: "favoritar", jid, id, fromMe, favorita }).then(() => undefined);
  }

  fixarMensagem(telefone: string, jid: string, m: { id: string; fromMe: boolean; participante?: string | null }, fixar: boolean) {
    return this.chamar({ telefone, acao: "fixar-mensagem", jid, id: m.id, fromMe: m.fromMe, participante: m.participante ?? null, fixar }).then(() => undefined);
  }
}
