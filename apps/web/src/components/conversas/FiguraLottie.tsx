import { Sticker } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Figurinha animada do próprio WhatsApp (Lottie, arquivo .was): o .was é um zip com a animação em
 * JSON. Abre com o fflate e anima com o lottie "light" (sem eval: a CSP não libera), carregados só
 * quando aparece uma (30/11/2026).
 */
export function FiguraLottie({ src }: { src: string }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    let animacao: { destroy(): void } | null = null;
    void (async () => {
      try {
        const [{ unzipSync, strFromU8 }, lottie] = await Promise.all([import("fflate"), import("lottie-web/build/player/lottie_light")]);
        const r = await fetch(src);
        if (!r.ok) throw new Error("indisponivel");
        const bytes = new Uint8Array(await r.arrayBuffer());
        let dados: unknown;
        if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
          // Zip: a animação principal fica em animation/animation.json.
          const arquivos = unzipSync(bytes);
          const nomes = Object.keys(arquivos);
          const nome = nomes.find((n) => /(^|\/)animation\.json$/i.test(n)) ?? nomes.find((n) => n.toLowerCase().endsWith(".json"));
          if (!nome) throw new Error("sem_animacao");
          dados = JSON.parse(strFromU8(arquivos[nome]!));
        } else dados = JSON.parse(new TextDecoder().decode(bytes));
        if (!vivo || !caixa.current) return;
        animacao = lottie.default.loadAnimation({ container: caixa.current, renderer: "svg", loop: true, autoplay: true, animationData: dados });
      } catch {
        if (vivo) setErro(true);
      }
    })();
    return () => {
      vivo = false;
      animacao?.destroy();
    };
  }, [src]);
  if (erro)
    return (
      <span className="mb-1 flex items-center gap-1.5 text-xs opacity-80">
        <Sticker size={16} aria-hidden /> Figurinha animada (abra no celular)
      </span>
    );
  return <div ref={caixa} role="img" aria-label="Figurinha animada" className="mb-1 size-40" />;
}
