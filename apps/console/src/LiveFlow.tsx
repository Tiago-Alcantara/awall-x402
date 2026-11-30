/**
 * Canvas stage for the live pipeline scene. Parents push real SSE events
 * through the ref; the scene turns each one into a packet.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { LiveEvent } from "./api";
import { LiveFlowScene, type LiveFlowLabels } from "./liveflow";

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

export const LiveFlow = forwardRef<LiveFlowHandle, { labels: LiveFlowLabels }>(
  function LiveFlow({ labels }, ref) {
    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sceneRef = useRef<LiveFlowScene | null>(null);
    const labelsRef = useRef(labels);
    labelsRef.current = labels;

    useEffect(() => {
      const stage = stageRef.current;
      const canvas = canvasRef.current;
      if (!stage || !canvas) return;
      const scene = LiveFlowScene.create(stage, canvas, labelsRef.current);
      if (!scene) return;
      sceneRef.current = scene;
      let raf = 0;
      let last = performance.now();
      const frame = (now: number) => {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        scene.step(dt);
        scene.draw();
        raf = window.requestAnimationFrame(frame);
      };
      raf = window.requestAnimationFrame(frame);
      return () => {
        window.cancelAnimationFrame(raf);
        sceneRef.current = null;
        scene.dispose();
      };
    }, []);

    // A language toggle swaps the drawn labels without rebuilding the scene.
    useEffect(() => {
      sceneRef.current?.setLabels(labels);
    }, [labels]);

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
  },
);
