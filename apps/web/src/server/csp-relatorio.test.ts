import { describe, expect, it } from "vitest";

import { origemDe, violacoesDoRelatorio } from "./csp-relatorio.ts";

const antigo = (r: Record<string, unknown>) => ({ "csp-report": { "document-uri": "https://omni.exemplo.invalid/?ver=tudo", "original-policy": "…", ...r } });

describe("relatório de violação da CSP", () => {
  it("formato antigo: diretiva, o que bloqueou e a origem do script, sem caminho nem query", () => {
    expect(
      violacoesDoRelatorio(antigo({ "effective-directive": "script-src-elem", "blocked-uri": "https://cdn.exemplo.invalid/x.js?t=1", "source-file": "https://omni.exemplo.invalid/assets/main-abc.js" })),
    ).toEqual([{ diretiva: "script-src-elem", bloqueado: "https://cdn.exemplo.invalid", fonte: "https://omni.exemplo.invalid" }]);
    expect(violacoesDoRelatorio(antigo({ "violated-directive": "script-src", "blocked-uri": "eval", "source-file": "https://omni.exemplo.invalid/" }))).toEqual([
      { diretiva: "script-src", bloqueado: "eval", fonte: "https://omni.exemplo.invalid" },
    ]);
    // Imagem pedida pelo <img> vem sem o script (o Chromium não manda): continua erro do sistema.
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "img-src", "blocked-uri": "https://pps.whatsapp.net/v/t61/x.jpg?oh=1" }))).toEqual([
      { diretiva: "img-src", bloqueado: "https://pps.whatsapp.net", fonte: null },
    ]);
  });

  it("eval e wasm-eval sem o script que tentou ficam de fora: código posto na página sem arquivo, não do Omni", () => {
    // Como chegaram da produção de 02 a 07/12/2026 (o relatório do Chromium para código sem endereço).
    const semEndereco = { "violated-directive": "script-src", "effective-directive": "script-src", disposition: "report", "blocked-uri": "wasm-eval", "line-number": 1, "column-number": 13, "status-code": 200, "script-sample": "" };
    expect(violacoesDoRelatorio(antigo(semEndereco))).toEqual([]);
    expect(violacoesDoRelatorio(antigo({ ...semEndereco, "blocked-uri": "eval", "source-file": "" }))).toEqual([]);
    expect(violacoesDoRelatorio([{ type: "csp-violation", body: { effectiveDirective: "script-src", blockedURL: "wasm-eval", lineNumber: 1 } }])).toEqual([]);
    // Do arquivo do Omni ou do script inline (o endereço é a própria página), continua erro do sistema.
    expect(violacoesDoRelatorio(antigo({ ...semEndereco, "source-file": "https://omni.exemplo.invalid/assets/main-abc.js" }))).toEqual([
      { diretiva: "script-src", bloqueado: "wasm-eval", fonte: "https://omni.exemplo.invalid" },
    ]);
    expect(violacoesDoRelatorio(antigo({ ...semEndereco, "blocked-uri": "eval", "source-file": "https://omni.exemplo.invalid/" }))).toEqual([
      { diretiva: "script-src", bloqueado: "eval", fonte: "https://omni.exemplo.invalid" },
    ]);
  });

  it("extensão do navegador fica de fora: pelo script que tentou ou pelo endereço bloqueado", () => {
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "script-src", "blocked-uri": "wasm-eval", "source-file": "chrome-extension://aeblfdkhhhdcdjpifhhbdiojplfjncoa/inline/injected.js" }))).toEqual([]);
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "script-src", "blocked-uri": "wasm-eval", "source-file": "moz-extension://1b2c3d4e/content.js" }))).toEqual([]);
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "script-src", "blocked-uri": "eval", "source-file": "webkit-masked-url://hidden/" }))).toEqual([]);
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "script-src-elem", "blocked-uri": "chrome-extension://abc/page.js" }))).toEqual([]);
    // Do próprio Omni, continua erro do sistema.
    expect(violacoesDoRelatorio(antigo({ "effective-directive": "script-src", "blocked-uri": "wasm-eval", "source-file": "https://omni.exemplo.invalid/assets/x.js" }))).toEqual([
      { diretiva: "script-src", bloqueado: "wasm-eval", fonte: "https://omni.exemplo.invalid" },
    ]);
  });

  it("Reporting API: só csp-violation, até 20, sem as de extensões", () => {
    const corpo = [
      { type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://img.exemplo.invalid/a.png", sourceFile: "https://omni.exemplo.invalid/assets/a.js" } },
      { type: "csp-violation", body: { effectiveDirective: "script-src", blockedURL: "wasm-eval", sourceFile: "chrome-extension://abc/c.js" } },
      { type: "deprecation", body: { id: "x" } },
    ];
    expect(violacoesDoRelatorio(corpo)).toEqual([{ diretiva: "img-src", bloqueado: "https://img.exemplo.invalid", fonte: "https://omni.exemplo.invalid" }]);
    expect(violacoesDoRelatorio(Array.from({ length: 30 }, () => corpo[0]))).toHaveLength(20);
    expect(violacoesDoRelatorio({ outro: 1 })).toEqual([]);
    expect(violacoesDoRelatorio(null)).toEqual([]);
  });

  it("origem: palavras da CSP, data/blob e texto que não é endereço", () => {
    expect(origemDe("inline")).toBe("inline");
    expect(origemDe("data:image/png;base64,AAAA")).toBe("data");
    expect(origemDe("blob:https://omni.exemplo.invalid/1-2-3")).toBe("blob");
    expect(origemDe("")).toBe("(desconhecido)");
    expect(origemDe("x".repeat(100))).toHaveLength(40);
  });
});
