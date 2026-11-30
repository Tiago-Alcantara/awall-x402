import { useEffect, useRef } from "react";
import { mountDust } from "./dust.js";

/**
 * Background layer of drifting dust, behind all content of the box that holds
 * it: fixed to the viewport as `bg-dust`, or pinned to an element as
 * `console-dust` inside the preview's console-frame.
 */
export function Dust({ className = "bg-dust" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return mountDust(canvas);
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
