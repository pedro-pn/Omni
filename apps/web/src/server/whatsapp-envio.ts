import { comoSaiNoWhatsApp, dentroDoLimite, mimetypeDoArquivo, podeSairPeloWhatsApp, saiComoVoz } from "@omni/core";
import { schema, withPerson } from "@omni/db";
import { WhatsAppError } from "@omni/integrations/whatsapp";
import { eq, sql } from "drizzle-orm";
import { createReadStream } from "node:fs";

import { LIMITE_DO_ARQUIVO, MAX_ARQUIVO_WHATSAPP } from "../lib/arquivo-grande.ts";
import { ErroParaTela } from "../lib/erros.ts";
import { ESPERA_DO_ENVIO_MS, reconectando } from "../lib/whatsapp-conexao.ts";
import { getPool } from "./db.ts";
import { getEnv } from "./env.ts";
import { getPonteDeAcoes, getWhatsApp } from "./whatsapp.ts";

/**
 * Envio pelo WhatsApp (só servidor), o mesmo caminho para texto e arquivo:
 * origem só "conversa" (Interno/Gerencial nunca), limite por minuto, registro
 * em whatsapp_outbox (RLS: só quem vê o número, com o número conectado) e,
 * conforme WHATSAPP_ENVIO, ensaio (registra e não sai) ou envio real.
 */

/** `voz`: gravado no Omni, sai como mensagem de voz (não como arquivo de áudio). OGG e AAC saem assim de qualquer jeito (`saiComoVoz`). */
export type ArquivoParaEnviar = {
  conteudo: Buffer;
  mimetype: string;
  nome: string;
  voz?: boolean;
  /** Sai como figurinha (até 1 MB). */
  figurinha?: boolean;
  /** Figurinha com som (18/12/2026): o som já conferido (Ogg Opus ou MP4/M4A, até 1 MB e 30 s); sai pela ponte. */
  som?: { conteudo: Buffer; segundos: number };
  /** MP4 que sai como GIF (toca sozinho, sem som). */
  gif?: boolean;
};

/** Gravação do navegador (Chrome: WebM/Opus; Safari: MP4/AAC). */
export const TIPOS_VOZ = /^audio\/(webm|ogg|mp4|mpeg|aac)$/;

/**
 * Qualquer tipo de arquivo sai, como no WhatsApp (09/12/2026; antes, uma lista fechada recusava ZIP,
 * RAR, DWG…): foto, vídeo e áudio nos formatos do balão, o resto como documento (`comoSaiNoWhatsApp`
 * e `mimetypeDoArquivo` de @omni/core). Até 16 MB por aqui; acima, em partes (arquivo-grande.ts).
 */
export const MAX_ARQUIVO = 16 * 1024 * 1024;

