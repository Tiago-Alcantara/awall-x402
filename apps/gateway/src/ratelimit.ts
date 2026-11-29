import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/** One counted scope: the key that is charged and its window. */
export type RateBucket = { key: string; limit: number; windowMs: number };

/** Buckets a {@link FixedWindows} holds at once. Bounds memory under a flood of distinct keys. */
export const MAX_WINDOWS = 50_000;

type Window = {
  /** Recorded hits inside the current window. */
  hits: number[];
  /** When the last hit leaves the window: the moment the entry can be dropped. */
  expiresAt: number;
};

/**
 * Fixed-window counters in process memory.
 *
 * Operational limits live here and nowhere else: they exist to bound load on
 * this gateway, the gateway is single-instance while this store is, and
 * `docs/07-producao.md` records the cut.
 *
 * The store itself is bounded too. Entries expire with their window and, past
 * `maxWindows`, the stalest keys are evicted first — a caller spraying unique
 * offer ids cannot grow the map without limit. A refused call records
 * nothing: refusal is not a resource the caller gets to spend.
 */
export class FixedWindows {
  private readonly hits = new Map<string, Window>();

  constructor(private readonly maxWindows = MAX_WINDOWS) {}

  /** Buckets currently held. Exposed for tests and for bounding assertions. */
  get size(): number {
    return this.hits.size;
  }

  /**
   * Check every bucket and, when all of them allow, record the hit in each.
   *
   * Check and record are one synchronous step: on a single-threaded runtime no
   * concurrent call slips between the read and the write, so the limits hold
   * under parallel requests. The refuse path writes nothing: no hit is
   * recorded and no key is allocated — a refused caller must not be able to
   * spend memory either.
   *
   * @param buckets - Scopes to charge this attempt to.
   * @param now - Current epoch milliseconds.
   * @returns Success, or how many seconds to wait before retrying.
   */
  tryAcquire(buckets: RateBucket[], now: number): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const live = new Map<RateBucket, number[]>();
    let waitMs = 0;
    for (const bucket of buckets) {
      const entry = this.hits.get(bucket.key);
      let hits: number[] = [];
      if (entry) {
        if (entry.expiresAt <= now) {
          this.hits.delete(bucket.key);
        } else {
          hits = entry.hits.filter((at) => now - at < bucket.windowMs);
        }
      }
      live.set(bucket, hits);
      if (hits.length >= bucket.limit) {
        const wait = (hits[0] ?? now) + bucket.windowMs - now;
        if (wait > waitMs) waitMs = wait;
      }
    }
    if (waitMs > 0) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    for (const [bucket, hits] of live) {
      hits.push(now);
      // Delete first so the reinsert lands at the tail: iteration order then
      // walks least-recently-charged to most, which is what eviction evicts.
      this.hits.delete(bucket.key);
      this.hits.set(bucket.key, { hits, expiresAt: now + bucket.windowMs });
    }
    this.cap(now);
    return { ok: true };
  }

  /**
   * Keep the map at most `maxWindows` entries.
   *
   * Expired entries go first; if that is not enough the least recently
   * charged keys go until the bound holds, so a flood of fresh keys costs the
   * attacker its own oldest entries, not new memory.
   */
  private cap(now: number): void {
    if (this.hits.size <= this.maxWindows) return;
    for (const [key, entry] of this.hits) {
      if (this.hits.size <= this.maxWindows) break;
      if (entry.expiresAt <= now) this.hits.delete(key);
    }
    while (this.hits.size > this.maxWindows) {
      const oldest = this.hits.keys().next();
      if (oldest.done) break;
      this.hits.delete(oldest.value);
    }
  }
}

/**
 * Best-effort client address for per-client limits and the fingerprint
 * identity.
 *
 * `X-Forwarded-For` is only read when an edge proxy overwrites it
 * (`AWALL_TRUST_PROXY`), otherwise any client could forge its way around the
 * limit. Behind more than one trusted hop the edge is still the one writing
 * the value the gateway sees: Caddy with `trusted_proxies` replaces the header
 * with the real client address instead of appending its own hop, so the first
 * entry remains the client.
 *
 * @param c - Request context.
 * @param trustProxy - Whether `X-Forwarded-For` may be believed.
 * @returns The client address, or `"unknown"`.
 */
export function clientAddress(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    const address = getConnInfo(c).remote.address;
    if (address) return address;
  } catch {
    // no socket (tests, or a non-node runtime)
  }
  return "unknown";
}
