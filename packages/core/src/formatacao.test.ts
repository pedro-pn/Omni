import { describe, expect, it } from "vitest";

import { fimDoEndereco, lerFormatacao, linguagemDeCodigo, pedacosNaCaixa, semFormatacao, type BlocoFormatado, type EstiloNaCaixa, type TrechoFormatado } from "./formatacao.ts";

const SINAL = { negrito: "B", italico: "I", sublinhado: "U", riscado: "S" } as const;
/** A árvore num texto curto: B(…), I(…), U(…), S(…), C(código), L(texto→endereço). */
function trechos(t: string, lista: TrechoFormatado[]): string {
  return lista
    .map((x) => {
      if (x.tipo === "texto") return t.slice(x.inicio, x.fim);
      if (x.tipo === "codigo") return `C(${x.codigo})`;
      if (x.tipo === "link") return `L(${trechos(t, x.filhos)}→${x.url})`;
      return `${SINAL[x.tipo]}(${trechos(t, x.filhos)})`;
    })
    .join("");
}
const linha = (t: string) => {
  const b = lerFormatacao(t);
  expect(b).toHaveLength(1);
  expect(b[0]!.tipo).toBe("paragrafo");
  return (b[0] as Extract<BlocoFormatado, { tipo: "paragrafo" }>).linhas.map((l) => trechos(t, l)).join("\n");
};

describe("formatação na linha", () => {
  it("as marcas do WhatsApp", () => {
    expect(linha("*negrito* _itálico_ ~riscado~ `código`")).toBe("B(negrito) I(itálico) S(riscado) C(código)");
    expect(linha("a ```mono *x*``` b")).toBe("a C(mono *x*) b");
    expect(linha("*_os dois_*")).toBe("B(I(os dois))");
    expect(linha("*Atenção:* bomba _(reserva)_, ok")).toBe("B(Atenção:) bomba I((reserva)), ok");
  });

  it("as do markdown e o sublinhado", () => {
    expect(linha("**negrito** ~~riscado~~ ***os dois***")).toBe("B(negrito) S(riscado) B(I(os dois))");
    expect(linha("__sublinhado__ e <u>este</u>")).toBe("U(sublinhado) e U(este)");
    expect(linha("*a **b***")).toBe("B(a B(b))");
    expect(linha("___os dois___")).toBe("U(I(os dois))");
    expect(linha("veja [o manual](https://exemplo.com/a_b_c) *já*")).toBe("veja L(o manual→https://exemplo.com/a_b_c) B(já)");
  });

  it("não mexe em conta, nome de arquivo, marca solta nem quebra de linha no meio", () => {
    for (const t of ["3*4*5", "2 * 3 * 4", "foto_da_bomba_1.jpg", "a * solto", "*sem fim", "a ~ b ~ c", "**", "*****", "5 * 3 = 15*", "*ab\ncd*", "R$ 10~20", "não*é*assim", "[sem](link)", "[x](javascript:alert(1))"]) {
      expect(linha(t)).toBe(t);
    }
  });

  it("o endereço fica inteiro, e a marca que fecha depois dele não entra nele", () => {
    expect(linha("https://exemplo.com/a_b_c?x=*y* _ok_")).toBe("https://exemplo.com/a_b_c?x=*y* I(ok)");
    expect(linha("*veja https://exemplo.com/a*")).toBe("B(veja https://exemplo.com/a)");
    expect(linha("_veja https://exemplo.com/a_")).toBe("I(veja https://exemplo.com/a)");
    const t = "https://exemplo.com/a_";
    expect(fimDoEndereco(t, 0, t.length)).toBe(t.length);
  });

  it("faixa de fora (telefone, marcação) também fica inteira", () => {
    const t = "@1_2_3 oi";
    const [p] = lerFormatacao(t, [{ inicio: 0, fim: 6 }]);
    expect(trechos(t, (p as Extract<BlocoFormatado, { tipo: "paragrafo" }>).linhas[0]!)).toBe(t);
  });

  it("texto feito para travar não trava", () => {
    const inicio = performance.now();
    for (const t of ["*a ".repeat(2700), "`".repeat(8000), "_*~".repeat(2700), "[".repeat(8000), "> ".repeat(4000), "*_".repeat(2000) + "x" + "_*".repeat(2000), "<u>".repeat(2700), "|-".repeat(4000) + "\n" + "|-".repeat(4000), "***".repeat(2700)]) semFormatacao(t);
    expect(performance.now() - inicio).toBeLessThan(1500);
  });
});

