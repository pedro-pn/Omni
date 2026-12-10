import { describe, expect, it } from "vitest";
import * as webpush from "web-push";

import { enviadorWebPush } from "./enviar.ts";

/**
 * Sem mock e sem banco: carrega o web-push de verdade. A 4.0 virou ESM sem export default, e o
 * import antigo (`import webpush from "web-push"`) derrubava o worker ao subir.
 */
describe("enviadorWebPush", () => {
  it("monta o enviador com as chaves VAPID", () => {
    const chaves = webpush.generateVAPIDKeys();
    const enviar = enviadorWebPush({ publica: chaves.publicKey, privada: chaves.privateKey, assunto: "mailto:teste@example.com" });
    expect(typeof enviar).toBe("function");
  });
});
