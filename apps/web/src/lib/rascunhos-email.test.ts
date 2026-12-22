import { describe, expect, it } from "vitest";

import { idDoRascunho, temOQueGuardar, type Rascunho } from "./rascunhos-email.ts";

const novo: Rascunho = { para: "", cc: "", cco: "", assunto: "", texto: "" };

describe("rascunhos dos e-mails", () => {
  it("cada resposta tem o seu; responder a todos é outro; novo é sempre novo", () => {
    const resposta = { ...novo, para: "a@x.com", responderA: "M1" };
    expect(idDoRascunho(resposta)).toBe("responder:M1");
    expect(idDoRascunho({ ...resposta, cc: "b@x.com" })).toBe("responder:todos:M1");
    expect(idDoRascunho({ ...novo, encaminhar: { id: "M1", anexos: [] } })).toBe("encaminhar:M1");
    expect(idDoRascunho(novo)).not.toBe(idDoRascunho(novo));
    expect(idDoRascunho({ ...resposta, id: "novo:1" })).toBe("novo:1");
  });

  it("só o que a pessoa escreveu vira rascunho, não o que o Omni preencheu", () => {
    const resposta = { ...novo, para: "a@x.com", assunto: "RE: Oi" };
    const base = { ...resposta, vazia: true, anexos: [] };
    expect(temOQueGuardar(base, resposta)).toBe(false);
    expect(temOQueGuardar({ ...base, para: "" }, resposta)).toBe(false);
    expect(temOQueGuardar({ ...base, vazia: false }, resposta)).toBe(true);
    expect(temOQueGuardar({ ...base, assunto: "Outro" }, resposta)).toBe(true);
    expect(temOQueGuardar({ ...base, anexos: [1] }, resposta)).toBe(true);
  });
});
