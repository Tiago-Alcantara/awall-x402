import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { streamSSE } from "hono/streaming";
import { cors } from "hono/cors";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context, Hono } from "hono";
import {
  getIdentity,
  listAdminAudit,
  listIdentities,
  listLedgerEntries,
  listOffers,
  listPayments,
  listPolicyVersions,
  listUsageEvents,
  listUsageRollups,
  probeDatabase,
  purgeUsageEvents,
  savePolicyVersion,
  summarizeAbuse,
  summarizeRevenue,
  summarizeUsage,
  writeAdminAudit,
  revokeConsoleSession,
  type ConsoleSessionActor,
  type Database,
} from "@awall/ledger";
import {
  RouteTable,
  abuseMultiplier,
  decide,
  policySchema,
  type Policy,
} from "@awall/policy";
import { checkStellarExactSupport, type FacilitatorClient } from "@awall/settlement";
import type { AbacatePayClient } from "@awall/pix";
import type { StellarTestnet } from "@awall/testnet";
import { withDeploymentOrigin, type GatewayConfig } from "./config.js";
import { bodyJson, readBody } from "./body.js";
import { clientAddress } from "./ratelimit.js";
import { mountPlayground } from "./playground.js";
import {
  MAX_PASSWORD_BYTES,
  MAX_USERNAME_LENGTH,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  login as signIn,
  resolveSession,
} from "./auth.js";
import { log } from "./log.js";

export type LiveEvent =
  | {
      type: "request";
      at: string;
      /** One id per HTTP attempt; a retry of the same request gets a new one. */
      requestId: string;
      /**
       * The offer this attempt created (the 402 that carried it) or explicitly
       * referenced in `PAYMENT-SIGNATURE`. A plain debit against the identity's
       * balance names no offer.
       */
      offerId?: string;
      /** Why a refused payment was refused; unset on served requests. */
      errorReason?: string;
      identityId: string;
      route: string;
      decision: string;
      credits: number;
      originStatus: number | null;
      latencyMs: number;
      quotaScope: string;
    }
  | {
      type: "payment";
      at: string;
      /** HTTP attempt that confirmed the credit (pay request, webhook or poll). */
      requestId: string;
      /** Offer the confirmed payment settles. Emitted once, when credits land. */
      offerId: string;
      identityId: string;
      rail: string;
      amount: string;
      asset: string;
      creditedCredits: number;
      transaction: string;
    };

/**
 * Request-scoped values the control plane sets.
 *
 * The session is resolved once, by the authorization middleware, and read
 * again by the audit trail: an administrative action is attributed to the
 * person who signed in, not to a header the caller chose.
 */
export type ControlEnv = {
  Variables: {
    consoleSession: ConsoleSessionActor | undefined;
  };
};

export type PolicyHolder = {
  current(): Policy;
  source(): "yaml" | "override";
  replace(policy: Policy, source: "yaml" | "override"): void;
};

type Listener = (event: LiveEvent) => void;

/** In-process fan-out for the live console. One gateway process, one bus. */
export class LiveBus {
  private readonly listeners = new Set<Listener>();

