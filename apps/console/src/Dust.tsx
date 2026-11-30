/**
 * Ambient dust layer behind the whole app — the same field the landing page
 * and the docs site draw (`landing/dust.ts`), tuned brighter and tinted with
 * the brand colors so the shell actually reads as a particle field. Under
 * reduced motion the dots keep still.
 */
import { useEffect, useRef } from "react";
import { mountDust } from "./landing/dust";

export function Dust() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return mountDust(canvas, {
      tints: ["160,168,190", "110,150,255", "80,220,205"],
      alpha: 0.85,
      scale: 0.8,
    });
  }, []);

  return <canvas ref={ref} className="bg-dust" aria-hidden="true" />;
}
