import { useCallback, useEffect, useRef } from "react";

import { presencaNaConversa } from "../../lib/presenca-fns.ts";
import { receberPresenca, textoDaPresenca, usePresencas } from "../../lib/presenca.ts";
import { useRascunho } from "../../lib/rascunhos.ts";
import { Ritmo } from "../../lib/ritmo.ts";

/**
 * Presença como no WhatsApp Web (30/11/2026). Com a conversa aberta e a janela em foco, a tela avisa
 * "online" a cada 20 s (a ponte volta a "offline" sozinha se a aba fechar) e acompanha quem está na
 * conversa; ao sair da janela, "ausente". Enquanto a pessoa escreve, "digitando" (no máximo a cada
 * 8 s) e "pausado" 5 s depois de parar. Tudo só com o envio real e pelo número da própria pessoa: o
 * servidor responde `real: false` e a tela para de avisar.
 *
 * Menos pedidos (03/12/2026; o servidor aceita 60 por minuto, `whatsapp-presenca`): a conversa só
 * avisa depois de ficar aberta 1 s (passar por várias seguidas, pelos atalhos ou arquivando, não
 * avisa cada uma); só a mudança de foco conta (clicar no quadro do e-mail tira o foco da janela, mas
 * não da página) e "ausente" sai 8 s depois de sair, cancelado se a pessoa voltar antes; ao voltar,
 * "online" só se já mandou "ausente" ou o último "online" tem mais de 15 s. E um teto na tela: até 10
 * de uma vez e 40 por minuto; passou, o aviso se perde (a renovação seguinte corrige).
 */
const ABRIR_MS = 1_000;
const AUSENTE_DEPOIS_MS = 8_000;
const VOLTAR_MS = 15_000;

const RENOVAR_MS = 20_000;
let real: boolean | null = null;
let ultimoOnline = 0;
let ausenteEnviado = false;
const ritmo = new Ritmo(10, 40);

/** Manda a presença se couber no teto da tela; senão, nada (null). */
function mandarPresenca(dados: Parameters<typeof presencaNaConversa>[0]["data"]) {
  if (!ritmo.tentar()) return null;
  return presencaNaConversa({ data: dados });
}

function emFoco() {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Liga a presença enquanto a conversa está aberta; traz a última presença de quem está nela. */
export function usePresencaNaConversa(chatId: string) {
  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ausente: ReturnType<typeof setTimeout> | null = null;
    let focado = emFoco();
    const online = () =>
      mandarPresenca({ chatId, estado: "online" })
        ?.then((r) => {
          ultimoOnline = Date.now();
          ausenteEnviado = false;
          if (!vivo) return;
          real = r.real;
          for (const p of r.presencas) receberPresenca(chatId, p);
          if (!r.real && timer) {
            clearInterval(timer);
            timer = null;
          }
        })
        .catch(() => undefined);
    const abrir = setTimeout(() => {
      void online();
      if (real !== false) timer = setInterval(() => emFoco() && void online(), RENOVAR_MS);
    }, ABRIR_MS);
    const mudou = () => {
      if (real === false) return;
      const agora = emFoco();
      if (agora === focado) return;
      focado = agora;
      if (agora) {
        if (ausente) {
          clearTimeout(ausente);
          ausente = null;
        }
        if (ausenteEnviado || Date.now() - ultimoOnline > VOLTAR_MS) void online();
        return;
      }
      ausente ??= setTimeout(() => {
        ausente = null;
        const pedido = mandarPresenca({ estado: "ausente" });
        if (pedido) {
          ausenteEnviado = true;
          void pedido.catch(() => undefined);
        }
      }, AUSENTE_DEPOIS_MS);
    };
    window.addEventListener("focus", mudou);
    window.addEventListener("blur", mudou);
    document.addEventListener("visibilitychange", mudou);
    return () => {
      vivo = false;
      clearTimeout(abrir);
      if (timer) clearInterval(timer);
      if (ausente) clearTimeout(ausente);
      window.removeEventListener("focus", mudou);
      window.removeEventListener("blur", mudou);
      document.removeEventListener("visibilitychange", mudou);
    };
  }, [chatId]);
}

/** "digitando"/"gravando" enquanto a pessoa escreve ou grava, e "pausado" quando para. */
export function useSinalizarEscrita(chatId: string) {
  const ultimo = useRef<{ estado: string; em: number }>({ estado: "pausado", em: 0 });
  const parar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mandar = useCallback(
    (estado: "digitando" | "gravando" | "pausado") => {
      if (real !== true) return;
      const agora = Date.now();
      if (estado === ultimo.current.estado && agora - ultimo.current.em < 8_000) return;
      ultimo.current = { estado, em: agora };
      void mandarPresenca({ chatId, estado })?.catch(() => undefined);
    },
    [chatId],
  );
  useEffect(
    () => () => {
      if (parar.current) clearTimeout(parar.current);
      if (ultimo.current.estado !== "pausado") mandar("pausado");
    },
    [mandar],
  );
  const escrevendo = useCallback(
    (estado: "digitando" | "gravando" = "digitando") => {
      mandar(estado);
      if (parar.current) clearTimeout(parar.current);
      if (estado === "digitando") parar.current = setTimeout(() => mandar("pausado"), 5_000);
    },
    [mandar],
  );
  const parou = useCallback(() => {
    if (parar.current) clearTimeout(parar.current);
    if (ultimo.current.estado !== "pausado") mandar("pausado");
  }, [mandar]);
  return { escrevendo, parou };
}

/** O texto de presença do alto da conversa (ou null). */
export function usePresencaDoAlto(chatId: string, grupo: boolean, nomeDe: (jid: string) => string | null) {
  const lista = usePresencas(chatId);
  return textoDaPresenca(lista, grupo, nomeDe);
}

/**
 * A prévia da conversa na lista, como no WhatsApp: "digitando…" (em verde) enquanto alguém escreve,
 * "Rascunho:" com o texto não enviado, senão a última mensagem.
 */
export function PreviaDaConversa({ chatId, grupo, previa }: { chatId: string; grupo: boolean; previa: string | null }) {
  const lista = usePresencas(chatId);
  const rascunho = useRascunho(chatId);
  const t = textoDaPresenca(lista, grupo, () => null);
  // Na lista, só a ação (o nome de quem escreve no grupo aparece ao abrir a conversa).
  if (t?.escrevendo) return <span className="truncate font-medium text-floresta-texto">{t.texto.endsWith("gravando áudio…") ? "gravando áudio…" : "digitando…"}</span>;
  if (rascunho)
    return (
      <span className="truncate">
        <span className="font-medium text-floresta-texto">Rascunho:</span> {rascunho}
      </span>
    );
  return <span className="truncate">{previa ?? ""}</span>;
}
