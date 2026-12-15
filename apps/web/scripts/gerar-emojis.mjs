// Gera src/lib/emojis-dados.ts: todos os emojis, com o nome e as palavras de busca em português
// (Unicode CLDR, pelo pacote emojibase-data, licença MIT). O pacote tem 50 MB e só serve aqui, por
// isso não é dependência do Omni. Para atualizar, numa pasta temporária:
//   npm pack emojibase-data@18.0.0 && tar xzf emojibase-data-18.0.0.tgz
//   node apps/web/scripts/gerar-emojis.mjs <pasta temporária>/package
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A Evolution só aceita como reação o que o emoji-regex dela conhece (10.6: até o Emoji 17).
const VERSAO_MAXIMA = 17;
// Versão do emoji a partir da qual o aparelho pode não ter o desenho (a tela confere antes de mostrar).
const VERSAO_NOVA = 13;
// Grupos do Unicode (o 2, "componentes", são pedaços de emoji e fica de fora).
const GRUPOS = [0, 1, 3, 4, 5, 6, 7, 8, 9];

// Jeitos de pedir que faltam no CLDR em português.
const A_MAIS = {
  "👍": "joinha",
  "🙏": "obrigado obrigada amém",
  "😂": "rindo risada",
  "❤️": "gostei",
  "✅": "feito concluído pronto certo ok",
  "👏": "aplauso",
};

const pacote = process.argv[2];
if (!pacote) throw new Error("Diga a pasta do pacote emojibase-data aberto.");
const { version } = JSON.parse(readFileSync(join(pacote, "package.json"), "utf8"));
const dados = JSON.parse(readFileSync(join(pacote, "pt/data.json"), "utf8"))
  .filter((e) => GRUPOS.includes(e.group) && e.version <= VERSAO_MAXIMA)
  .sort((a, b) => a.order - b.order);

const limpo = (t) => t.replace(/[|\n`\\$]/g, " ").replace(/\s+/g, " ").trim();
const linha = (e) => {
  const marcas = (e.skins ? "t" : "") + (e.version >= VERSAO_NOVA ? "n" : "");
  return [e.emoji, limpo(e.label), limpo([...(e.tags ?? []), A_MAIS[e.emoji] ?? ""].join(" ")), marcas].join("|").replace(/\|+$/, "");
};
const grupos = GRUPOS.map((g) => `  // ${g}\n  \`${dados.filter((e) => e.group === g).map(linha).join("\n")}\`,`);

writeFileSync(
  new URL("../src/lib/emojis-dados.ts", import.meta.url),
  `// Gerado por scripts/gerar-emojis.mjs — não edite à mão.
// Nomes e palavras de busca: Unicode CLDR, por emojibase-data ${version} (MIT, © Miles Johnson).
// Um texto por grupo do Unicode; em cada linha: emoji|nome|palavras de busca|marcas
// (t: aceita tom de pele; n: emoji recente, que o aparelho pode não ter).
export const GRUPOS_DE_EMOJIS: readonly string[] = [
${grupos.join("\n")}
];
`,
);
console.log(`${dados.length} emojis.`);