export async function enviarPeloWhatsApp(
  personId: string,
  chatId: string,
  texto: string,
  arquivo?: ArquivoParaEnviar,
  opcoes: {
    citada?: { waId: string; deMim: boolean; autorId?: string | null; texto?: string | null; jid?: string };
    mencoes?: string[];
    mencionarTodos?: boolean;
    /** Enquete, cartão de contato ou localização (o texto é o resumo que fica no registro do envio). */
    especial?:
      | { tipo: "enquete"; pergunta: string; opcoes: string[]; multipla: boolean }
      | { tipo: "contato"; contatos: Array<{ nome: string; telefone: string }> }
      | { tipo: "localizacao"; lat: number; lng: number; nome: string | null; endereco: string | null }
      /** Opção tocada numa mensagem de empresa: sai pela ponte, no formato de resposta do WhatsApp (o texto é o da opção). */
      | {
          tipo: "opcao";
          formato: "botoes" | "lista" | "modelo" | "fluxo";
          mensagemId: string;
          autor: string | null;
          citadaTexto: string | null;
          opcaoId: string;
          descricao?: string;
          indice?: number;
          lista: boolean;
        };
  } = {},
): Promise<{ modo: "ensaio" | "real" }> {
  if (!podeSairPeloWhatsApp("conversa")) throw new ErroParaTela("Envio não permitido.");
  const modo = getEnv().WHATSAPP_ENVIO;
  if (modo === "desligado") throw new ErroParaTela("O envio pelo WhatsApp está desligado neste ambiente.");
  if (arquivo?.voz && (!TIPOS_VOZ.test(arquivo.mimetype) || arquivo.conteudo.length > MAX_ARQUIVO || !arquivo.conteudo.length)) {
    throw new ErroParaTela("Áudio não aceito: grave de novo (até 16 MB).");
  }
  if (arquivo?.figurinha && (!/^image\/(webp|png|jpeg)$/.test(arquivo.mimetype) || arquivo.conteudo.length > 1024 * 1024 || !arquivo.conteudo.length)) {
    throw new ErroParaTela("Figurinha não aceita: use uma imagem de até 1 MB.");
  }
  if (arquivo && !arquivo.voz && !arquivo.figurinha) {
    if (!arquivo.conteudo.length) throw new ErroParaTela(`${arquivo.nome}: o arquivo está vazio.`);
    if (arquivo.conteudo.length > MAX_ARQUIVO) throw new ErroParaTela(`${arquivo.nome}: grande demais para enviar assim (até 16 MB).`);
  }
  // Voz e figurinha já vêm conferidas; o resto com o tipo no nome de sempre (ou pela extensão).
  const mimetype = !arquivo ? "" : arquivo.voz || arquivo.figurinha ? arquivo.mimetype : mimetypeDoArquivo(arquivo.mimetype, arquivo.nome);
  // Voz encaminhada ou anexada: como arquivo, o áudio não aparecia no celular de quem recebia (28/12/2026).
  const voz = Boolean(arquivo && !arquivo.figurinha && (arquivo.voz || saiComoVoz(mimetype)));
  const { saida, alvo } = await registrarSaida(personId, chatId, texto, modo, arquivo ? { nome: arquivo.nome, mimetype, tamanho: arquivo.conteudo.length } : null);
  if (modo === "ensaio") return { modo };
  const w = getWhatsApp();
  const para = alvo.grupo ? alvo.jid : (alvo.telefone ?? alvo.jid);
  try {
    if (!w) throw new WhatsAppError("WhatsApp não configurado", 503, "indisponivel");
    // Conversa com pessoa com mensagens temporárias: a Evolution não põe a expiração (a mensagem não
    // sumiria do outro lado); texto, foto, vídeo e documento saem pela ponte, com ela. Voz e
    // figurinha seguem pela Evolution.
    const ponte = getPonteDeAcoes();
    const como = arquivo && !voz && !arquivo.figurinha ? comoSaiNoWhatsApp(mimetype) : null;
    const tipoNaPonte = !arquivo ? null : !como || como === "audio" ? undefined : como;
    const pelaPonte = !alvo.grupo && alvo.temporarias && ponte && alvo.linha && tipoNaPonte !== undefined;
    const e = opcoes.especial;
    // GIF: pela ponte (a Evolution manda o vídeo sem o gifPlayback); sem ela, vai como vídeo.
    const gifPelaPonte = arquivo?.gif && ponte && alvo.linha;
    // Figurinha com som: só a ponte manda (a Evolution não conhece o som da figurinha).
    if (arquivo?.figurinha && arquivo.som && (!ponte || !alvo.linha)) throw new WhatsAppError("Ponte de ações indisponível", 503, "indisponivel");
    const jidDaPonte = alvo.grupo ? alvo.jid : alvo.telefone ? `${alvo.telefone}@s.whatsapp.net` : alvo.jid;
    // Opção de mensagem de empresa: só a ponte manda a resposta no formato que o robô lê.
    if (e?.tipo === "opcao" && (!ponte || !alvo.linha)) throw new WhatsAppError("Ponte de ações indisponível", 503, "indisponivel");
    const enviada = e?.tipo === "opcao"
      ? await ponte!.responderOpcao(alvo.linha!, {
          jid: jidDaPonte,
          mensagemId: e.mensagemId,
          autor: alvo.grupo ? e.autor : null,
          citadaTexto: e.citadaTexto,
          formato: e.formato,
          opcaoId: e.opcaoId,
          texto,
          ...(e.descricao ? { descricao: e.descricao } : {}),
          ...(e.indice !== undefined ? { indice: e.indice } : {}),
          lista: e.lista,
          expiracao: alvo.grupo ? null : alvo.temporarias,
        })
      : arquivo?.figurinha && arquivo.som
      ? await ponte!.enviarFigurinhaComSom(alvo.linha!, jidDaPonte, { imagem: arquivo.conteudo, som: arquivo.som.conteudo, segundos: arquivo.som.segundos, expiracao: alvo.grupo ? null : alvo.temporarias })
      : gifPelaPonte
      ? await ponte.enviarGif(alvo.linha!, jidDaPonte, arquivo.conteudo, { legenda: texto || undefined, expiracao: alvo.grupo ? null : alvo.temporarias })
      : e
      ? e.tipo === "enquete"
        ? await w.whatsapp.enviarEnquete(alvo.instancia, para, e)
        : e.tipo === "contato"
          ? await w.whatsapp.enviarContato(alvo.instancia, para, e.contatos)
          : await w.whatsapp.enviarLocalizacao(alvo.instancia, para, e)
      : pelaPonte
      ? await ponte.enviar(alvo.linha!, alvo.telefone ? `${alvo.telefone}@s.whatsapp.net` : alvo.jid, alvo.temporarias!, {
          texto,
          ...(arquivo && tipoNaPonte ? { arquivo: { tipo: tipoNaPonte, mimetype, nome: arquivo.nome, conteudo: arquivo.conteudo } } : {}),
          ...(opcoes.citada
            ? { citada: { id: opcoes.citada.waId, fromMe: opcoes.citada.deMim, jid: opcoes.citada.jid ?? null, participante: opcoes.citada.jid && !opcoes.citada.deMim ? (opcoes.citada.autorId ?? null) : null, texto: opcoes.citada.texto ?? null } }
            : {}),
        })
      : arquivo?.figurinha
      ? await w.whatsapp.enviarFigurinha(alvo.instancia, para, arquivo.conteudo)
      : arquivo && voz
      ? await w.whatsapp.enviarAudio(alvo.instancia, para, arquivo.conteudo)
      : arquivo
        ? await w.whatsapp.enviarArquivo(alvo.instancia, para, { conteudo: arquivo.conteudo, mimetype, nome: arquivo.nome, legenda: texto || undefined, tipo: como ?? undefined })
        : await w.whatsapp.enviarTexto(alvo.instancia, para, texto, {
            ...(opcoes.citada
              ? {
                  citada: {
                    // Responder em particular: a citada é do grupo (o JID dele e quem escreveu).
                    remoteJid: opcoes.citada.jid ?? alvo.jid,
                    fromMe: opcoes.citada.deMim,
                    id: opcoes.citada.waId,
                    participant: (alvo.grupo || opcoes.citada.jid) && !opcoes.citada.deMim ? (opcoes.citada.autorId ?? null) : null,
                    texto: opcoes.citada.texto ?? null,
                  },
                }
              : {}),
            ...(alvo.grupo && opcoes.mencoes?.length ? { mencoes: opcoes.mencoes } : {}),
            ...(alvo.grupo && opcoes.mencionarTodos ? { mencionarTodos: true } : {}),
          });
    await withPerson(getPool(), personId, (db) => db.update(schema.whatsappOutbox).set({ status: "enviada", waId: enviada.id }).where(eq(schema.whatsappOutbox.id, saida)));
    await avisarEnvio(personId, chatId, "enviada");
    return { modo };
  } catch (error) {
    await withPerson(getPool(), personId, (db) =>
      db.update(schema.whatsappOutbox).set({ status: "erro", error: error instanceof WhatsAppError ? (error.code ?? String(error.status)) : "erro" }).where(eq(schema.whatsappOutbox.id, saida)),
    );
    await avisarEnvio(personId, chatId, "erro");
    throw new ErroParaTela("A mensagem não saiu. Confira se o número está conectado e tente de novo.");
  }
}

