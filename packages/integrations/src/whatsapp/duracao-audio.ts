/**
 * Duração do áudio que o WhatsApp manda na própria mensagem (`audioMessage.seconds`), como o WhatsApp
 * mostra antes de tocar (02/12/2026). Módulo à parte para o leitor do webhook (eventos.ts) e o cliente
 * da Evolution (evolution.ts) usarem sem um importar o outro.
 */
const o = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Segundos do áudio (dentro de temporária ou visualização única também); null sem a duração. */
export function segundosDoAudio(mensagem: Record<string, unknown>): number | null {
  let m = mensagem;
  for (let i = 0; i < 4; i += 1) {
    const dentro = o(m.ephemeralMessage).message ?? o(m.viewOnceMessage).message ?? o(m.viewOnceMessageV2).message ?? o(m.viewOnceMessageV2Extension).message;
    if (!dentro || typeof dentro !== "object") break;
    m = dentro as Record<string, unknown>;
  }
  if (!("audioMessage" in m)) return null;
  const segundos = Number(o(m.audioMessage).seconds);
  return Number.isInteger(segundos) && segundos > 0 && segundos <= 86_400 ? segundos : null;
}
