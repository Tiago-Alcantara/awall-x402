/**
 * Ambient dust drifting sideways behind the whole page — the same field the
 * live scene in the console (`apps/console/src/liveflow.ts`) draws inside its
 * stage, spread over the viewport instead. Under reduced motion the dots keep
 * still.
 */

type Dot = { ox: number; oy: number; phase: number; size: number };

const COLOR = "90,95,110";
const ALPHA = 0.35;
/** Pixels per second, the same drift the live scene uses. */
const DRIFT = 6;

/** Fit the canvas to its own box at the device pixel ratio and report CSS size. */
function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): {
  width: number;
  height: number;
} {
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width: box.width, height: box.height };
}

/**
 * Drive a canvas fixed to the viewport. Returns a disposer that stops the
 * loop and the resize observer.
 */
export function mountDust(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext("2d");
  if (context === null) return () => {};
  const ctx: CanvasRenderingContext2D = context;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  let width = 0;
  let height = 0;
  let dots: Dot[] = [];
  let raf = 0;
  let t = 0;
  let still = false;
  let last = performance.now();

  function draw(time: number): void {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = `rgba(${COLOR},${ALPHA})`;
    for (const dot of dots) {
      const x = (dot.ox + time * DRIFT) % width;
      const y = dot.oy + Math.cos(time * 0.7 + dot.phase * 1.3) * 1.2;
      ctx.fillRect(x, y, dot.size, dot.size);
    }
  }

  const observer = new ResizeObserver(() => {
    // The canvas is fixed to the viewport, so its own box is the field size.
    const size = fitCanvas(canvas, ctx);
    width = size.width;
    height = size.height;
    const count = Math.min(320, Math.max(60, Math.round((width * height) / 12000)));
    dots = [];
    for (let i = 0; i < count; i += 1) {
      dots.push({
        ox: Math.random() * width,
        oy: Math.random() * height,
        phase: Math.random() * 6.28,
        size: 0.9 + Math.random() * 0.7,
      });
    }
    draw(t);
  });
  observer.observe(canvas);

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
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
