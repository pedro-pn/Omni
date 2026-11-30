/**
 * App instalado no iPhone (tela inicial). O ícone guarda o estilo da barra de status de quando foi
 * instalado (WebKit 316008). Instalado com a barra translúcida, o iOS põe a página por baixo do
 * relógio (área segura no alto > 0) e mede a janela mais curta que a tela pela altura do relógio — sobra
 * uma faixa embaixo que a página não alcança. Com a barra padrão (o Omni pede "default" desde o #58),
 * a página começa abaixo do relógio e a área segura no alto é 0.
 */

export type AreasSeguras = { alto: number; baixo: number; esquerda: number; direita: number };

export function areasSeguras(): AreasSeguras {
  const sonda = document.createElement("div");
  sonda.style.cssText =
    "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(sonda);
  const cs = getComputedStyle(sonda);
  const px = (v: string) => Math.round(parseFloat(v) || 0);
  const r = { alto: px(cs.paddingTop), baixo: px(cs.paddingBottom), esquerda: px(cs.paddingLeft), direita: px(cs.paddingRight) };
  sonda.remove();
  return r;
}

export function appInstalado(): boolean {
  return typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
}

/** Regra pura: o ícone em uso tem a barra translúcida antiga (página por baixo do relógio e janela curta). */
export function barraAntiga(m: { instalado: boolean; altoSeguro: number; alturaTela: number; alturaJanela: number }): boolean {
  return m.instalado && m.altoSeguro > 0 && Math.abs(m.alturaTela - m.alturaJanela - m.altoSeguro) <= 2;
}

/** Medida deste aparelho (em pé: a altura da tela é o lado maior; deitado, o menor). */
export function iconeComBarraAntiga(): boolean {
  if (!appInstalado()) return false;
  const deitado = window.innerWidth > window.innerHeight;
  const alturaTela = deitado ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
  return barraAntiga({ instalado: true, altoSeguro: areasSeguras().alto, alturaTela, alturaJanela: window.innerHeight });
}