  publish(event: LiveEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/**
 * How long a stream ticket stays valid.
 *
 * `EventSource` cannot send an `Authorization` header, so the browser has to
 * put something in the URL. A URL reaches access logs, proxy logs and browser
 * history, so what travels there is this ticket and never the admin token: it
 * dies after one use and after a few seconds.
 */
export const STREAM_TICKET_TTL_MS = 30_000;

/** Tickets held at once. A console tab needs one; the rest is noise. */
const MAX_LIVE_TICKETS = 64;

/** SHA-256 of a ticket. The store keeps the digest, never the ticket itself. */
function ticketDigest(ticket: string): string {
  return createHash("sha256").update(ticket).digest("hex");
}

/**
 * Single-use tickets for the SSE stream.
 *
 * In process memory, like the live bus and the free-quota bucket: the gateway is
 * single-instance while those are, and `docs/07-producao.md` records the cut.
 */
export class StreamTicketStore {
  private readonly expiresAt = new Map<string, number>();

  /**
   * Mint a ticket. The caller has already proved it holds the admin token.
   *
   * @param now - Current epoch milliseconds.
   * @returns The ticket and how long it lasts.
   */
  issue(now: number = Date.now()): { ticket: string; expiresInMs: number } {
    this.prune(now);
    while (this.expiresAt.size >= MAX_LIVE_TICKETS) {
      const oldest = this.expiresAt.keys().next();
      if (oldest.done) break;
      this.expiresAt.delete(oldest.value);
    }
    const ticket = randomBytes(32).toString("base64url");
    this.expiresAt.set(ticketDigest(ticket), now + STREAM_TICKET_TTL_MS);
    return { ticket, expiresInMs: STREAM_TICKET_TTL_MS };
  }

  /**
   * Spend a ticket. A ticket works once, whether or not it had expired.
   *
   * @param ticket - Value read from the query string.
   * @param now - Current epoch milliseconds.
   * @returns `true` when the ticket was live.
   */
  consume(ticket: string | undefined, now: number = Date.now()): boolean {
    this.prune(now);
    if (!ticket) return false;
    const digest = ticketDigest(ticket);
    const expiresAt = this.expiresAt.get(digest);
    if (expiresAt === undefined) return false;
    this.expiresAt.delete(digest);
    return expiresAt > now;
  }

  private prune(now: number): void {
    for (const [digest, at] of this.expiresAt) {
      if (at <= now) this.expiresAt.delete(digest);
    }
  }
}

/** Largest page the control plane serves. Documented in docs/08-dashboard.md. */
export const MAX_PAGE_LIMIT = 200;
/** Page size when the caller asks for none. */
export const DEFAULT_PAGE_LIMIT = 50;

type Page = { limit: number; offset: number };

/**
 * Read `limit` and `offset` from the query string.
 *
 * Anything unparseable falls back to the default instead of answering 400: the
 * console builds these, and a bad page is not worth a failed screen.
 *
 * @param limitParam - Raw `limit` query parameter.
 * @param offsetParam - Raw `offset` query parameter.
 * @returns A limit inside `[1, MAX_PAGE_LIMIT]` and a non-negative offset.
 */
function readPage(limitParam: string | undefined, offsetParam: string | undefined): Page {
  return {
    limit: boundedInt(limitParam, DEFAULT_PAGE_LIMIT, 1, MAX_PAGE_LIMIT),
    offset: boundedInt(offsetParam, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Split a page of `limit + 1` rows into what to show and whether more exist.
 *
 * @param rows - Rows read with `limit + 1` as the SQL limit.
 * @param page - The requested page.
 * @returns The rows to serialize and the page descriptor for the response.
 */
function splitPage<T>(
  rows: T[],
  page: Page,
): { rows: T[]; page: { limit: number; offset: number; hasMore: boolean; nextOffset: number | null } } {
  const hasMore = rows.length > page.limit;
  return {
    rows: hasMore ? rows.slice(0, page.limit) : rows,
    page: {
      limit: page.limit,
      offset: page.offset,
      hasMore,
      nextOffset: hasMore ? page.offset + page.limit : null,
    },
  };
}

/**
 * Hold the policy in force and where it came from.
 *
 * @param initial - Policy the app starts with.
 * @param initialSource - `"override"` when `initial` is a persisted console
 *   policy rather than the YAML file, so `GET /awall/policy` does not report
 *   `yaml` while serving the stored one.
 * @returns The holder.
 */
export function createPolicyHolder(
  initial: Policy,
  initialSource: "yaml" | "override" = "yaml",
): PolicyHolder {
  let policy = initial;
  let source: "yaml" | "override" = initialSource;
  return {
    current: () => policy,
    source: () => source,
    replace(next, nextSource) {
      policy = next;
      source = nextSource;
    },
  };
}

export type ControlDeps = {
  db: Database;
  config: GatewayConfig;
  holder: PolicyHolder;
  bus: LiveBus;
  facilitator: FacilitatorClient | null;
  pix: AbacatePayClient | null;
  /** Testnet adapter the playground wallet funds accounts through. */
  testnet: StellarTestnet | null;
};

/**
 * Mount the operator API.
 *
 * Every route here takes a console session or `AWALL_ADMIN_TOKEN`, in that
 * order. `POST /awall/auth/login`, the public offer status and the Pix webhook
 * are mounted separately and stay unauthenticated.
 *
 * @param app - Hono application.
 * @param deps - Ledger, policy and the live event bus.
 */
export function mountControl(app: Hono<ControlEnv>, deps: ControlDeps): void {
  const prefix = deps.config.controlPrefix;
  const streamPath = `${prefix}/stats/stream`;
  const tickets = new StreamTicketStore();

  app.use(
    `${prefix}/*`,
    cors({
      origin: (origin) => {
        if (!origin) return deps.config.consoleOrigins[0] ?? "";
        return deps.config.consoleOrigins.includes(origin) ? origin : "";
      },
      allowHeaders: ["Authorization", "Content-Type", "X-AWall-Actor"],
      allowMethods: ["GET", "POST", "PUT", "OPTIONS"],
      // The console sends its session cookie, so the browser needs an exact
      // origin echoed back and this header. The origin callback above never
      // answers `*`, which is what makes that legal.
      credentials: true,
      maxAge: 600,
    }),
  );

  app.use(`${prefix}/*`, async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (c.req.method === "OPTIONS") return next();
    // A session comes first, because it names a person and the audit trail
    // wants that name — on public endpoints too: a signed-in call to one is
    // still that person's call. The bearer token stays as the fallback:
    // scripts/demo.sh and the examples in deploy/README.md are built on it.
    const session = await resolveSession(deps.db, getCookie(c, SESSION_COOKIE));
    if (session) c.set("consoleSession", session);
    if (isPublicControl(path, prefix, c.req.method)) return next();
    if (session) return next();
    if (authorized(c.req.raw.headers, deps.config.adminToken)) return next();
    // Only the stream takes a ticket, and only a ticket: the admin token never
    // travels in a query string, because a query string is logged everywhere.
    if (path === streamPath && tickets.consume(c.req.query("ticket"))) return next();
    return c.json({ error: "unauthorized" }, 401);
  });

  app.post(`${prefix}/auth/login`, async (c) => {
    const bodyRead = await readBody(c.req.raw, deps.config.maxBodyBytes, deps.config.bodyReadTimeoutMs);
    if (!bodyRead.ok) return c.json({ error: bodyRead.error }, bodyRead.status);
    const credentials = readLoginBody(bodyJson(bodyRead.body));
    if (!credentials) return c.json({ error: "invalid_body" }, 400);
    const result = await signIn(deps.db, credentials);
    if (!result.ok) {
      // One message, one status, one cost, whether the username exists or the
      // password is wrong. The username stays out of the log too: a log of
      // refused attempts would enumerate the users just as well.
      log({ msg: "console login refused" });
      return c.json({ error: "invalid_credentials" }, 401);
    }
    setCookie(c, SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: isHttps(c),
      path: "/",
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
    log({ msg: "console login", actor: result.user.username });
    return c.json({ user: result.user, expiresAt: result.expiresAt.toISOString() });
  });

  app.post(`${prefix}/auth/logout`, async (c) => {
    const session = c.get("consoleSession");
    // Reached with the bearer token: there is no session to end.
    if (!session) return c.json({ error: "no_session" }, 401);
    await revokeConsoleSession(deps.db, session.sessionId);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    log({ msg: "console logout", actor: session.username });
    return c.json({ ok: true });
  });

  app.get(`${prefix}/auth/me`, (c) => {
    const session = c.get("consoleSession");
    if (!session) {
      return c.json({
        auth: "bearer",
        user: null,
        readOnlyControl: deps.config.readOnlyControl,
      });
    }
    return c.json({
      auth: "session",
      user: { id: session.userId, username: session.username },
      expiresAt: session.expiresAt.toISOString(),
      readOnlyControl: deps.config.readOnlyControl,
    });
  });

  app.post(`${prefix}/stats/stream-ticket`, (c) => {
    const minted = tickets.issue();
    // The ticket itself is never logged, here or anywhere else.
    log({ msg: "stream ticket issued", actor: actorOf(c) });
    return c.json({ ticket: minted.ticket, expiresInMs: minted.expiresInMs });
  });

  app.get(streamPath, (c) => {
    return streamSSE(c, async (stream) => {
      const unsubscribe = deps.bus.subscribe((event) => {
        void stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      });
      stream.onAbort(() => unsubscribe());
      while (true) {
        await stream.sleep(15_000);
        await stream.writeSSE({ event: "ping", data: "{}" });
      }
    });
  });

  app.get(`${prefix}/stats/summary`, async (c) => {
    const window = c.req.query("window") ?? "1h";
    const from = windowStart(window);
    const usage = await summarizeUsage(deps.db, from);
    const revenue = (await summarizeRevenue(deps.db, from)).map((row) => ({
      ...row,
      code: assetCode(row, deps.config),
    }));
    const byDecision: Record<string, number> = {};
    let credits = 0;
    for (const row of usage) {
      byDecision[row.decision] = row.requests;
      credits += row.credits;
    }
    // Averaged in SQL over every identity. Averaging a page would describe the
    // page and claim to describe the tenant.
    const abuse = await summarizeAbuse(deps.db);
    const policy = deps.holder.current();
    return c.json({
      window,
      from: from.toISOString(),
      requests: usage.reduce((sum, row) => sum + row.requests, 0),
      byDecision,
      recoveredRequests: byDecision["allow_credit"] ?? 0,
      credits,
      revenue,
      infra: {
        usdPerCredit: deps.config.infraUsdPerCredit,
        estimatedUsd: credits * deps.config.infraUsdPerCredit,
      },
      abuse: {
        identities: abuse.identities,
        avgScore: abuse.avgScore,
        avgMultiplier: abuseMultiplier(abuse.avgScore, policy.pricing.max_multiplier),
      },
    });
  });

  app.get(`${prefix}/usage`, async (c) => {
    const rows = await listUsageEvents(deps.db, {
      from: parseDate(c.req.query("from")),
      to: parseDate(c.req.query("to")),
      identityId: c.req.query("identityId"),
      decision: c.req.query("decision"),
    });
    return c.json({ events: rows.map(jsonSafe) });
  });

  app.get(`${prefix}/usage/rollups`, async (c) => {
    const rows = await listUsageRollups(deps.db, {
      from: parseDate(c.req.query("from")),
      to: parseDate(c.req.query("to")),
      identityId: c.req.query("identityId"),
    });
    return c.json({ rollups: rows.map(jsonSafe) });
  });

  app.post(`${prefix}/maintenance/purge`, async (c) => {
    if (deps.config.readOnlyControl) {
      return c.json({ error: "control_plane_readonly" }, 403);
    }
    const olderThan = new Date(Date.now() - deps.config.usageRetentionMs);
    const deleted = await purgeUsageEvents(deps.db, olderThan);
    await writeAdminAudit(deps.db, {
      action: "purge_usage_events",
      actor: actorOf(c),
      payload: { olderThan: olderThan.toISOString(), deleted },
      result: "ok",
    });
    return c.json({ deleted, olderThan: olderThan.toISOString() });
  });

  app.get(`${prefix}/identities`, async (c) => {
    const policy = deps.holder.current();
    const page = readPage(c.req.query("limit"), c.req.query("offset"));
    // One row past the page, so the answer can say whether another page exists
    // instead of truncating in silence.
    const read = splitPage(await listIdentities(deps.db, page.limit + 1, page.offset), page);
    return c.json({
      identities: read.rows.map((identity) => ({
        id: identity.id,
        kind: identity.kind,
        wallet: identity.wallet,
        abuseScore: identity.abuseScore,
        multiplier: abuseMultiplier(identity.abuseScore, policy.pricing.max_multiplier),
        creditBalance: identity.creditBalance.toString(),
        firstSeenAt: identity.firstSeenAt.toISOString(),
        lastSeenAt: identity.lastSeenAt.toISOString(),
      })),
      page: read.page,
    });
  });

  app.get(`${prefix}/identities/:id`, async (c) => {
    const id = c.req.param("id");
    const policy = deps.holder.current();
    // Read the row by key. Scanning a page of identities to find one both
    // missed anybody past the page and did the work of a full table read.
    const identity = await getIdentity(deps.db, id);
    if (!identity) return c.json({ error: "identity_not_found" }, 404);
    const page = readPage(c.req.query("limit"), c.req.query("offset"));
    const ledger = splitPage(
      await listLedgerEntries(deps.db, id, page.limit + 1, page.offset),
      page,
    );
    // Receipts still come from the newest page of offers, so an identity whose
    // offers fell off that page shows none. Paging them needs an identity
    // filter in @awall/ledger and is not part of this change.
    const ownedOffers = (await listOffers(deps.db)).filter((offer) => offer.identityId === id);
    const payments = (await listPayments(deps.db)).filter((payment) =>
      ownedOffers.some((offer) => offer.id === payment.offerId),
    );
    return c.json({
      identity: {
        id: identity.id,
        kind: identity.kind,
        wallet: identity.wallet,
        abuseScore: identity.abuseScore,
        multiplier: abuseMultiplier(identity.abuseScore, policy.pricing.max_multiplier),
        creditBalance: identity.creditBalance.toString(),
        firstSeenAt: identity.firstSeenAt.toISOString(),
        lastSeenAt: identity.lastSeenAt.toISOString(),
      },
      ledger: ledger.rows.map(jsonSafe),
      ledgerPage: ledger.page,
      payments: payments.map(jsonSafe),
    });
  });

  app.get(`${prefix}/payments`, async (c) => {
    const status = c.req.query("status");
    const [paymentRows, offerRows] = await Promise.all([
      listPayments(deps.db, status),
      listOffers(deps.db),
    ]);
    return c.json({ payments: paymentRows.map(jsonSafe), offers: offerRows.map(jsonSafe) });
  });

  app.get(`${prefix}/policy`, async (c) => {
    const versions = await listPolicyVersions(deps.db);
    return c.json({
      source: deps.holder.source(),
      policy: deps.holder.current(),
      versions: versions.map(jsonSafe),
    });
  });

  app.put(`${prefix}/policy`, async (c) => {
    // Refused before the body is even read: the 403 must be identical whether
    // or not the payload would have parsed, or the answer leaks validity to
    // whoever holds only the published demo credential.
    if (deps.config.readOnlyControl) {
      return c.json({ error: "control_plane_readonly" }, 403);
    }
    const bodyRead = await readBody(c.req.raw, deps.config.maxBodyBytes, deps.config.bodyReadTimeoutMs);
    if (!bodyRead.ok) return c.json({ error: bodyRead.error }, bodyRead.status);
    const body = bodyJson(bodyRead.body);
    const parsed = policySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid_policy", issues: parsed.error.issues }, 400);
    }
    const actor = actorOf(c);
    // The stored version is the document as sent, like a file on disk: the
    // schema's defaults (`free`, `metered` on each route, ...) are filled in
    // only for the policy in force, exactly as the boot does when it parses
    // the stored version again. The hash is over the same stored document.
    const contentHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    const version = await savePolicyVersion(deps.db, {
      content: body,
      contentHash,
      appliedBy: actor,
    });
    // The policy in force takes the deployment's origin over the document,
    // as the next boot will. Without this, reapplying a repository file swaps
    // the compose service name for its localhost port and every proxied
    // request fails with origin_unreachable until a restart.
    const effective = withDeploymentOrigin(parsed.data, deps.config);
    const originPinned = effective.origin !== parsed.data.origin;
    deps.holder.replace(effective, "override");
    await writeAdminAudit(deps.db, {
      action: "apply_policy",
      actor,
      payload: { versionId: version.id, contentHash, originPinned },
      result: "ok",
    });
    // Host and port only: an origin URL can carry credentials in its userinfo,
    // path or query, and no secret goes to the log.
    log({
      msg: "policy applied",
      versionId: version.id,
      actor,
      originHost: new URL(effective.origin).host,
      originPinned,
    });
    return c.json({ version: jsonSafe(version), policy: effective, originPinned });
  });

  app.get(`${prefix}/audit`, async (c) => {
    const rows = await listAdminAudit(deps.db);
    return c.json({ audit: rows.map(jsonSafe) });
  });

  app.get(`${prefix}/health/checks`, async (c) => {
    const policy = deps.holder.current();
    // Time the thing the field is named after. The table is built outside the
    // measurement because the request path builds it once, not per decision.
    const routes = new RouteTable(policy);
    const probe = decisionProbe(policy);
    const decisionStarted = performance.now();
    const decision = decide(policy, routes, probe.method, probe.path);
    const decisionMs = Math.round((performance.now() - decisionStarted) * 1000) / 1000;
    const database = await probeDatabase(deps.db);
    let facilitator: Record<string, unknown> = { status: "not_configured" };
    if (deps.facilitator) {
      const supported = await deps.facilitator.supported();
      if (!supported.ok) {
        facilitator = { status: "unreachable", kind: supported.failure.kind };
      } else {
        const check = checkStellarExactSupport(
          supported.value,
          deps.config.network as `${string}:${string}`,
        );
        facilitator = check.supported
          ? { status: "ok", scheme: "exact", network: deps.config.network }
          : { status: "unsupported", reason: check.reason };
      }
    }
    return c.json({
      decisionMs,
      decision: { probe: `${probe.method} ${probe.path}`, kind: decision.kind },
      routes: policy.routes.length,
      facilitator,
      pix: deps.pix ? { status: "configured" } : { status: "not_configured" },
      payTo: deps.config.payTo ? "configured" : "missing",
      database: database.ok
        ? { status: "ok", latencyMs: database.latencyMs }
        : { status: "error", latencyMs: database.latencyMs, code: database.code },
    });
  });

  mountPlayground(app, deps);
}

/**
 * Pick the request the decision timing is measured on.
 *
 * The first configured route, so the number comes from this tenant's own policy
 * rather than from an invented path. Without routes, the `defaults.unmatched`
 * branch is what a request would hit anyway.
 *
 * @param policy - Policy in force.
 * @returns Method and path to hand to `decide`.
 */
function decisionProbe(policy: Policy): { method: string; path: string } {
  const [method, path] = policy.routes[0]?.match.split(/\s+/, 2) ?? [];
  if (!method || !path) return { method: "GET", path: "/" };
  return { method, path: path.endsWith("*") ? path.slice(0, -1) : path };
}

/**
 * Readable code of a revenue row's asset.
 *
 * The ledger stores the SEP-41 contract, which says nothing to a reader. The
 * console groups the cards by this code, so USDC and XLM never share a total.
 */
function assetCode(row: { rail: string; asset: string }, config: GatewayConfig): string {
  if (row.rail === "pix") return "BRL";
  if (row.asset === config.asset) return "USDC";
  if (row.asset === config.xlmAsset) return "XLM";
  return row.asset;
}

function isPublicControl(path: string, prefix: string, method: string): boolean {
  // Signing in cannot require being signed in.
  if (path === `${prefix}/auth/login` && method === "POST") return true;
  if (path === `${prefix}/offers` || path.startsWith(`${prefix}/offers/`)) return true;
  if (path === `${prefix}/webhooks/abacatepay`) return true;
  // The playground wallet is a throwaway testnet account anyone may mint:
  // public on purpose so an evaluating agent can provision itself without a
  // console session. The IP/session/daily caps inside the route are what hold
  // the faucet, and off-testnet it refuses before touching a keypair.
  if (path === `${prefix}/playground/wallet` && method === "POST") return true;
  // Envoy ext_authz calls the decision route with the original path appended,
  // so the whole subtree is the same public endpoint.
  if (path === `${prefix}/decide` || path.startsWith(`${prefix}/decide/`)) return true;
  // The edge reports metered usage with a reservation id. That id is the capability.
  if (path === `${prefix}/usage` && method === "POST") return true;
  return false;
}

/**
 * Check the admin token, from the `Authorization` header alone.
 *
 * There is deliberately no query-string path: a token in a URL lands in the
 * edge access log, in the proxy log and in browser history. Browsers that
 * cannot send the header mint a ticket instead; see {@link StreamTicketStore}.
 *
 * @param headers - Request headers.
 * @param expected - `AWALL_ADMIN_TOKEN`. Empty means every route answers 401.
 * @returns Whether the caller presented the admin token.
 */
export function authorized(headers: Headers, expected: string): boolean {
  if (!expected) return false;
  const header = headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return false;
  const presented = header.slice(7).trim();
  if (!presented) return false;
  const left = createHash("sha256").update(presented).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

/**
 * Who to name in the audit trail.
 *
 * A session wins over `X-AWall-Actor`, because the session is the only one of
 * the two that was proved. The header remains for the bearer token, which
 * names nobody on its own.
 *
 * @param c - Request context, after the authorization middleware ran.
 * @returns The actor to record.
 */
export function actorOf(c: Context<ControlEnv>): string {
  const session = c.get("consoleSession");
  if (session) return session.username;
  return c.req.header("x-awall-actor")?.slice(0, MAX_USERNAME_LENGTH) || "admin";
}

/**
 * Who to name in a refusal log line.
 *
 * A refusal carries no name and nothing the client typed: a session collapses
 * to a digest of the user id, a bearer caller to a digest of the address the
 * edge reported. Each digest still correlates repeated refusals from the same
 * actor — which is all the log needs — without a username, an address or a
 * header value reaching it.
 *
 * @param c - Request context, after the authorization middleware ran.
 * @param trustProxy - Whether `X-Forwarded-For` may be believed.
 * @returns A stable, derived label such as `user:3f9a…` or `addr:71c2…`.
 */
export function actorRef(c: Context<ControlEnv>, trustProxy: boolean): string {
  const session = c.get("consoleSession");
  const digest = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);
  if (session) return `user:${digest(session.userId)}`;
  return `addr:${digest(clientAddress(c, trustProxy))}`;
}

/**
 * Whether the request reached us over HTTPS, so the cookie can be `Secure`.
 *
 * Behind an edge proxy the gateway is addressed over plain HTTP, and
 * `X-Forwarded-Proto` is what carries the original scheme. Believing that
 * header can only add `Secure`, never remove it: a direct HTTPS request is
 * already HTTPS in the URL, so a forged `http` value changes nothing.
 *
 * @param c - Request context.
 * @returns Whether to mark the cookie `Secure`.
 */
function isHttps(c: Context<ControlEnv>): boolean {
  if (new URL(c.req.url).protocol === "https:") return true;
  return c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() === "https";
}

/** Credentials as the login endpoint accepts them. */
type LoginBody = { username: string; password: string };

/**
 * Read and check the shape of a login body.
 *
 * Neither field is logged, here or anywhere downstream. A body that is not
 * two strings is a client bug, not a failed credential, and answers 400.
 *
 * @param parsed - The request body, already size-checked and parsed.
 * @returns The credentials, or `null` when the body is not a login body.
 */
function readLoginBody(parsed: unknown): LoginBody | null {
  if (typeof parsed !== "object" || parsed === null) return null;
  const username: unknown = Reflect.get(parsed, "username");
  const password: unknown = Reflect.get(parsed, "password");
  if (typeof username !== "string" || typeof password !== "string") return null;
  const trimmed = username.trim();
  if (!trimmed || trimmed.length > MAX_USERNAME_LENGTH) return null;
  if (!password || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) return null;
  return { username: trimmed, password };
}

function windowStart(window: string): Date {
  const match = /^(\d+)([hd])$/.exec(window);
  const amount = match ? Number(match[1]) : 1;
  const unit = match?.[2] ?? "h";
  const ms = unit === "d" ? amount * 86_400_000 : amount * 3_600_000;
  return new Date(Date.now() - ms);
}

function parseDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, inner) => (typeof inner === "bigint" ? inner.toString() : inner)),
  );
}