/**
 * Registra o envio em whatsapp_outbox (RLS: só quem responde pelo número, com ele conectado), depois
 * de conferir a conversa e o limite por minuto. Devolve o registro e para onde a mensagem vai.
 */
/**
 * A conversa sobe na lista na hora do envio (02/12/2026), por qualquer caminho que passe por aqui
 * (caixa, encaminhar, compartilhar contato, figurinha, GIF, enquete, localização, áudio, arquivo): as
 * telas de quem enviou recebem o aviso (eventos.ts → `marcarEnvio`) antes de o WhatsApp confirmar a
 * mensagem pelo webhook, que é o que a põe na conversa e na ordem do servidor. Canal próprio, porque
 * o `omni_whatsapp` também vira notificação no celular (worker). Só identificadores no aviso.
 */
async function avisarEnvio(personId: string, chatId: string, fase: "inicio" | "enviada" | "erro") {
  await getPool()
    .query("SELECT pg_notify('omni_whatsapp_envio', $1)", [JSON.stringify({ personId, chatId, fase })])
    .catch(() => undefined);
}

/**
 * O número caiu há pouco e a Evolution está reconectando (lib/whatsapp-conexao.ts): espera a volta
 * (até ESPERA_DO_ENVIO_MS) em vez de recusar o envio. Conectado, desconectado de fato ou passado o
 * tempo, segue: o registro em whatsapp_outbox confere de novo (RLS) e recusa se não conectou.
 */
