/**
 * Plano de fundo das conversas (0061, 0113): regras puras, usadas pelo servidor e pela tela.
 *
 * Um fundo é "<cor>|<desenho>" (cor da lista ou #rrggbb) ou "imagem|<id>" (imagem enviada pela
 * pessoa). Os desenhos minimalistas valem para todos; os de setor só para quem tem o perfil. Sem
 * fundo escolhido, cada pessoa vê o desenho do seu setor sobre a cor padrão, ou Pontos (03/12/2026).
 */

export const CORES_DE_FUNDO = ["padrao", "areia", "menta", "ceu", "lavanda", "rosa", "pessego", "cinza", "grafite"] as const;

/** Para todos, na ordem da escolha. */
export const DESENHOS_LIVRES = ["nenhum", "pontos", "malha", "respiro", "constelacao", "gotas", "cruzes", "grade", "listras"] as const;

/**
 * De setor, e quem os vê. A ordem decide o padrão de quem tem mais de um desses perfis (o primeiro
 * da lista que a pessoa tem).
 */
export const DESENHOS_DE_SETOR = [
  { desenho: "administrativo", perfis: ["diretoria"] },
  { desenho: "planejamento", perfis: ["lider_projetos"] },
  { desenho: "vendas", perfis: ["vendas"] },
  { desenho: "tubulacao", perfis: ["supervisor", "operacao"] },
] as const;

export type DesenhoLivre = (typeof DESENHOS_LIVRES)[number];
export type DesenhoDeSetor = (typeof DESENHOS_DE_SETOR)[number]["desenho"];
export type Desenho = DesenhoLivre | DesenhoDeSetor;

export const NOME_DO_DESENHO: Record<Desenho, string> = {
  nenhum: "Liso",
  pontos: "Pontos",
  malha: "Malha",
  respiro: "Respiro",
  constelacao: "Constelação",
  gotas: "Gotas",
  cruzes: "Cruzes",
  grade: "Grade",
  listras: "Listras",
  tubulacao: "Tubulação",
  vendas: "Vendas",
  administrativo: "Administrativo",
  planejamento: "Documentos e planejamento",
};

const DESENHOS = new Set<string>([...DESENHOS_LIVRES, ...DESENHOS_DE_SETOR.map((d) => d.desenho)]);
const CORES = new Set<string>(CORES_DE_FUNDO);

export type FundoLido = { tipo: "desenho"; cor: string; desenho: Desenho } | { tipo: "imagem"; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** O fundo em partes; null se o texto não é um fundo válido. */
export function lerFundo(fundo: string | null | undefined): FundoLido | null {
  if (!fundo) return null;
  const [a = "", b = "", ...resto] = fundo.split("|");
  if (resto.length) return null;
  if (a === "imagem") return UUID.test(b) ? { tipo: "imagem", id: b } : null;
  if (!(CORES.has(a) || /^#[0-9a-f]{6}$/.test(a)) || !DESENHOS.has(b)) return null;
  return { tipo: "desenho", cor: a, desenho: b as Desenho };
}

/** Os desenhos de setor que a pessoa vê, na ordem de `DESENHOS_DE_SETOR`. */
export function desenhosDoSetor(perfis: readonly string[]): DesenhoDeSetor[] {
  const tem = new Set(perfis);
  return DESENHOS_DE_SETOR.filter((d) => d.perfis.some((p) => tem.has(p))).map((d) => d.desenho);
}

/** O fundo de quem não escolheu nenhum: o desenho do setor sobre a cor padrão, ou Pontos. */
export function fundoPadrao(perfis: readonly string[]): string {
  return `padrao|${desenhosDoSetor(perfis)[0] ?? "pontos"}`;
}

/** Vale para esta pessoa: fundo válido e, se for de setor, de um setor dela. Imagem vale sempre. */
export function fundoPermitido(fundo: string | null | undefined, perfis: readonly string[]): boolean {
  const f = lerFundo(fundo);
  if (!f) return false;
  if (f.tipo === "imagem") return true;
  return (DESENHOS_LIVRES as readonly string[]).includes(f.desenho) || desenhosDoSetor(perfis).includes(f.desenho as DesenhoDeSetor);
}