describe("blocos", () => {
  const tipos = (t: string) => lerFormatacao(t).map((b) => b.tipo);

  it("listas, numeradas (com o número escrito) e tarefas", () => {
    const t = "Levar:\n- filtro\n  - *vedação*\n* mangueira\n3. bomba\n- [ ] RDO\n- [x] ART";
    const [p, lista] = lerFormatacao(t);
    expect(p!.tipo).toBe("paragrafo");
    expect((lista as Extract<BlocoFormatado, { tipo: "lista" }>).itens.map((i) => [i.nivel, i.numero, i.feito, trechos(t, i.filhos)])).toEqual([
      [0, null, undefined, "filtro"],
      [1, null, undefined, "B(vedação)"],
      [0, null, undefined, "mangueira"],
      [0, "3.", undefined, "bomba"],
      [0, null, false, "RDO"],
      [0, null, true, "ART"],
    ]);
    // Hífen no começo sem espaço, e data ou valor, não são lista.
    expect(tipos("-10 graus\n15.12 às 10h\n1.500 litros")).toEqual(["paragrafo"]);
  });

  it("citação (com lista dentro), título e divisor", () => {
    const b = lerFormatacao("> disse *isto*\n> - e isto\nresposta\n# Título\n---\nfim");
    expect(b.map((x) => x.tipo)).toEqual(["citacao", "paragrafo", "titulo", "divisor", "paragrafo"]);
    expect((b[0] as Extract<BlocoFormatado, { tipo: "citacao" }>).blocos.map((x) => x.tipo)).toEqual(["paragrafo", "lista"]);
    expect(tipos(">50 bar\n#5812\n>_<")).toEqual(["paragrafo"]);
  });

  it("tabela só com a linha separadora", () => {
    const t = "| Modelo | Vazão |\n| --- | ---: |\n| *A1* | 10 |\n| B2 |\nfim";
    const [b, p] = lerFormatacao(t);
    const tabela = b as Extract<BlocoFormatado, { tipo: "tabela" }>;
    expect(tabela.alinhamento).toEqual(["esquerda", "direita"]);
    expect(tabela.cabecalho.map((c) => trechos(t, c))).toEqual(["Modelo", "Vazão"]);
    expect(tabela.linhas.map((l) => l.map((c) => trechos(t, c)))).toEqual([["B(A1)", "10"], ["B2", ""]]);
    expect(p!.tipo).toBe("paragrafo");
    expect(tipos("a | b\nc | d")).toEqual(["paragrafo"]);
  });

  it("código com a linguagem, do jeito que vier", () => {
    const codigo = (t: string) => {
      const b = lerFormatacao(t).find((x) => x.tipo === "codigo") as Extract<BlocoFormatado, { tipo: "codigo" }> | undefined;
      return b ? [b.linguagem?.nome ?? null, b.codigo] : null;
    };
    expect(codigo("```C\nint a = *b*;\n  a++;\n```")).toEqual(["C", "int a = *b*;\n  a++;"]);
    expect(codigo("```C int main() {\nreturn 0;\n}```")).toEqual(["C", "int main() {\nreturn 0;\n}"]);
    expect(codigo("```sql SELECT * FROM t```")).toEqual(["SQL", "SELECT * FROM t"]);
    expect(codigo("```\nlinha 1\n\nlinha 2\n```")).toEqual([null, "linha 1\n\nlinha 2"]);
    expect(codigo("```primeira\nsegunda```")).toEqual([null, "primeira\nsegunda"]);
    expect(codigo("antes ```js\nx()\n``` depois")).toEqual(["JavaScript", "x()"]);
    expect(tipos("antes ```js\nx()\n``` depois")).toEqual(["paragrafo", "codigo", "paragrafo"]);
    // Nenhuma palavra some: numa linha só, sem cara de código, é só o monoespaçado do WhatsApp.
    expect(codigo("```go home```")).toBeNull();
    expect(linha("```texto importante```")).toBe("C(texto importante)");
    expect(codigo("```js\nsem fechar")).toBeNull();
    expect(linguagemDeCodigo("C++")).toEqual({ id: "cpp", nome: "C++" });
    expect(linguagemDeCodigo("constructor")).toBeNull();
  });
});

