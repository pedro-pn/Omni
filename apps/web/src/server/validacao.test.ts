import { avaliarValidacao, problemasDeValidacao } from "@omni/core";
import { execValidator } from "@tanstack/react-start";
import { describe, expect, it } from "vitest";
import { z } from "zod";

/**
 * Com o Zod e o validador das server functions de verdade (o middleware de start.ts): se uma
 * atualização mudar a forma do erro do TanStack ou as mensagens padrão do Zod, isto falha antes de a
 * validação voltar a sumir da tela ou de os erros da tela pararem de aparecer em Administração → Erros.
 */
async function erroDoValidador(schema: z.ZodType, entrada: unknown): Promise<unknown> {
  try {
    await execValidator(schema, entrada);
  } catch (e) {
    return e;
  }
  throw new Error("a validação passou");
}

describe("validação nas server functions", () => {
  it("regra sem mensagem nossa (a tela mandou o que o servidor não aceita): erro do sistema com o campo e a regra, sem o valor", async () => {
    const schema = z.object({ citada: z.object({ texto: z.string().max(300) }) });
    const erro = await erroDoValidador(schema, { citada: { texto: "segredo ".repeat(60) } });
    const problemas = problemasDeValidacao(erro);
    expect(problemas).toEqual([{ caminho: "citada.texto", mensagem: "Too big: expected string to have <=300 characters" }]);
    const r = avaliarValidacao(problemas!);
    expect(r.paraTela).toBeNull();
    expect(r.registrar).toBe("citada.texto: Too big: expected string to have <=300 characters");
    expect(r.registrar).not.toContain("segredo");
  });

  it("mensagem nossa: vai para a tela e não é erro do sistema", async () => {
    const schema = z.object({ texto: z.string().trim().min(1, "Escreva a mensagem.").max(4096, "Mensagem longa demais.") });
    expect(avaliarValidacao(problemasDeValidacao(await erroDoValidador(schema, { texto: "x".repeat(5000) }))!)).toEqual({ paraTela: "Mensagem longa demais.", registrar: null });
    expect(avaliarValidacao(problemasDeValidacao(await erroDoValidador(schema, { texto: "   " }))!)).toEqual({ paraTela: "Escreva a mensagem.", registrar: null });
  });

  it("as mensagens padrão do Zod contam como padrão (tipo, uuid, opção, padrão, chave a mais) e o ZodError do .parse também", async () => {
    const schema = z.strictObject({ id: z.uuid(), tipo: z.enum(["a", "b"]), jid: z.string().regex(/^\d+@g\.us$/), n: z.number(), lista: z.array(z.string()).min(1) });
    const problemas = problemasDeValidacao(await erroDoValidador(schema, { id: "x", tipo: "c", jid: "y", n: "1", lista: [], extra: 1 }));
    expect(problemas?.length).toBe(6);
    expect(avaliarValidacao(problemas!).paraTela).toBeNull();
    let zodError: unknown;
    try {
      z.object({ id: z.uuid() }).parse({ id: "x" });
    } catch (e) {
      zodError = e;
    }
    expect(avaliarValidacao(problemasDeValidacao(zodError)!)).toEqual({ paraTela: null, registrar: "id: Invalid UUID" });
  });
});
