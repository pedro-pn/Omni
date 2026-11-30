import { describe, expect, it } from "vitest";

import { acaoDoAtalho, vizinhaNaLista } from "./atalhos.ts";

const t = (code: string, mods: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; meta: boolean; altGraph: boolean }> = {}, key = "") => ({
  code,
  key: key || code.replace(/^Key/, "").toLowerCase(),
  ctrlKey: Boolean(mods.ctrl),
  altKey: Boolean(mods.alt),
  shiftKey: Boolean(mods.shift),
  metaKey: Boolean(mods.meta),
  altGraph: Boolean(mods.altGraph),
});

describe("atalhos do teclado", () => {
  it("os do WhatsApp Web, pela posição da tecla", () => {
    expect(acaoDoAtalho(t("KeyN", { ctrl: true, alt: true }))).toBe("nova-conversa");
    expect(acaoDoAtalho(t("KeyN", { ctrl: true, alt: true, shift: true }))).toBe("novo-grupo");
    expect(acaoDoAtalho(t("KeyF", { ctrl: true, alt: true, shift: true }))).toBe("pesquisar-na-conversa");
    expect(acaoDoAtalho(t("KeyE", { ctrl: true, alt: true, shift: true }))).toBe("arquivar");
    expect(acaoDoAtalho(t("KeyU", { ctrl: true, alt: true, shift: true }))).toBe("nao-lida");
    expect(acaoDoAtalho(t("KeyM", { ctrl: true, alt: true, shift: true }))).toBe("silenciar");
    expect(acaoDoAtalho(t("KeyE", { ctrl: true, alt: true }))).toBe("emojis");
    expect(acaoDoAtalho(t("KeyG", { ctrl: true, alt: true }))).toBe("gifs");
    expect(acaoDoAtalho(t("IntlRo", { ctrl: true, alt: true }, "/"))).toBe("pesquisar"); // "/" do ABNT2
    expect(acaoDoAtalho(t("Slash", { ctrl: true }, "/"))).toBe("ajuda");
    expect(acaoDoAtalho(t("ArrowDown", { alt: true }, "ArrowDown"))).toBe("proxima");
    expect(acaoDoAtalho(t("Tab", { ctrl: true, alt: true, shift: true }, "Tab"))).toBe("anterior");
  });

  it("AltGr do teclado brasileiro (chega como Ctrl+Alt) digita, não vira atalho; sem Ctrl+Alt, nada", () => {
    expect(acaoDoAtalho(t("KeyQ", { ctrl: true, alt: true, altGraph: true }, "/"))).toBeNull();
    expect(acaoDoAtalho(t("KeyE", { ctrl: true, alt: true, altGraph: true }, "°"))).toBeNull();
    expect(acaoDoAtalho(t("KeyN", { ctrl: true }))).toBeNull();
    expect(acaoDoAtalho(t("KeyN", { ctrl: true, alt: true, meta: true }))).toBeNull();
    expect(acaoDoAtalho(t("KeyZ", { ctrl: true, alt: true }))).toBeNull();
  });

  it("próxima e anterior na ordem da lista, parando nas pontas", () => {
    const ordem = ["a", "b", "c"];
    expect(vizinhaNaLista(ordem, "a", 1)).toBe("b");
    expect(vizinhaNaLista(ordem, "c", 1)).toBe("c");
    expect(vizinhaNaLista(ordem, "a", -1)).toBe("a");
    expect(vizinhaNaLista(ordem, null, 1)).toBe("a");
    expect(vizinhaNaLista([], "a", 1)).toBeNull();
  });
});
