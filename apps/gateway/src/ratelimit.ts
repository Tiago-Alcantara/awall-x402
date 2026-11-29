import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/** One counted scope: the key that is charged and its window. */
export type RateBucket = { key: string; limit: number; windowMs: number };

/**
 * Fixed-window counters in process memory.
 *
 * Operational limits live here and nowhere else: they exist to bound load on
 * this gateway, the gateway is single-instance while this store is, and
 * `docs/07-producao.md` records the cut.
 */
export class FixedWindows {
  private readonly hits = new Map<string, number[]>();

  /**
   * Check every bucket and, when all of them allow, record the hit in each.
   *
   * Check and record are one synchronous step: on a single-threaded runtime no
   * concurrent call slips between the read and the write, so the limits hold
   * under parallel requests.
   *
   * @param buckets - Scopes to charge this attempt to.
   * @param now - Current epoch milliseconds.
   * @returns Success, or how many seconds to wait before retrying.
   */
  tryAcquire(buckets: RateBucket[], now: number): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const live = new Map<RateBucket, number[]>();
    let waitMs = 0;
    for (const bucket of buckets) {
      const hits = (this.hits.get(bucket.key) ?? []).filter((at) => now - at < bucket.windowMs);
      live.set(bucket, hits);
      this.hits.set(bucket.key, hits);
      if (hits.length >= bucket.limit) {
        const wait = (hits[0] ?? now) + bucket.windowMs - now;
        if (wait > waitMs) waitMs = wait;
      }
    }
    if (waitMs > 0) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    for (const hits of live.values()) hits.push(now);
    return { ok: true };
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