async function esperarReconexao(personId: string, chatId: string): Promise<void> {
  const limite = Date.now() + ESPERA_DO_ENVIO_MS;
  for (;;) {
    const [n] = await withPerson(getPool(), personId, (db) =>
      db
        .select({ status: schema.whatsappNumbers.status, desde: schema.whatsappNumbers.statusAt, telefone: schema.whatsappNumbers.phone })
        .from(schema.whatsappChats)
        .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
        .where(eq(schema.whatsappChats.id, chatId)),
    );
    if (!reconectando(n) || Date.now() >= limite) return;
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

async function registrarSaida(personId: string, chatId: string, texto: string, modo: "ensaio" | "real", arquivo: { nome: string; mimetype: string; tamanho: number } | null) {
  await esperarReconexao(personId, chatId);
  const r = await registrarNaSaida(personId, chatId, texto, modo, arquivo);
  // Em ensaio a mensagem não sai (nem volta pelo webhook): a conversa fica no alto só um instante.
  await avisarEnvio(personId, chatId, modo === "ensaio" ? "enviada" : "inicio");
  return r;
}

async function registrarNaSaida(personId: string, chatId: string, texto: string, modo: "ensaio" | "real", arquivo: { nome: string; mimetype: string; tamanho: number } | null) {
  return withPerson(getPool(), personId, async (db) => {
    const [conversa] = await db
      .select({
        jid: schema.whatsappChats.jid,
        telefone: schema.whatsappChats.phone,
        grupo: schema.whatsappChats.isGroup,
        numberId: schema.whatsappChats.numberId,
        instancia: schema.whatsappNumbers.instanceName,
        linha: schema.whatsappNumbers.phone,
        temporarias: schema.whatsappChats.ephemeralSeconds,
      })
      .from(schema.whatsappChats)
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      .where(eq(schema.whatsappChats.id, chatId));
    if (!conversa) throw new ErroParaTela("Conversa não encontrada.");
    // Contato identificado só por @lid (sem número): o WhatsApp não aceita envio por esse identificador.
    if (!conversa.grupo && !conversa.telefone && conversa.jid.endsWith("@lid")) throw new ErroParaTela("Este contato não mostra o número. Responda pelo celular.");
    const minuto = new Date(Date.now() - 60_000);
    const [contagem] = (
      await db.execute<{ pessoa: number; numero: number }>(sql`
        SELECT count(*) FILTER (WHERE o.person_id = ${personId}::uuid)::int AS pessoa, count(*)::int AS numero
          FROM whatsapp_outbox o JOIN whatsapp_chats c ON c.id = o.chat_id
         WHERE c.number_id = ${conversa.numberId}::uuid AND o.created_at >= ${minuto}`)
    ).rows;
    if (!dentroDoLimite(contagem ?? { pessoa: 0, numero: 0 })) throw new ErroParaTela("Muitas mensagens em pouco tempo. Espere um minuto.");
    try {
      const [registro] = await db
        .insert(schema.whatsappOutbox)
        .values({
          chatId,
          personId,
          body: texto,
          mode: modo,
          ...(arquivo ? { fileName: arquivo.nome, fileMime: arquivo.mimetype, fileSize: arquivo.tamanho } : {}),
        })
        .returning({ id: schema.whatsappOutbox.id });
      return { saida: registro!.id, alvo: conversa };
    } catch {
      throw new ErroParaTela("Você não pode responder por este número (ou ele está desconectado).");
    }
  });
}

/** Antes de subir um arquivo grande: a conversa existe para a pessoa, o número está conectado e o contato aceita envio. */
export async function conferirConversaParaArquivo(personId: string, chatId: string): Promise<void> {
  if (!podeSairPeloWhatsApp("conversa")) throw new ErroParaTela("Envio não permitido.");
  const modo = getEnv().WHATSAPP_ENVIO;
  if (modo === "desligado") throw new ErroParaTela("O envio pelo WhatsApp está desligado neste ambiente.");
  if (modo === "real" && !getPonteDeAcoes()) throw new ErroParaTela("Arquivos acima de 16 MB ainda não saem por este ambiente.");
  await esperarReconexao(personId, chatId);
  const [c] = await withPerson(getPool(), personId, (db) =>
    db
      .select({ jid: schema.whatsappChats.jid, telefone: schema.whatsappChats.phone, grupo: schema.whatsappChats.isGroup, status: schema.whatsappNumbers.status, responde: sql<boolean>`app.ve_numero_whatsapp(${schema.whatsappNumbers.id})` })
      .from(schema.whatsappChats)
      .innerJoin(schema.whatsappNumbers, eq(schema.whatsappNumbers.id, schema.whatsappChats.numberId))
      .where(eq(schema.whatsappChats.id, chatId)),
  );
  if (!c) throw new ErroParaTela("Conversa não encontrada.");
  // A mesma regra da tela para "pode responder" (o registro do envio confere de novo no fim).
  if (!c.responde || c.status !== "conectado") throw new ErroParaTela("Você não pode responder por este número (ou ele está desconectado).");
  if (!c.grupo && !c.telefone && c.jid.endsWith("@lid")) throw new ErroParaTela("Este contato não mostra o número. Responda pelo celular.");
}

/** Arquivo grande pronto no disco (arquivos-grandes.ts): o caminho e o tamanho conferido. */
export type ArquivoGrande = { caminho: string; tamanho: number; mimetype: string; nome: string };

/**
 * Arquivo acima de 16 MB e até 2 GB (02/12/2026): sai como documento (o WhatsApp aceita documento
 * de até 2 GB e não comprime) pela ponte de ações, lido do disco em fluxo — a Evolution só aceitaria
 * em base64. Mesmas travas do envio de sempre; em ensaio, registra e não sai.
 */
export async function enviarArquivoGrande(personId: string, chatId: string, legenda: string, arquivo: ArquivoGrande): Promise<{ modo: "ensaio" | "real" }> {
  if (!podeSairPeloWhatsApp("conversa")) throw new ErroParaTela("Envio não permitido.");
  const modo = getEnv().WHATSAPP_ENVIO;
  if (modo === "desligado") throw new ErroParaTela("O envio pelo WhatsApp está desligado neste ambiente.");
  if (arquivo.tamanho <= MAX_ARQUIVO || arquivo.tamanho > MAX_ARQUIVO_WHATSAPP) throw new ErroParaTela(`${arquivo.nome}: grande demais (até ${LIMITE_DO_ARQUIVO}).`);
  const mimetype = mimetypeDoArquivo(arquivo.mimetype, arquivo.nome);
  const ponte = getPonteDeAcoes();
  if (modo === "real" && !ponte) throw new ErroParaTela("Arquivos acima de 16 MB ainda não saem por este ambiente.");
  const { saida, alvo } = await registrarSaida(personId, chatId, legenda, modo, { nome: arquivo.nome, mimetype, tamanho: arquivo.tamanho });
  if (modo === "ensaio") return { modo };
  try {
    if (!ponte || !alvo.linha) throw new WhatsAppError("Ponte ou linha indisponível", 503, "indisponivel");
    const jid = alvo.grupo ? alvo.jid : alvo.telefone ? `${alvo.telefone}@s.whatsapp.net` : alvo.jid;
    const enviada = await ponte.enviarArquivo(alvo.linha, jid, {
      corpo: createReadStream(arquivo.caminho),
      tamanho: arquivo.tamanho,
      mimetype,
      nome: arquivo.nome,
      legenda: legenda || undefined,
      expiracao: alvo.grupo ? null : alvo.temporarias,
    });
    await withPerson(getPool(), personId, (db) => db.update(schema.whatsappOutbox).set({ status: "enviada", waId: enviada.id }).where(eq(schema.whatsappOutbox.id, saida)));
    await avisarEnvio(personId, chatId, "enviada");
    return { modo };
  } catch (error) {
    await withPerson(getPool(), personId, (db) =>
      db.update(schema.whatsappOutbox).set({ status: "erro", error: error instanceof WhatsAppError ? (error.code ?? String(error.status)) : "erro" }).where(eq(schema.whatsappOutbox.id, saida)),
    );
    await avisarEnvio(personId, chatId, "erro");
    throw new ErroParaTela("O arquivo não saiu. Confira se o número está conectado e tente de novo.");
  }
}
