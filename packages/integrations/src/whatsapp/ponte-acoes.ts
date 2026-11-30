import { z } from "zod";

import { WhatsAppError } from "./tipos.ts";

/**
 * Cliente da ponte de ações do Omni dentro da Evolution (experiments/whatsapp-chamada/
 * evolution-bridge/acoes.mjs): a agenda do celular (só os contatos salvos, com o nome salvo),
 * adicionar contato (salva no celular), fixar conversa, favoritar e fixar mensagem. Rede
 * interna do compose, com token; a linha é achada pelo telefone do número.
 */

export type ContatoSalvo = { jid: string; lid: string | null; telefone: string | null; nome: string };
/** O que o WhatsApp mandou na leitura (o Baileys não devolve erro quando a coleção falha). */
export type DiagnosticoDaAgenda = Record<string, number | null>;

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
    } catch {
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

  /** Figurinhas favoritas do celular (lidas do app state; a ponte guarda por 10 min). */
  async figurinhas(telefone: string, recarregar = false): Promise<Array<{ id: string; mimetype: string; animada: boolean }>> {
    const d = await this.chamar({ telefone, acao: "figurinhas", recarregar }, 60_000);
    const r = z.object({ figurinhas: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9+/=_-]{4,120}$/), mimetype: z.string().max(60), animada: z.boolean() }).loose()).max(500) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return r.data.figurinhas.map(({ id, mimetype, animada }) => ({ id, mimetype, animada }));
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

  /** Confirmação de leitura (✓✓ azul) das mensagens recebidas; o WhatsApp respeita a privacidade da conta. */
  async ler(telefone: string, jid: string, mensagens: Array<{ id: string; participante?: string | null }>): Promise<void> {
    if (!mensagens.length) return;
    await this.chamar({ telefone, acao: "ler", jid, mensagens: mensagens.slice(0, 100).map((m) => ({ id: m.id, ...(m.participante ? { participante: m.participante } : {}) })) }, 15_000);
  }

  /** A imagem de uma figurinha favorita do celular (até 1 MB). */
  async figurinha(telefone: string, id: string): Promise<{ mimetype: string; conteudo: Buffer }> {
    const d = await this.chamar({ telefone, acao: "figurinha", id }, 30_000);
    const r = z.object({ mimetype: z.string().max(60), base64: z.string().max(1_500_000) }).safeParse(d);
    if (!r.success) throw new WhatsAppError("Resposta inesperada da ponte", 502);
    return { mimetype: r.data.mimetype, conteudo: Buffer.from(r.data.base64, "base64") };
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
