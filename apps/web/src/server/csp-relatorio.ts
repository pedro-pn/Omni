/**
 * Leitura dos relatórios de violação da CSP (E12), para /api/csp-relatorio: o que bloqueou (ou
 * bloquearia), em que diretiva e de qual script veio. Só a origem de cada endereço (sem caminho nem
 * query) e nada de quem estava na tela.
 *
 * Extensões do navegador ficam de fora: rodam na página com o código delas (gerenciador de senhas,
 * corretor, tradutor) e a CSP do Omni também vale para elas. Não é falha do Omni nem há o que
 * corrigir aqui; liberar o que uma extensão pede abriria a política para todos. Ficam de fora:
 * - o endereço da extensão no script que tentou ou no que foi bloqueado;
 * - `eval` e `wasm-eval` sem o script que tentou (07/12/2026). Os dois só acontecem dentro de um
 *   script rodando, e o navegador manda o endereço dele: o arquivo de /assets ou a própria página, no
 *   script inline (conferido no Chromium). Sem endereço, o código foi posto na página sem arquivo, como
 *   o que uma extensão injeta — nunca pelo Omni. O `wasm-eval` de 02 a 07/12/2026 era isso: vinha
 *   sem o script (o filtro pelo endereço da extensão não pegava), e o build do Omni não usa WebAssembly.
 */
export type Violacao = { diretiva: string; bloqueado: string; fonte: string | null };

const PALAVRAS = ["inline", "eval", "self", "data", "blob", "wasm-eval", "trusted-types-policy"];
// Chrome/Edge, Firefox, Safari (o Safari esconde o endereço da extensão em webkit-masked-url).
const DE_EXTENSAO = /^(chrome-extension|moz-extension|safari-extension|safari-web-extension|ms-browser-extension|webkit-masked-url):/i;

export function origemDe(valor: unknown): string {
  if (typeof valor !== "string" || !valor) return "(desconhecido)";
  if (PALAVRAS.includes(valor)) return valor;
  try {
    const u = new URL(valor);
    return u.protocol === "data:" || u.protocol === "blob:" ? u.protocol.slice(0, -1) : `${u.protocol}//${u.host}`;
  } catch {
    return valor.slice(0, 40);
  }
}

const deExtensao = (valor: unknown) => typeof valor === "string" && DE_EXTENSAO.test(valor.trim());
// Bloqueios que só um script rodando provoca: sem o endereço dele, o código não é do Omni.
const SO_DE_SCRIPT = new Set(["eval", "wasm-eval"]);
const semScript = (bloqueado: unknown, fonte: unknown) => typeof bloqueado === "string" && SO_DE_SCRIPT.has(bloqueado) && !(typeof fonte === "string" && fonte.trim());

function violacao(diretiva: unknown, bloqueado: unknown, fonte: unknown): Violacao | null {
  if (deExtensao(bloqueado) || deExtensao(fonte) || semScript(bloqueado, fonte)) return null;
  return { diretiva: String(diretiva ?? "?"), bloqueado: origemDe(bloqueado), fonte: typeof fonte === "string" && fonte ? origemDe(fonte) : null };
}

/** As violações do relatório, nos dois formatos que os navegadores mandam, sem as de extensões. */
export function violacoesDoRelatorio(corpo: unknown): Violacao[] {
  // Formato antigo (report-uri): { "csp-report": { "effective-directive", "blocked-uri", "source-file" } }.
  const antigo = (corpo as { "csp-report"?: Record<string, unknown> } | null)?.["csp-report"];
  if (antigo) {
    const v = violacao(antigo["effective-directive"] ?? antigo["violated-directive"], antigo["blocked-uri"], antigo["source-file"]);
    return v ? [v] : [];
  }
  // Reporting API: [{ type: "csp-violation", body: { effectiveDirective, blockedURL, sourceFile } }].
  if (Array.isArray(corpo)) {
    return corpo
      .filter((r) => r?.type === "csp-violation" && r.body)
      .slice(0, 20)
      .map((r) => violacao(r.body.effectiveDirective, r.body.blockedURL, r.body.sourceFile))
      .filter((v): v is Violacao => v !== null);
  }
  return [];
}
