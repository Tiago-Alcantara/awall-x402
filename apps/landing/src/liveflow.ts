/**
 * The live pipeline scene: client, AWall wall and origin drawn as particle
 * clouds. This is the same scene the operator console draws
 * (`apps/console/src/liveflow.ts`), kept as a copy because the docs app is a
 * separate bundle — edits there should be mirrored here.
 *
 * Every `request` event becomes a packet that approaches the wall carrying the
 * decision the gateway actually took: served calls (`allow_free`,
 * `allow_credit`, `refunded`) pass through to the origin in green — the same
 * hue as the decision pill — refused calls (`payment_required`,
 * `payment_refused`) bounce back as red 402s, and every `payment` event arcs
 * up the single crypto rail in blue. The scene draws no pix rail: a `payment`
 * that reports another rail still rides the crypto arc. No events, no
 * packets: the scene never invents traffic.
 */

/** The fields of the console's `LiveEvent` the scene reads. */
export type LiveEvent = {
  type: "request" | "payment";
  decision?: string;
  rail?: string;
};

type Rgb = readonly [number, number, number];
type Point = { x: number; y: number };

const COLOR = {
  white: [220, 230, 255],
  blue: [59, 130, 246],
  blueLight: [96, 165, 250],
  red: [248, 113, 113],
  green: [74, 222, 128],
  dust: [90, 95, 110],
} as const satisfies Record<string, Rgb>;

function rgba(color: Rgb, alpha: number): string {
  return `rgba(${color[0]},${color[1]},${color[2]},${alpha})`;
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [
    Math.trunc(from[0] + (to[0] - from[0]) * amount),
    Math.trunc(from[1] + (to[1] - from[1]) * amount),
    Math.trunc(from[2] + (to[2] - from[2]) * amount),
  ];
}

/** Fit a canvas to its parent at the device pixel ratio and report CSS size. */
function fitCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  parent: HTMLElement,
): { width: number; height: number } {
  const box = parent.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width: box.width, height: box.height };
}

/** What the gateway decided for a request packet; `refund` passes then pulses the origin. */
type Tone = "free" | "credit" | "refund" | "refused";

const REQUEST_TONE: Record<string, Tone> = {
  allow_free: "free",
  allow_credit: "credit",
  refunded: "refund",
  payment_required: "refused",
  payment_refused: "refused",
};

type PacketKind = "req" | "pass" | "r402" | "stellar";
type Packet = {
  kind: PacketKind;
  tone: Tone | null;
  t: number;
  speed: number;
  jitter: number;
  decided: boolean;
  pulsed: boolean;
  done: boolean;
  onLand?: () => void;
};

/** An event waiting for its packet, with the beat its row listens for. */
export type FeedEntry = {
  event: LiveEvent;
  onLand?: () => void;
};

/**
 * Backlog depth at which the scene admits it cannot keep pace: at the fast
 * drain this is already over a second of queue before the packet spawns,
 * and the flight to the wall comes on top. Past it a fed event draws no
 * particle and lands its row at once. Under a sustained burst the newest
 * events are always the deepest in the queue — and the newest events are
 * the only rows the 80-line Ao vivo table can show — so gating them on the
 * beat is what emptied the table (issue #125). The bound stays well under
 * that window.
 */
export const SATURATED_PENDING = 32;

/**
 * FIFO of fed events waiting for their packet spawn, paced by the scene's
 * emission cadence. `onLand` fires exactly once per fed event through one
 * of three exits: the packet it spawns lands on the wall, the saturated
 * queue drops the particle at feed time, or `flush` runs on dispose. The
 * cadence only ever delays a landing, never skips it.
 */
export class FeedQueue {
  private pending: FeedEntry[] = [];
  private emitIn = 0;

  /**
   * Queue an event for the next packet. When the backlog is already deeper
   * than the scene can drain inside a beat or two, queueing would hold the
   * event's row for many seconds — so the animation yields instead: no
   * particle, the row lands now.
   */
  feed(event: LiveEvent, onLand?: () => void): void {
    if (this.pending.length >= SATURATED_PENDING) {
      onLand?.();
      return;
    }
    this.pending.push({ event, ...(onLand ? { onLand } : {}) });
  }

