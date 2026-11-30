import { useCallback, useEffect, useRef } from "react";

import { presencaNaConversa } from "../../lib/presenca-fns.ts";
import { receberPresenca, textoDaPresenca, usePresencas } from "../../lib/presenca.ts";
import { useRascunho } from "../../lib/rascunhos.ts";

/**
 * Presença como no WhatsApp Web (30/11/2026). Com a conversa aberta e a janela em foco, a tela avisa
 * "online" a cada 20 s (a ponte volta a "offline" sozinha se a aba fechar) e acompanha quem está na
 * conversa; ao sair da janela, "ausente". Enquanto a pessoa escreve, "digitando" (no máximo a cada
 * 8 s) e "pausado" 5 s depois de parar. Tudo só com o envio real e pelo número da própria pessoa: o
 * servidor responde `real: false` e a tela para de avisar.
 */

const RENOVAR_MS = 20_000;
let real: boolean | null = null;

function emFoco() {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Liga a presença enquanto a conversa está aberta; traz a última presença de quem está nela. */
export function usePresencaNaConversa(chatId: string) {
  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const online = () =>
      presencaNaConversa({ data: { chatId, estado: "online" } })
        .then((r) => {
          if (!vivo) return;
          real = r.real;
          for (const p of r.presencas) receberPresenca(chatId, p);
          if (!r.real && timer) {
            clearInterval(timer);
            timer = null;
          }
        })
        .catch(() => undefined);
    void online();
    if (real !== false) timer = setInterval(() => emFoco() && void online(), RENOVAR_MS);
    const mudou = () => {
      if (real === false) return;
      if (emFoco()) void online();
      else void presencaNaConversa({ data: { estado: "ausente" } }).catch(() => undefined);
    };
    window.addEventListener("focus", mudou);
    window.addEventListener("blur", mudou);
    document.addEventListener("visibilitychange", mudou);
    return () => {
      vivo = false;
      if (timer) clearInterval(timer);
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
      void presencaNaConversa({ data: { chatId, estado } }).catch(() => undefined);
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
