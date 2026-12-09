import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { buscarComTravas, enderecoDoProxy, ImagemIndisponivel } from "../server/email-imagem.ts";
import { getEnv } from "../server/env.ts";
import { exigirModulo } from "../server/modulos.ts";
import { personIdFromRequest } from "../server/session.ts";
import { enviarPeloWhatsApp } from "../server/whatsapp-envio.ts";
import { ErroParaTela } from "./erros.ts";

/**
 * GIFs no WhatsApp do Omni (30/11/2026), como o painel de GIFs do WhatsApp Web: busca no GIPHY pelo
 * servidor (só o termo e o IP do servidor vão ao GIPHY), prévias pelo proxy de imagem (a CSP não
 * libera o GIPHY) e o envio como GIF de verdade (MP4 com gifPlayback, pela ponte). Sem
 * GIPHY_API_KEY, não há GIFs.
 */

async function pessoa(): Promise<string> {
  const id = await personIdFromRequest(getRequest());
  if (!id) throw new ErroParaTela("Sessão expirada. Entre de novo.");
  await exigirModulo(id, "whatsapp");
  return id;
}

const url = z.string().url().max(2000).optional();
const giphyGif = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9]{1,40}$/),
    title: z.string().max(300).optional(),
    images: z
      .object({
        fixed_width_small: z.object({ url, webp: url }).partial().optional(),
        fixed_width: z.object({ url, webp: url, mp4: url }).partial().optional(),
        original_mp4: z.object({ mp4: url }).partial().optional(),
      })
      .loose(),
  })
  .loose();

/** `mp4`: o vídeo que sai no WhatsApp (endereço do GIPHY, só para devolver ao enviar; a tela não o abre). */
export type GifNaTela = { id: string; titulo: string; previa: string; mp4?: string };

/** Só mídia do GIPHY (o servidor baixa com as travas de rede). */
const MP4_DO_GIPHY = /^https:\/\/media\d*\.giphy\.com\//;
const mp4De = (g: z.infer<typeof giphyGif>) => {
  const u = g.images.fixed_width?.mp4 ?? g.images.original_mp4?.mp4;
  return u && MP4_DO_GIPHY.test(u) ? u : undefined;
};

async function giphy(caminho: string, parametros: Record<string, string>): Promise<unknown> {
  const chave = getEnv().GIPHY_API_KEY;
  if (!chave) throw new ErroParaTela("A busca de GIFs não está ligada neste Omni.");
  const q = new URLSearchParams({ api_key: chave, ...parametros });
  let r: Response;
  try {
    r = await fetch(`https://api.giphy.com/v1/gifs/${caminho}?${q}`, { signal: AbortSignal.timeout(10_000), redirect: "error" });
  } catch {
    throw new ErroParaTela("O GIPHY não respondeu agora. Tente de novo.");
  }
  if (!r.ok) throw new ErroParaTela("O GIPHY não respondeu agora. Tente de novo.");
  return r.json();
}

/** Busca (ou os em alta, sem termo), em português, só os de classificação livre. */
export const buscarGifs = createServerFn({ method: "GET" })
  .validator(z.object({ termo: z.string().trim().max(60).default("") }))
  .handler(async ({ data }): Promise<{ disponivel: boolean; gifs: GifNaTela[] }> => {
    await pessoa();
    if (!getEnv().GIPHY_API_KEY) return { disponivel: false, gifs: [] };
    const d = await giphy(data.termo ? "search" : "trending", { ...(data.termo ? { q: data.termo, lang: "pt" } : {}), limit: "24", rating: "g" });
    const lista = z.object({ data: z.array(z.unknown()).max(50) }).safeParse(d);
    if (!lista.success) throw new ErroParaTela("O GIPHY respondeu fora do esperado.");
    const segredo = getEnv().AUTH_SECRET;
    return {
      disponivel: true,
      gifs: lista.data.data.flatMap((x) => {
        const g = giphyGif.safeParse(x);
        if (!g.success) return [];
        const previa = g.data.images.fixed_width_small?.webp ?? g.data.images.fixed_width_small?.url ?? g.data.images.fixed_width?.webp;
        const mp4 = mp4De(g.data);
        return previa ? [{ id: g.data.id, titulo: g.data.title ?? "GIF", previa: enderecoDoProxy(segredo, previa), ...(mp4 ? { mp4 } : {}) }] : [];
      }),
    };
  });

/**
 * Manda o GIF na conversa (o MP4 do GIPHY, baixado pelo servidor com as travas de rede). Com o
 * endereço que a busca trouxe, não consulta o GIPHY de novo (09/12/2026: uma ida a menos no envio).
 */
export const enviarGif = createServerFn({ method: "POST" })
  .validator(z.object({ chatId: z.uuid(), id: z.string().regex(/^[A-Za-z0-9]{1,40}$/), mp4: z.string().max(2000).regex(MP4_DO_GIPHY).optional() }))
  .handler(async ({ data }): Promise<{ modo: "ensaio" | "real" }> => {
    const personId = await pessoa();
    let mp4 = data.mp4;
    if (!mp4) {
      const g = giphyGif.safeParse((z.object({ data: z.unknown() }).safeParse(await giphy(data.id, {})).data ?? { data: null }).data);
      mp4 = g.success ? mp4De(g.data) : undefined;
    }
    if (!mp4) throw new ErroParaTela("Este GIF não pode ser enviado.");
    let video: Buffer;
    try {
      video = (await buscarComTravas(mp4, { aceita: (t) => t === "video/mp4", maxBytes: 16 * 1024 * 1024, accept: "video/mp4" })).conteudo;
    } catch (error) {
      if (error instanceof ImagemIndisponivel) throw new ErroParaTela("Não foi possível baixar o GIF agora. Tente de novo.");
      throw error;
    }
    return enviarPeloWhatsApp(personId, data.chatId, "", { conteudo: video, mimetype: "video/mp4", nome: "gif.mp4", gif: true });
  });
