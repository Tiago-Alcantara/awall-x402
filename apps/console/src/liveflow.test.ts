import { describe, expect, it } from "vitest";
import type { LiveEvent } from "./api";
import { landedLiveRows, landLiveRow, liveEventKey } from "./flow";
import { FeedQueue, SATURATED_PENDING } from "./liveflow";

const req = (id: string): LiveEvent => ({
  type: "request",
  at: "2026-11-30T10:00:00.000Z",
  requestId: id,
  identityId: "idt_live",
  route: "GET /v1/search",
  decision: "allow_free",
});

/** Step the queue's clock past each beat until `count` events have spawned. */
function drain(feed: FeedQueue, count: number): LiveEvent[] {
  const spawned: LiveEvent[] = [];
  for (let i = 0; i < 10_000 && spawned.length < count; i += 1) {
    const entry = feed.next(0.2);
    if (entry !== undefined) spawned.push(entry.event);
  }
  return spawned;
}

describe("live scene packet feed", () => {
  it("emits one event per beat and never fires its landing callback", () => {
    const feed = new FeedQueue();
    let lands = 0;
    feed.feed(req("req_1"), () => {
      lands += 1;
    });
    // The packet spawns on the first frame after the event — the row lands
    // later, when that packet reaches the wall (#124's sync is untouched).
    expect(feed.next(0.016)?.event.requestId).toBe("req_1");
    expect(lands).toBe(0);
  });

  it("drains queued events oldest first", () => {
    const feed = new FeedQueue();
    for (let i = 0; i < 5; i += 1) feed.feed(req(`req_${i}`));
    expect(drain(feed, 5).map((entry) => entry.requestId)).toEqual([
      "req_0",
      "req_1",
      "req_2",
      "req_3",
      "req_4",
    ]);
  });

  it("speeds the drain while the backlog is deep and slows once it clears", () => {
    const feed = new FeedQueue();
    for (let i = 0; i < 10; i += 1) feed.feed(req(`req_${i}`));
    expect(feed.next(0.05)?.event.requestId).toBe("req_0");
    // Backlog still > 8: the next packet comes one fast beat later.
    expect(feed.next(0.05)?.event.requestId).toBe("req_1");
    // Backlog back under the mark: the cadence relaxes to the normal beat.
    expect(feed.next(0.05)).toBeUndefined();
    expect(feed.next(0.13)?.event.requestId).toBe("req_2");
  });

  it("releases the newest rows at once when a burst outruns the drain", () => {
    const feed = new FeedQueue();
    const landed: string[] = [];
    const burst = 3 * SATURATED_PENDING;
    // The burst lands inside a single frame gap — far faster than the
    // 50ms drain. Before the fix the whole 80-row window sat in the queue
    // waiting for beats, and the Ao vivo table read as empty (#125).
    for (let i = 0; i < burst; i += 1) {
      const id = `req_${i}`;
      feed.feed(req(id), () => landed.push(id));
    }
    // Every event past the saturated queue landed at feed time — the
    // newest rows, in arrival order, and they cover most of the 80-row
    // window the table renders.
    expect(landed).toEqual(
      Array.from({ length: burst - SATURATED_PENDING }, (_, i) => `req_${SATURATED_PENDING + i}`),
    );
    // The head of the queue still waits for its packet's beat.
    expect(landed).not.toContain("req_0");
  });

  it("hands each event to exactly one exit: spawn beat, saturation drop or flush", () => {
    const feed = new FeedQueue();
    const dropped: string[] = [];
    const total = 2 * SATURATED_PENDING + 10;
    for (let i = 0; i < total; i += 1) {
      const id = `req_${i}`;
      feed.feed(req(id), () => dropped.push(id));
    }
    // Saturated: only the first SATURATED_PENDING events queued, the rest
    // landed at feed time — the newest rows, in arrival order.
    expect(dropped).toHaveLength(total - SATURATED_PENDING);
    const spawned = drain(feed, SATURATED_PENDING);
    expect(spawned).toHaveLength(SATURATED_PENDING);
    expect(spawned.map((entry) => entry.requestId)).toEqual(
      Array.from({ length: SATURATED_PENDING }, (_, i) => `req_${i}`),
    );
    // Disjoint exits: no event both spawned and dropped.
    expect(spawned.some((entry) => dropped.includes(entry.requestId ?? ""))).toBe(false);
  });

  it("flushes every queued landing on dispose, exactly once per event", () => {
    const feed = new FeedQueue();
    const landed = new Map<string, number>();
    for (let i = 0; i < 6; i += 1) {
      const id = `req_${i}`;
      feed.feed(req(id), () => landed.set(id, (landed.get(id) ?? 0) + 1));
    }
    feed.next(0.05); // req_0 spawned; its beat belongs to the packet now
    feed.flush();
    feed.flush(); // idempotent
    expect([...landed.keys()].sort()).toEqual(["req_1", "req_2", "req_3", "req_4", "req_5"]);
    expect([...landed.values()]).toEqual([1, 1, 1, 1, 1]);
  });

  it("keeps the whole stream window renderable through a sustained burst", () => {
    const feed = new FeedQueue();
    let landed: ReadonlySet<string> = new Set();
    const stream: LiveEvent[] = [];
    // Simulate the console's seam: a stream that keeps the newest 80 rows
    // and a landed set fed by the scene's callbacks.
    const push = (event: LiveEvent) => {
      stream.unshift(event);
      if (stream.length > 80) stream.pop();
      const key = liveEventKey(event);
      feed.feed(event, () => {
        landed = landLiveRow(landed, key);
      });
    };
    // Warm-up: the first events queue for their beat — the #124 sync that
    // stays. Once the queue saturates the invariant must hold forever.
    for (let i = 0; i < SATURATED_PENDING; i += 1) push(req(`warm_${i}`));
    // 300 frames, 4 events each — ~80 events per drain beat: the queue is
    // saturated the whole time.
    for (let i = 0; i < 300; i += 1) {
      for (let k = 0; k < 4; k += 1) push(req(`req_${i * 4 + k}`));
      feed.next(0.05);
      // The invariant the bug broke: while the stream holds rows, the table
      // never renders the empty state — and the newest row is always landed.
      expect(landedLiveRows(stream, landed).length).toBeGreaterThan(0);
      expect(landed.has(liveEventKey(stream[0]!))).toBe(true);
    }
  });
});
