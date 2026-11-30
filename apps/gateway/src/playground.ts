import type { Context, Hono } from "hono";
import { reservePlaygroundWallet } from "@awall/ledger";
import { generateKeypair, provisionWallet } from "@awall/testnet";
import { STELLAR_TESTNET } from "./config.js";
import { actorRef, authorized, type ControlDeps, type ControlEnv } from "./control.js";
import { log } from "./log.js";
import { FixedWindows, clientAddress } from "./ratelimit.js";

/**
 * Wallets one client address may fund per hour. The playground is exposed to
 * the jury, so the friendbot faucet gets a per-client bound; see
 * docs/08-dashboard.md.
 */
const WALLETS_PER_IP = 20;
const WALLETS_PER_IP_WINDOW_MS = 60 * 60 * 1000;

/** Wallets one console session, or the admin token, may fund per day. */
const WALLETS_PER_SESSION = 30;
const WALLETS_PER_SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Wallets every anonymous caller together may fund per day. Higher than a
 * session's: all the evaluating agents share this one bucket, and the daily
 * cap below is what bounds the faucet.
 */
const WALLETS_ANONYMOUS = 50;

/**
 * Wallets one gateway instance may fund per UTC day, counted in Postgres so
 * the bound survives a restart. The persisted rows are what the cap reads.
 */
const WALLETS_DAILY_CAP = 200;

/** Start of the current UTC day, the window the daily cap counts. */
function startOfUtcDay(now: number): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

/**
 * The per-day bucket a call draws from, and its size.
 *
 * A console session gets its own. `AWALL_ADMIN_TOKEN` names nobody, so every
 * bearer call shares one; anonymous callers share another, apart from it, so
 * the agents cannot spend the operator's allowance or the other way round.
 */
function sessionScope(c: Context<ControlEnv>, adminToken: string): { key: string; limit: number } {
  const session = c.get("consoleSession");
  if (session) return { key: `session:${session.sessionId}`, limit: WALLETS_PER_SESSION };
  if (authorized(c.req.raw.headers, adminToken)) return { key: "session:bearer", limit: WALLETS_PER_SESSION };
  return { key: "anonymous", limit: WALLETS_ANONYMOUS };
}

/**
 * Mount `POST /awall/playground/wallet`.
 *
 * Called from {@link mountControl}, after the authorization middleware: the
 * route is listed in `isPublicControl`, so it answers without a session or
 * the admin token — an evaluating agent mints its own throwaway wallet. The
 * abuse surface is bounded here, not at the door: the per-IP, per-session
 * and daily caps below are what hold the faucet, and outside
 * `stellar:testnet` the route refuses before a keypair exists.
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
        { ...sessionScope(c, deps.config.adminToken), windowMs: WALLETS_PER_SESSION_WINDOW_MS },
      ],
      now,
    );
    if (!refused.ok) {
      c.header("Retry-After", String(refused.retryAfterSeconds));
      log({ msg: "playground wallet refused", reason: "rate_limited", actor: actorRef(c, deps.config.trustProxy) });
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
      log({ msg: "playground wallet refused", reason: "daily_cap", actor: actorRef(c, deps.config.trustProxy) });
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

    log({
      msg: "playground wallet funded",
      address: funded.wallet.address,
      actor: actorRef(c, deps.config.trustProxy),
    });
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
