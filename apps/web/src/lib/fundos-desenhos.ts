import type { Desenho } from "./fundos.ts";

/**
 * Os desenhos do fundo das conversas (03/12/2026; prévias em
 * https://claude.ai/artifact/SMvHVYh4X6kLFRxnqpBP5e). Traço fino, sem preenchimento, num tom fraco
 * sobre a cor do fundo. Os de pontos usam `var(--fundo-traco)` (o tema troca sozinho); os em SVG
 * não leem variáveis do CSS, então cada um tem a versão clara e a escura, e a classe
 * `fundo-conversa` (styles.css) escolhe pela tela. Os de setor emendam nas bordas do ladrilho de 128 px.
 */

export type CamadaDoFundo = { claro: string; escuro: string; tamanho: string; posicao: string };

/** Tom do traço nos desenhos em SVG (os de linhas um pouco mais fortes, para pesar como os pontos). */
const TRACO = { claro: "rgba(0,0,0,0.07)", escuro: "rgba(255,255,255,0.06)" };
const FIO = { claro: "rgba(0,0,0,0.085)", escuro: "rgba(255,255,255,0.07)" };

const svg = (w: number, h: number, corpo: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${corpo}</svg>`)}")`;
const ponto = (r: number, cor = "var(--fundo-traco)") => `radial-gradient(circle, ${cor} ${r}px, transparent ${r + 0.25}px)`;
const fino = (c: string, corpo: string) =>
  svg(128, 128, `<g fill='none' stroke='${c}' stroke-width='1.1' stroke-linecap='round' stroke-linejoin='round'>${corpo}</g>`);
const pontinhos = (c: string, lista: Array<[number, number]>) => lista.map(([x, y]) => `<circle cx='${x}' cy='${y}' r='0.9' fill='${c}' stroke='none'/>`).join("");
const gota = (x: number, y: number, c: string) =>
  `<path fill='${c}' d='M${x} ${y}C${x} ${y} ${x - 2.6} ${y + 3} ${x - 2.6} ${y + 4.6}A2.6 2.6 0 0 0 ${x + 2.6} ${y + 4.6}C${x + 2.6} ${y + 3} ${x} ${y} ${x} ${y}Z'/>`;
const CEU: Array<[number, number, number]> = [[12, 18, 1.4], [58, 9, 0.9], [101, 27, 1.6], [131, 62, 1], [34, 51, 1.1], [79, 70, 1.5], [18, 96, 0.9], [63, 112, 1.3], [110, 101, 1], [95, 133, 0.8], [40, 134, 1.2]];

const DESENHOS_SVG = {
  constelacao: (c: string) => svg(140, 140, CEU.map(([x, y, r]) => `<circle cx='${x}' cy='${y}' r='${r}' fill='${c}'/>`).join("")),
  gotas: (c: string) => svg(30, 26, gota(7, 4, c) + gota(22, 17, c)),
  cruzes: (c: string) => svg(28, 28, `<path d='M4.5 7H9.5M7 4.5V9.5' stroke='${c}' stroke-width='1.1' stroke-linecap='round'/><circle cx='21' cy='21' r='1.1' fill='${c}'/>`),
  // Desenho de tubulação: o tubo principal desce em zigue-zague de um ladrilho para o outro.
  tubulacao: (c: string) =>
    fino(
      c,
      "<path d='M104 0V16Q104 22 110 22H128M0 22H19M33 22H50Q56 22 56 28V58Q56 64 62 64H69M91 64H98Q104 64 104 70V128'/>" +
        "<path d='M19 17L33 27V17L19 27Z M26 22V13M22 13H30'/>" +
        "<path d='M56 43H47'/><circle cx='41' cy='43' r='6'/><path d='M41 43L44.5 39'/>" +
        "<rect x='69' y='57' width='22' height='14' rx='7'/><path d='M76 61V67M80 61V67M84 61V67'/>" +
        "<circle cx='80' cy='34' r='6'/><path d='M74 34H86'/><path d='M80 40V57' stroke-dasharray='2 2.5'/>" +
        "<path d='M12 104H28M12 99V109'/><circle cx='36' cy='104' r='8'/><path d='M36 96H104'/><path d='M31 109L36 100L41 109'/>" +
        "<path d='M100 80H108M100 84H108M116 18V26M120 18V26'/>",
    ),
  vendas: (c: string) =>
    fino(
      c,
      "<path d='M12 22L20 14H34Q36 14 36 16V28Q36 30 34 30H20Z'/><circle cx='21.5' cy='22' r='1.6'/>" +
        "<path d='M59 36H85'/><rect x='62' y='29' width='4' height='7' rx='1'/><rect x='69' y='24' width='4' height='12' rx='1'/><rect x='76' y='18' width='4' height='18' rx='1'/>" +
        "<path d='M96 62L104 54L110 58L122 46M116 46H122V52'/>" +
        "<path d='M12 56H34L26 66V75L20 78V66Z'/>" +
        pontinhos(c, [[17, 50], [23, 47.5], [29, 50.5]]) +
        "<circle cx='64' cy='84' r='9'/><circle cx='64' cy='84' r='4.5'/><path d='M64 84L76 72M76 72H80M76 72V68'/>" +
        "<path d='M100 90V100A8 3 0 0 0 116 100V90M100 95A8 3 0 0 0 116 95'/><ellipse cx='108' cy='90' rx='8' ry='3'/>" +
        "<circle cx='24' cy='103' r='2.2'/><circle cx='34' cy='113' r='2.2'/><path d='M36 101L22 115'/>",
    ),
  administrativo: (c: string) =>
    fino(
      c,
      "<rect x='12' y='15' width='22' height='20' rx='2'/><path d='M12 21H34M18 12V17M28 12V17'/>" +
        pontinhos(c, [[18, 26], [23, 26], [28, 26], [18, 30.5], [23, 30.5]]) +
        "<path d='M58 22H66L69 25H82Q84 25 84 27V38Q84 40 82 40H60Q58 40 58 38Z'/>" +
        "<rect x='96' y='50' width='24' height='16' rx='2'/><path d='M96 52L108 60L120 52'/>" +
        "<rect x='14' y='58' width='20' height='26' rx='2'/><rect x='19' y='55' width='10' height='5' rx='1.5'/><path d='M18 66L20 68L23 64M26 66H31M18 75L20 77L23 73M26 75H31'/>" +
        "<circle cx='66' cy='86' r='9'/><path d='M66 86V80M66 86L70 88'/>" +
        "<rect x='98' y='86' width='16' height='22' rx='2'/><rect x='101' y='89' width='10' height='5' rx='1'/>" +
        pontinhos(c, [[102, 99], [106, 99], [110, 99], [102, 104], [106, 104], [110, 104]]) +
        "<path d='M36 112V100Q36 96 40 96Q44 96 44 100V113Q44 116 41.5 116Q39 116 39 113V102'/>",
    ),
  planejamento: (c: string) =>
    fino(
      c,
      "<path d='M14 10H28L34 16V36H14Z'/><path d='M28 10V16H34M18 21H30M18 26H30M18 31H26'/>" +
        "<path d='M54 14V43'/><rect x='57' y='16' width='14' height='4' rx='2'/><rect x='64' y='24' width='18' height='4' rx='2'/><rect x='74' y='32' width='12' height='4' rx='2'/><path d='M90 36L93 39L90 42L87 39Z'/>" +
        "<rect x='98' y='56' width='16' height='10' rx='2'/><path d='M106 66V72M106 72L112 78L106 84L100 78Z'/><path d='M106 84V90'/><rect x='98' y='90' width='16' height='10' rx='2'/>" +
        "<path d='M18 80L34 64L38 68L22 84Z M18 80L16 86L22 84M31 67L35 71'/>" +
        "<rect x='54' y='66' width='6' height='6' rx='1.2'/><path d='M55.5 69L57 70.5L59.5 67.5M64 69H80'/><rect x='54' y='78' width='6' height='6' rx='1.2'/><path d='M64 81H76'/>" +
        "<path d='M10 110H13.8M18.2 110H27.8M32.2 110H42M50 110H54'/><circle cx='16' cy='110' r='2.2'/><circle cx='30' cy='110' r='2.2'/><path d='M46 106L50 110L46 114L42 110Z'/>" +
        "<path d='M76 116V98H88L85 102L88 106H76'/>",
    ),
};

const TAMANHO: Record<keyof typeof DESENHOS_SVG, string> = {
  constelacao: "140px 140px",
  gotas: "30px 26px",
  cruzes: "28px 28px",
  tubulacao: "128px 128px",
  vendas: "128px 128px",
  administrativo: "128px 128px",
  planejamento: "128px 128px",
};
const DE_LINHA = new Set(["tubulacao", "vendas", "administrativo", "planejamento"]);

const igual = (img: string, tamanho: string, posicao = "0 0"): CamadaDoFundo => ({ claro: img, escuro: img, tamanho, posicao });

const pronto = new Map<Desenho, CamadaDoFundo | null>();

/** O desenho em CSS (claro e escuro), ou null para o liso. Calculado uma vez por desenho. */
export function camadaDoDesenho(desenho: Desenho): CamadaDoFundo | null {
  const ja = pronto.get(desenho);
  if (ja !== undefined) return ja;
  let c: CamadaDoFundo | null = null;
  switch (desenho) {
    case "nenhum":
      break;
    case "pontos":
      c = igual(ponto(1.3), "16px 16px");
      break;
    case "malha":
      c = igual(`${ponto(1.15)}, ${ponto(1.15)}`, "18px 31px", "0 0, 9px 15.5px");
      break;
    case "respiro":
      c = igual(`${ponto(1.3)}, ${ponto(0.8, "color-mix(in srgb, var(--fundo-traco) 65%, transparent)")}`, "22px 22px", "0 0, 11px 11px");
      break;
    case "grade":
      c = igual("linear-gradient(var(--fundo-traco) 1px, transparent 1px), linear-gradient(90deg, var(--fundo-traco) 1px, transparent 1px)", "24px 24px");
      break;
    case "listras":
      c = igual("repeating-linear-gradient(45deg, var(--fundo-traco) 0 1px, transparent 1px 12px)", "auto");
      break;
    default: {
      const tom = DE_LINHA.has(desenho) ? FIO : TRACO;
      const fazer = DESENHOS_SVG[desenho];
      c = { claro: fazer(tom.claro), escuro: fazer(tom.escuro), tamanho: TAMANHO[desenho], posicao: "0 0" };
    }
  }
  pronto.set(desenho, c);
  return c;
}
