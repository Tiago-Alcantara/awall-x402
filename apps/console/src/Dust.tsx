/**
 * Ambient dust layer behind the whole app — the same fine, quiet field the
 * landing page and the docs site draw (`landing/dust.ts`), with the same
 * defaults so the three surfaces match. Under reduced motion the dots keep
 * still.
 */
import { useEffect, useRef } from "react";
import { mountDust } from "./landing/dust";

export function Dust() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return mountDust(canvas);
  }, []);

  return <canvas ref={ref} className="bg-dust" aria-hidden="true" />;
}