  /**
   * Advance the emission clock and hand out the next event to spawn, or
   * `undefined` while the beat has not come or the queue is empty. A
   * backlog drains faster so bursts do not lag minutes behind reality.
   */
  next(dt: number): FeedEntry | undefined {
    this.emitIn -= dt;
    if (this.emitIn > 0 || this.pending.length === 0) return undefined;
    const entry = this.pending.shift();
    this.emitIn = this.pending.length > 8 ? 0.05 : 0.18;
    return entry;
  }

  /** Fire every landing callback still queued: the loop is going away. */
  flush(): void {
    for (const entry of this.pending) entry.onLand?.();
    this.pending = [];
  }
}

type Dot = { ox: number; oy: number; phase: number; size: number; kind: "client" | "wall" | "origin" | "dust" };

export class LiveFlowScene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private readonly queue = new FeedQueue();
  private packets: Packet[] = [];
  private flash = 0;
  private ring = 0;
  private refundPulse = 0;
  private time = 0;
  private width = 0;
  private height = 0;
  private client: Point = { x: 0, y: 0 };
  private wall: Point = { x: 0, y: 0 };
  private origin: Point = { x: 0, y: 0 };
  private dots: Dot[] = [];

  private constructor(
    private readonly stage: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
  ) {
    this.ctx = ctx;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(stage);
    this.resize();
  }

  static create(stage: HTMLElement, canvas: HTMLCanvasElement): LiveFlowScene | null {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    return new LiveFlowScene(stage, canvas, ctx);
  }

  /**
   * Detach the resize observer and release every landing callback still owed:
   * the caller stops the animation loop, so no packet lands after this and a
   * row waiting on the beat must not hang on it. The animation never gates
   * the data.
   */
  dispose(): void {
    this.observer.disconnect();
    this.queue.flush();
    for (const p of this.packets) this.land(p);
  }

  /**
   * Queue a real SSE event for the next packet. Order is preserved. `onLand`
   * fires exactly once per fed event: when its packet reaches the wall,
   * immediately when the event draws no packet or the saturated queue drops
   * its particle, or on dispose — so a view can hold the event's row until
   * the animation catches up without the animation ever gating the data.
   */
  feed(event: LiveEvent, onLand?: () => void): void {
    this.queue.feed(event, onLand);
  }

  step(dt: number): void {
    this.time += dt;
    const entry = this.queue.next(dt);
    if (entry !== undefined) this.spawn(entry.event, entry.onLand);

    for (const p of this.packets) {
      p.t += dt * p.speed;
      if (p.kind === "req" && p.t >= 1 && !p.decided) {
        p.decided = true;
        this.land(p);
        if (p.tone === "refused") {
          p.kind = "r402";
          p.t = 0;
          this.flash = 1;
        } else {
          p.kind = "pass";
          p.t = 1;
        }
      }
      if (p.kind === "pass" && p.tone === "refund" && p.t >= 2 && !p.pulsed) {
        p.pulsed = true;
        this.refundPulse = 1;
      }
      if (p.kind === "stellar" && p.t >= 1 && !p.done) {
        p.done = true;
        this.land(p);
        this.ring = 1;
      }
    }
    this.packets = this.packets.filter(
      (p) => !(p.kind === "pass" && p.t > 2.05) && !(p.kind === "r402" && p.t > 1) && !p.done,
    );
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.ring = Math.max(0, this.ring - dt * 0.7);
    this.refundPulse = Math.max(0, this.refundPulse - dt * 1.2);
  }

  draw(): void {
    const ctx = this.ctx;
    const { width: W, height: H, time: t } = this;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";

    const glow = ctx.createRadialGradient(this.wall.x, this.wall.y, 0, this.wall.x, this.wall.y, H * 0.6);
    glow.addColorStop(0, this.flash > 0 ? rgba(COLOR.red, 0.18 * this.flash + 0.05) : "rgba(59,130,246,.12)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.setLineDash([2, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255,255,255,.12)";
    ctx.beginPath();
    ctx.moveTo(this.client.x, this.client.y);
    ctx.lineTo(this.origin.x, this.origin.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // The crypto rail stays drawn: a payment can arrive at any moment.
    ctx.strokeStyle = rgba(COLOR.blue, 0.4);
    ctx.beginPath();
    for (let i = 0; i <= 40; i += 1) {
      const q = this.railPoint(i / 40);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();

    ctx.font = "500 10px JetBrains Mono, monospace";
    ctx.textAlign = "center";
    const a = this.railPoint(0.5);
    ctx.fillStyle = rgba(COLOR.blueLight, 0.85);
    ctx.fillText("exact · redes cripto", a.x, a.y - 10);

    for (const dot of this.dots) {
      const nx = Math.sin(t * 0.8 + dot.phase) * 1.2;
      const ny = Math.cos(t * 0.7 + dot.phase * 1.3) * 1.2;
      let color: Rgb = COLOR.white;
      let alpha = 0.55;
      if (dot.kind === "wall") {
        color = this.flash > 0 ? mix(COLOR.white, COLOR.red, this.flash) : dot.size > 1 ? COLOR.blueLight : COLOR.white;
        alpha = 0.7;
      } else if (dot.kind === "origin") {
        color = COLOR.blueLight;
        alpha = 0.5;
      } else if (dot.kind === "dust") {
        color = COLOR.dust;
        alpha = 0.35;
      }
      const px = dot.kind === "dust" ? (dot.ox + t * 6) % W : dot.ox + nx;
      const py = dot.oy + ny;
      ctx.fillStyle = rgba(color, alpha);
      ctx.fillRect(px, py, dot.size, dot.size);
    }

    if (this.ring > 0) {
      const radius = H * 0.33;
      const count = 160;
      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * 6.28 + t * 0.9;
        ctx.fillStyle = rgba(i % 2 ? COLOR.blue : COLOR.blueLight, this.ring);
        ctx.fillRect(this.wall.x + Math.cos(angle) * radius * 0.42, this.wall.y + Math.sin(angle) * radius, 1.6, 1.6);
      }
    }

    for (const p of this.packets) {
      const trail: Point[] = [];
      let color: Rgb = COLOR.blueLight;
      for (let k = 0; k < 14; k += 1) {
        const tt = p.t - k * 0.012;
        if (tt < 0) break;
        let q: Point;
        if (p.kind === "req" || p.kind === "pass") {
          const u = Math.min(tt, 2.05);
          q =
            u <= 1
              ? { x: this.client.x + (this.wall.x - this.client.x) * u, y: this.client.y + p.jitter * (1 - u) }
              : { x: this.wall.x + (this.origin.x - this.wall.x) * (u - 1), y: this.wall.y };
          if (p.kind === "pass" && tt > 1 && p.tone !== null && p.tone !== "refused") {
            color = COLOR.green;
          } else {
            color = COLOR.blueLight;
          }
        } else if (p.kind === "r402") {
          q = {
            x: this.wall.x - (this.wall.x - this.client.x) * tt,
            y: this.wall.y - Math.sin(tt * Math.PI) * H * 0.1,
          };
          color = COLOR.red;
        } else {
          q = this.railPoint(Math.min(tt, 1));
          color = COLOR.blue;
        }
        trail.push(q);
      }
      trail.forEach((q, k) => {
        ctx.fillStyle = rgba(color, 1 - k / 14);
        ctx.beginPath();
        ctx.arc(q.x, q.y, k ? 1.8 : 3.2, 0, 6.28);
        ctx.fill();
      });
    }

    if (this.refundPulse > 0) {
      ctx.beginPath();
      ctx.arc(this.origin.x, this.origin.y, H * 0.16 * (1 + (1 - this.refundPulse) * 0.6), 0, 6.28);
      ctx.strokeStyle = rgba(COLOR.red, this.refundPulse * 0.8);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (this.flash > 0.05) {
      ctx.font = `800 ${Math.round(H * 0.16)}px Inter, Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = rgba(COLOR.red, this.flash * 0.85);
      ctx.fillText("402", this.wall.x, this.wall.y - H * 0.34 + H * 0.08);
    }

    const names = ["CLIENTE", "AWALL", "ORIGIN"];
    const subs = ["agente / app", "gateway x402", "sua API"];
    const positions = [this.client, this.wall, this.origin];
    ctx.textAlign = "center";
    positions.forEach((at, index) => {
      ctx.font = "600 10px JetBrains Mono, monospace";
      ctx.fillStyle = "rgba(255,255,255,.9)";
      ctx.fillText(names[index] ?? "", at.x, H - 30);
      ctx.font = "500 9.5px JetBrains Mono, monospace";
      ctx.fillStyle = "rgba(148,163,184,.75)";
      ctx.fillText(subs[index] ?? "", at.x, H - 16);
    });

    ctx.globalCompositeOperation = "source-over";
  }

  private spawn(event: LiveEvent, onLand?: () => void): void {
    if (event.type === "payment") {
      // Every settled payment rides the single crypto rail; a `pix` rail is
      // drawn on it too rather than crashing or dropping the event.
      this.packets.push({
        kind: "stellar",
        tone: null,
        t: 0,
        speed: 0.55,
        jitter: 0,
        decided: false,
        pulsed: false,
        done: false,
        ...(onLand ? { onLand } : {}),
      });
      return;
    }
    const tone = event.decision !== undefined ? REQUEST_TONE[event.decision] : undefined;
    if (tone === undefined) {
      // No packet, no landing beat: release the row now instead of never.
      onLand?.();
      return;
    }
    this.packets.push({
      kind: "req",
      tone,
      t: 0,
      speed: 0.75 + Math.random() * 0.2,
      jitter: (Math.random() - 0.5) * 10,
      decided: false,
      pulsed: false,
      done: false,
      ...(onLand ? { onLand } : {}),
    });
  }

  /** Fire a packet's landing callback exactly once. */
  private land(packet: Packet): void {
    const onLand = packet.onLand;
    packet.onLand = undefined;
    onLand?.();
  }

  private resize(): void {
    const size = fitCanvas(this.canvas, this.ctx, this.stage);
    this.width = size.width;
    this.height = size.height;
    const y = this.height * 0.56;
    const edge = this.width < 500 ? 0.15 : 0.12;
    this.client = { x: this.width * edge, y };
    this.wall = { x: this.width * 0.5, y };
    this.origin = { x: this.width * (1 - edge), y };
    this.build();
    this.draw();
  }

  /** Point clouds for the three nodes plus drifting dust. */
  private build(): void {
    const dots: Dot[] = [];
    const H = this.height;
    const scale = Math.min(1, this.width / 640);
    const add = (x: number, y: number, kind: Dot["kind"]): void => {
      dots.push({ ox: x, oy: y, phase: Math.random() * 6.28, size: Math.random() < 0.1 ? 1.6 : 0.9, kind });
    };

    const clientRadius = 26 * scale + 6;
    for (let i = 0; i < 380; i += 1) {
      const angle = Math.random() * 6.28;
      const r = clientRadius * Math.sqrt(Math.random());
      add(this.client.x + Math.cos(angle) * r, this.client.y + Math.sin(angle) * r, "client");
    }

    const halfHeight = H * 0.27;
    const halfWidth = 10 + 6 * scale;
    for (let i = 0; i < 1100; i += 1) {
      let x = 0;
      let y = 0;
      for (;;) {
        y = (Math.random() * 2 - 1) * halfHeight;
        x = (Math.random() * 2 - 1) * halfWidth;
        const row = Math.floor((y + halfHeight) / 14);
        const fy = ((y + halfHeight) / 14) % 1;
        const fx = ((x + halfWidth + (row % 2 ? 7 : 0)) / 14) % 1;
        if ((fy < 0.15 || fx < 0.12) && Math.random() > 0.2) continue;
        break;
      }
      add(this.wall.x + x, this.wall.y + y, "wall");
    }

    const originRadius = 34 * scale + 8;
    for (let i = 0; i < 620; i += 1) {
      const angle = Math.random() * 6.28;
      const r = originRadius * (0.86 + 0.14 * Math.random());
      add(
        this.origin.x + Math.cos(angle) * r * (0.35 + 0.65 * Math.abs(Math.sin(angle + i))),
        this.origin.y + Math.sin(angle) * r,
        "origin",
      );
    }
    for (let i = 0; i < 220; i += 1) add(Math.random() * this.width, Math.random() * H, "dust");
    this.dots = dots;
  }

  /** Position on the crypto payment rail, arcing up from client to wall. */
  private railPoint(t: number): Point {
    const from = this.client;
    const to = this.wall;
    const cx = (from.x + to.x) / 2;
    const cy = from.y - this.height * 0.36;
    const u = 1 - t;
    return {
      x: u * u * from.x + 2 * u * t * cx + t * t * to.x,
      y: u * u * from.y + 2 * u * t * cy + t * t * to.y,
    };
  }
}