describe("sem as marcas (prévias e notificações)", () => {
  it("tira as marcas e mantém o resto", () => {
    expect(semFormatacao("*Olá*, _tudo_ ~bem~?")).toBe("Olá, tudo bem?");
    expect(semFormatacao("> disse\n- [x] feito\n- item\n2. dois\n# Fim")).toBe("disse\n☑ feito\n• item\n2. dois\nFim");
    expect(semFormatacao("```c\nint a;\n```")).toBe("int a;");
    expect(semFormatacao("veja [aqui](https://exemplo.com)")).toBe("veja aqui");
    expect(semFormatacao("| a | b |\n|---|---|\n| 1 | 2 |")).toBe("a | b\n1 | 2");
  });
  it("o que não tem marca sai igual, e a prévia cortada no meio do código não mostra o ```", () => {
    for (const t of ["Bom dia", "3*4*5 = 60", "foto_1_2.jpg", "linha\n\noutra\n", "---", "a <b> c", "(47) 99999-0000 - ok"]) expect(semFormatacao(t)).toBe(t);
    expect(semFormatacao("```c\nint main() {")).toBe("int main() {");
    expect(semFormatacao(null)).toBeNull();
  });
});

describe("formatação na caixa de escrever", () => {
  const SIGLA: Record<EstiloNaCaixa, string> = { negrito: "B", italico: "I", sublinhado: "U", riscado: "S", codigo: "C", link: "L", titulo: "T", citacao: "Q", marca: "m" };
  /** Cada pedaço com estilo vira {siglas:texto}; o texto comum fica como está. */
  const caixa = (t: string) =>
    pedacosNaCaixa(t)
      ?.map((p) => (p.estilos.length ? `{${p.estilos.map((e) => SIGLA[e]).join("")}:${t.slice(p.inicio, p.fim)}}` : t.slice(p.inicio, p.fim)))
      .join("") ?? null;

  it("as marcas ficam escritas e apagadas; o meio ganha o estilo", () => {
    expect(caixa("*negrito* _itálico_ ~riscado~ `código`")).toBe("{m:*}{B:negrito}{m:*} {m:_}{I:itálico}{m:_} {m:~}{S:riscado}{m:~} {m:`}{C:código}{m:`}");
    expect(caixa("*_os dois_*")).toBe("{m:*}{Bm:_}{BI:os dois}{Bm:_}{m:*}");
    expect(caixa("***x***")).toBe("{m:***}{BI:x}{m:***}");
    expect(caixa("__sub__ <u>e</u>")).toBe("{m:__}{U:sub}{m:__} {m:<u>}{U:e}{m:</u>}");
    expect(caixa("veja [o manual](https://exemplo.com)")).toBe("veja {m:[}{L:o manual}{m:](https://exemplo.com)}");
  });

  it("blocos: título, citação, divisor e código", () => {
    expect(caixa("# Título *x*")).toBe("{m:#} {T:Título }{Tm:*}{BT:x}{Tm:*}");
    expect(caixa("> disse\n> isto")).toBe("{m:>}{Q: disse}\n{m:>}{Q: isto}");
    expect(caixa("a\n---\nb")).toBe("a\n{m:---}\nb");
    expect(caixa("```js\nx()\n```")).toBe("{m:```}{Cm:js}{C:\nx()\n}{m:```}");
    expect(caixa("```sql SELECT * FROM t```")).toBe("{m:```}{Cm:sql }{C:SELECT * FROM t}{m:```}");
    // Sem cara de código, é o monoespaçado na linha: a palavra continua código.
    expect(caixa("```sql SELECT 1```")).toBe("{m:```}{C:sql SELECT 1}{m:```}");
  });

  it("o que a mensagem não formata a caixa também não", () => {
    for (const t of ["", "Bom dia", "3*4*5", "2 * 3 * 4", "foto_da_bomba_1.jpg", "*sem fim", "*ab\ncd*", "não*é*assim", "https://exemplo.com/a_b_c", "- item\n1. outro", "```js\nsem fechar"]) {
      expect(caixa(t)).toBeNull();
    }
  });

  it("os pedaços cobrem o texto inteiro, sem cortar emoji", () => {
    const t = "Oi 👍🏽 *ação* e _já_ 🇧🇷\n> ```c\nint a;\n```";
    const p = pedacosNaCaixa(t)!;
    expect(p.map((x) => t.slice(x.inicio, x.fim)).join("")).toBe(t);
    expect(p[0]!.inicio).toBe(0);
    for (let i = 1; i < p.length; i += 1) expect(p[i]!.inicio).toBe(p[i - 1]!.fim);
  });

  it("texto feito para travar não trava", () => {
    const t = "*_~".repeat(3000) + "x" + "~_*".repeat(3000);
    const antes = performance.now();
    pedacosNaCaixa(t);
    pedacosNaCaixa("*a* ".repeat(4000));
    expect(performance.now() - antes).toBeLessThan(1000);
  });
});
