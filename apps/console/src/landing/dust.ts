/**
 * A second, quieter particle layer behind the whole page: the same dust that
 * drifts sideways through the live scene (`liveflow.ts`), spread over the
 * viewport instead of a stage. Under reduced motion the dots keep still.
 *
 * The defaults keep the landing page barely-there; the console asks for a
 * brighter, brand-tinted field through `opts`.
 */

import { fitCanvas, trackVisible } from "./dom";

type Dot = { ox: number; oy: number; phase: number; size: number; tint: string; alpha: number };

const COLOR = "90,95,110";
const ALPHA = 0.35;
/** Pixels per second, the same drift the live scene uses. */
const DRIFT = 6;

export type DustOptions = {
  /** rgb triplets a dot is drawn with; one is picked per dot. */
  tints?: string[];
  /** Top opacity; each dot lands in [alpha * 0.55, alpha] for depth. */
  alpha?: number;
  /** Extra pixels added to every dot on top of the 0.9-1.6 base. */
  scale?: number;
};

/**
 * Drive a canvas fixed to the viewport. Returns a disposer that stops the
 * loop and the resize observer.
 */
export function mountDust(canvas: HTMLCanvasElement, opts: DustOptions = {}): () => void {
  const tints = opts.tints ?? [COLOR];
  const alpha = opts.alpha ?? ALPHA;
  const scale = opts.scale ?? 0;
  const context = canvas.getContext("2d");
  if (context === null) {
    canvas.remove();
    return () => {};
  }
  const ctx: CanvasRenderingContext2D = context;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const visible = trackVisible(canvas);

  let width = 0;
  let height = 0;
  let dots: Dot[] = [];
  let raf = 0;
  let t = 0;
  let still = false;
  let last = performance.now();

  function draw(time: number): void {
    ctx.clearRect(0, 0, width, height);
    for (const dot of dots) {
      ctx.fillStyle = `rgba(${dot.tint},${dot.alpha})`;
      const x = (dot.ox + time * DRIFT) % width;
      const y = dot.oy + Math.cos(time * 0.7 + dot.phase * 1.3) * 1.2;
      ctx.fillRect(x, y, dot.size, dot.size);
    }
  }

  const observer = new ResizeObserver(() => {
    // The canvas is fixed to the viewport, so its own box is the field size.
    const size = fitCanvas(canvas, ctx, canvas);
    width = size.width;
    height = size.height;
    const count = Math.min(320, Math.max(60, Math.round((width * height) / 12000)));
    dots = [];
    for (let i = 0; i < count; i += 1) {
      dots.push({
        ox: Math.random() * width,
        oy: Math.random() * height,
        phase: Math.random() * 6.28,
        size: 0.9 + Math.random() * 0.7 + scale,
        tint: tints[Math.floor(Math.random() * tints.length)] ?? COLOR,
        alpha: alpha * (0.55 + Math.random() * 0.45),
      });
    }
    draw(t);
  });
  observer.observe(canvas);

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden || !visible.visible) return;
    if (reduced.matches) {
      if (!still) {
        still = true;
        draw(0);
      }
      return;
    }
    still = false;
    t += dt;
    draw(t);
  }
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
  };
}
