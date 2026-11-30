import { useEffect, useRef } from "react";
import { mountDust } from "./dust.js";

/** Fixed background layer of drifting dust, behind all page content. */
export function Dust() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return mountDust(canvas);
  }, []);

  return <canvas ref={ref} className="bg-dust" aria-hidden="true" />;
}
