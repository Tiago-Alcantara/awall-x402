import { describe, expect, it } from "vitest";
import { FixedWindows } from "../src/ratelimit.js";

describe("FixedWindows memory bound", () => {
  it("stops growing once it holds the configured number of keys", () => {
    // The map serves public endpoints whose key partly comes from the
    // caller; a spray of distinct keys must not be a memory sink.
    const windows = new FixedWindows(64);
    const now = 1_000_000_000_000;
    for (let i = 0; i < 1_000; i += 1) {
      windows.tryAcquire(
        [{ key: `ip:10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, limit: 1_000, windowMs: 3_600_000 }],
        now,
      );
    }
    expect(windows.size).toBeLessThanOrEqual(64);
  });

  it("reclaims expired keys before it evicts a live one", () => {
    const windows = new FixedWindows(2);
    const start = 1_000_000_000_000;
    // One short-lived key and one still inside its window.
    windows.tryAcquire([{ key: "stale:ofr_old", limit: 60, windowMs: 1_000 }], start);
    windows.tryAcquire([{ key: "live:ofr_hot", limit: 1, windowMs: 60_000 }], start);

    // Past the short window: a fresh key pushes the map over the bound, and
    // the expired entry is what goes.
    const allowed = windows.tryAcquire(
      [{ key: "fresh:ofr_new", limit: 60, windowMs: 60_000 }],
      start + 5_000,
    );
    expect(allowed.ok).toBe(true);
    expect(windows.size).toBe(2);

    // The live key kept its hit: at limit 1 it still refuses. Had it been
    // evicted this call would be its first hit and would pass.
    expect(
      windows.tryAcquire([{ key: "live:ofr_hot", limit: 1, windowMs: 60_000 }], start + 5_000).ok,
    ).toBe(false);
  });

  it("drops keys whose window has lapsed when it next sees them", () => {
    const windows = new FixedWindows(64);
    const start = 1_000_000_000_000;
    windows.tryAcquire([{ key: "offer:ofr_a", limit: 60, windowMs: 60_000 }], start);
    expect(windows.size).toBe(1);
    // A day later the same key reads as brand new; the stale entry is gone.
    expect(
      windows.tryAcquire([{ key: "offer:ofr_a", limit: 60, windowMs: 60_000 }], start + 86_400_000).ok,
    ).toBe(true);
    expect(windows.size).toBe(1);
  });
});

describe("FixedWindows refusal path", () => {
  it("allocates no entry for a request that is refused", () => {
    const windows = new FixedWindows();
    const now = 1_000_000_000_000;
    const shared = { key: "ip:203.0.113.9", limit: 1, windowMs: 3_600_000 };
    // Charge the shared bucket to its limit so every later call refuses.
    expect(windows.tryAcquire([shared], now).ok).toBe(true);
    expect(windows.tryAcquire([shared], now).ok).toBe(false);
    const before = windows.size;

    // A refused checkout attempt must not leave an offer-key entry behind:
    // each refusal used to create one, which is the unbounded growth the
    // limiter exists to prevent.
    for (let i = 0; i < 100; i += 1) {
      const refused = windows.tryAcquire(
        [shared, { key: `offer:ofr_${i}`, limit: 300, windowMs: 3_600_000 }],
        now,
      );
      expect(refused.ok).toBe(false);
    }
    expect(windows.size).toBe(before);
  });

  it("records no hit in the buckets that still had room", () => {
    const windows = new FixedWindows();
    const now = 1_000_000_000_000;
    const fresh = { key: "ip:198.51.100.1", limit: 2, windowMs: 60_000 };
    const full = { key: "session:bearer", limit: 1, windowMs: 60_000 };
    expect(windows.tryAcquire([full], now).ok).toBe(true);

    // Refused because `full` is spent; `fresh` had room but is not charged
    // and its key is not even stored.
    expect(windows.tryAcquire([fresh, full], now).ok).toBe(false);
    expect(windows.size).toBe(1);
    // So `fresh` still has both of its hits left.
    expect(windows.tryAcquire([fresh], now).ok).toBe(true);
    expect(windows.tryAcquire([fresh], now).ok).toBe(true);
    expect(windows.tryAcquire([fresh], now).ok).toBe(false);
  });
});
