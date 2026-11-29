import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, Hono } from "hono";
import { reservePlaygroundWallet } from "@awall/ledger";
import { generateKeypair, provisionWallet } from "@awall/testnet";
import { STELLAR_TESTNET } from "./config.js";
import { actorOf, type ControlDeps, type ControlEnv } from "./control.js";
import { log } from "./log.js";

/**
 * Wallets one client address may fund per hour. The playground is exposed to
 * the jury, so the friendbot faucet gets a per-client bound; see
 * docs/08-dashboard.md.
 */
const WALLETS_PER_IP = 5;
const WALLETS_PER_IP_WINDOW_MS = 60 * 60 * 1000;

/** Wallets one console session may fund per day. */
const WALLETS_PER_SESSION = 10;
const WALLETS_PER_SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Wallets one gateway instance may fund per UTC day, counted in Postgres so
 * the bound survives a restart. The persisted rows are what the cap reads.
 */
const WALLETS_DAILY_CAP = 100;

type Bucket = { key: string; limit: number; windowMs: number };

/**
 * Fixed-window counters in process memory.
 *
 * Per-IP and per-session limits live here and nowhere else: the only data the
 * endpoint is allowed to persist is the wallet's public key, and the gateway
 * is single-instance while this store is (docs/07-producao.md records the
 * cut).
 */
class FixedWindows {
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
  tryAcquire(buckets: Bucket[], now: number): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const live = new Map<Bucket, number[]>();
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

/** Start of the current UTC day, the window the daily cap counts. */
function startOfUtcDay(now: number): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

/**
 * Best-effort client address for the per-IP limit.
 *
 * Same trust rules as the fingerprint identity in `app.ts`: `X-Forwarded-For`
 * is only read when an edge proxy overwrites it, otherwise any client could
 * forge its way around the limit.
 *
 * @param c - Request context.
 * @param trustProxy - Whether `X-Forwarded-For` may be believed.
 * @returns The client address, or `"unknown"`.
 */
function clientAddress(c: Context<ControlEnv>, trustProxy: boolean): string {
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

/**
 * The scope a bearer-token call shares.
 *
 * `AWALL_ADMIN_TOKEN` names nobody, so every bearer call draws from one
 * bucket; a console session gets its own.
 */
function sessionScope(c: Context<ControlEnv>): string {
  const session = c.get("consoleSession");
  return session ? `session:${session.sessionId}` : "session:bearer";
}

/**
 * Mount `POST /awall/playground/wallet`.
 *
 * Called from {@link mountControl}, after the authorization middleware: the
 * route answers the session or the admin token like every other control
 * endpoint, and it is deliberately not in `isPublicControl`.
 *
 * @param app - Hono application.
 * @param deps - Control plane dependencies plus the testnet adapter.
 */
export function mountPlayground(app: Hono<ControlEnv>, deps: ControlDeps): void {
  const windows = new FixedWindows();

  app.post(`${deps.config.controlPrefix}/playground/wallet`, async (c) => {
    // Anywhere else this mints a real wallet holding real funds. Refuse
    // before a keypair even exists.
    if (deps.config.network !== STELLAR_TESTNET) {
      return c.json({ error: "not_testnet" }, 409);
    }
    if (!deps.testnet) return c.json({ error: "funding_unavailable" }, 503);

    const now = Date.now();
    const refused = windows.tryAcquire(
      [
        {
          key: `ip:${clientAddress(c, deps.config.trustProxy)}`,
          limit: WALLETS_PER_IP,
          windowMs: WALLETS_PER_IP_WINDOW_MS,
        },
        {
          key: sessionScope(c),
          limit: WALLETS_PER_SESSION,
          windowMs: WALLETS_PER_SESSION_WINDOW_MS,
        },
      ],
      now,
    );
    if (!refused.ok) {
      c.header("Retry-After", String(refused.retryAfterSeconds));
      log({ msg: "playground wallet refused", reason: "rate_limited", actor: actorOf(c) });
      return c.json({ error: "rate_limited" }, 429);
    }

    const keys = generateKeypair();
    const dayStart = startOfUtcDay(now);
    const reserved = await reservePlaygroundWallet(deps.db, {
      publicKey: keys.address,
      dailyCap: WALLETS_DAILY_CAP,
      dayStart,
    });
    if (!reserved.ok) {
      c.header("Retry-After", String(Math.ceil((dayStart.getTime() + 86_400_000 - now) / 1000)));
      log({ msg: "playground wallet refused", reason: "daily_cap", actor: actorOf(c) });
      return c.json({ error: "rate_limited" }, 429);
    }

    const funded = await provisionWallet(deps.testnet, keys);
    if (!funded.ok) {
      log({ msg: "playground wallet funding failed", reason: funded.reason, address: funded.address });
      if (funded.reason === "balance_unconfirmed") {
        return c.json({ error: "funding_unconfirmed" }, 502);
      }
      return c.json({ error: "funding_unavailable" }, 503);
    }

    log({ msg: "playground wallet funded", address: funded.wallet.address, actor: actorOf(c) });
    // The secret is written here, into this body, and nowhere else: not the
    // database, not a log line, not an SSE event, not an error message.
    c.header("Cache-Control", "no-store");
    return c.json({
      network: deps.config.network,
      address: funded.wallet.address,
      secret: keys.secret,
      xlm: funded.wallet.xlm,
    });
  });
}
