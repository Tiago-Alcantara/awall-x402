/**
 * Canvas stage for the live pipeline scene. Parents push (mocked) events
 * through the ref; the scene turns each one into a packet. Same component as
 * `apps/console/src/LiveFlow.tsx`, with the loop also idling while the page is
 * hidden or the visitor prefers reduced motion.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { LiveFlowScene, type LiveEvent } from "./liveflow.js";

export type LiveFlowHandle = {
  /**
   * Queue an event for a packet. `onLand` fires when the packet reaches the
   * wall — or immediately when the event draws no packet — so the caller can
   * hold the event's row until the scene plays it. Returns `false` when no
   * scene is mounted to take the event; the callback does not fire then and
   * the caller releases the row itself.
   */
  push: (event: LiveEvent, onLand?: () => void) => boolean;
};

export const LiveFlow = forwardRef<LiveFlowHandle>(function LiveFlow(_props, ref) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LiveFlowScene | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const scene = LiveFlowScene.create(stage, canvas);
    if (!scene) return;
    sceneRef.current = scene;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let still = false;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (document.hidden) return;
      if (reduced.matches) {
        // Under reduced motion the point clouds hold still: no stepping, no
        // packets, just the static scene the first draw already painted.
        if (!still) {
          still = true;
          scene.draw();
        }
        return;
      }
      still = false;
      scene.step(dt);
      scene.draw();
    };
    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      sceneRef.current = null;
      scene.dispose();
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      push: (event: LiveEvent, onLand?: () => void) => {
        const scene = sceneRef.current;
        if (!scene) return false;
        scene.feed(event, onLand);
        return true;
      },
    }),
    [],
  );

  return (
    <div className="liveflow" ref={stageRef} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
});
