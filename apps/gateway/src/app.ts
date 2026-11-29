import { createHash, randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import {
  bumpUsageRollup,
  createOffer,
  getOffer,
  debitCredits,
  ensureIdentity,
  getBalance,
  newId,
  recordUsageEvent,
  refundCredits,
  updateAbuseScore,
  type Database,
  type Decision as LedgerDecision,
} from "@awall/ledger";
import {
  RouteTable,
  abuseScoreOf,
  pricedAbuseScore,
  decide,
  ignoresCacheValidators,
  initialAbuseState,
  observeAbuse,
  priceFor,
  type AbuseState,
  type BucketLimits,
  type Policy,
} from "@awall/policy";
import type { ChainReader, FacilitatorClient } from "@awall/settlement";
import type { AbacatePayClient } from "@awall/pix";
import type { StellarTestnet } from "@awall/testnet";
import { decodePaymentPayload, isKnownErrorReason } from "@awall/settlement";
import {
  HEADER_PAYMENT_RESPONSE,
  paymentResponseHeader,
  readOfferId,
  settlePayment,
  type SettleSuccess,
} from "./settle.js";
import {
  createPixCharge,
  handlePixWebhook,
  offerStatus,
  type ExactPaidNotice,
  type PixPaidNotice,
} from "./pix-flow.js";
import { MemoryQuota, type Quota } from "./quota.js";
import { FixedWindows, clientAddress } from "./ratelimit.js";
import { ReservationStore } from "./reservations.js";
import { bodyJson, bodyText, readBody } from "./body.js";
import { forward, isTimeout } from "./proxy.js";
import { meteredCost } from "./meter.js";
import { buildPaymentRequired, encodeHeader } from "./x402.js";
import { describeIdentity } from "./identity.js";
import { log } from "./log.js";
import {
  LiveBus,
  createPolicyHolder,
  mountControl,
  type ControlEnv,
  type LiveEvent,
  type PolicyHolder,
} from "./control.js";
import type { GatewayConfig } from "./config.js";

export type GatewayDeps = {
  db: Database;
  facilitator?: FacilitatorClient | null;
  /** On-chain lookup for `exact` payments left `pending`. */
  chain?: ChainReader | null;
  pix?: AbacatePayClient | null;
  /** Testnet adapter for `POST /awall/playground/wallet`. Null disables it. */
  testnet?: StellarTestnet | null;
  quota?: Quota;
  /**
   * Where `initialPolicy` came from: `"override"` when it is a persisted
   * console policy rather than the YAML file. Reported by `GET /awall/policy`.
   */
  policySource?: "yaml" | "override";
  /** Live event bus override. Tests subscribe to it to see the SSE feed. */
  bus?: LiveBus;
  /** Clock override, milliseconds. */
  now?: () => number;
};

/**
 * The checkout page polls the offer every few seconds for as long as the
 * charge lives. The per-offer budget leaves that poll untouched, and the
 * per-address ceiling bounds enumeration, which only ever produces 404s.
 * Both windows are a minute.
 */
const OFFER_STATUS_PER_OFFER = 60;
const OFFER_STATUS_PER_ADDRESS = 600;
/**
 * A payment post calls the facilitator when the payload names the offer: one
 * attempt is the norm and retries are rare, so each call costs an external
 * round trip. Both windows are a minute.
 */
const OFFER_PAY_PER_OFFER = 10;
const OFFER_PAY_PER_ADDRESS = 60;
const CHECKOUT_WINDOW_MS = 60_000;

type Spend =
  | { kind: "free"; credits: number; bucketKey?: string; limits?: BucketLimits }
  | { kind: "credit"; credits: number; bucketKey: string; limits: BucketLimits };

type Reservation = {
  identityId: string;
  /** Id of the HTTP attempt the edge asked about, reused in the usage report. */
  requestId: string;
  route: string;
  spend: Spend;
  metered: boolean;
  scope: string;
};

/**
 * `route` value for a request the policy did not match.
 *
 * The label is a constant on purpose: a matched route names the policy's own
 * pattern, but an unmatched one would name the client-sent path, which may
 * carry parameters and personal data. The feed and `usage_events` only ever
 * see the configured pattern or this label — never the request target.
 */
const UNMATCHED_ROUTE_LABEL = "(unmatched)";

function requestHash(method: string, path: string, search: string, body?: Uint8Array): string {
  const hash = createHash("sha256");
  hash.update(method);
  hash.update("\n");
  hash.update(path);
  hash.update(search);
  if (body && body.byteLength > 0) hash.update(body);
  return hash.digest("hex");
}

/**
 * Build the gateway application.
 *
 * @param config - Gateway configuration.
 * @param initialPolicy - Policy loaded from YAML, unless an active override exists.
 * @param deps - Ledger and the payment clients. Tests inject both.
 * @returns A Hono app, ready to serve or to drive from tests.
 */
export function createApp(config: GatewayConfig, initialPolicy: Policy, deps: GatewayDeps) {
  const db = deps.db;
  const facilitator = deps.facilitator ?? null;
  const chain = deps.chain ?? null;
  const pix = deps.pix ?? null;
  const quota = deps.quota ?? new MemoryQuota();
  const now = deps.now ?? Date.now;
  const bus = deps.bus ?? new LiveBus();
  const baseHolder = createPolicyHolder(initialPolicy, deps.policySource ?? "yaml");
  let table = new RouteTable(initialPolicy);
  const holder: PolicyHolder = {
    current: () => baseHolder.current(),
    source: () => baseHolder.source(),
    replace(next, source) {
      baseHolder.replace(next, source);
      table = new RouteTable(next);
    },
  };
  const abuse = new Map<string, AbuseState>();
  const reservations = new ReservationStore<Reservation>();
  // Operational buckets for the public checkout routes. The provider webhook
  // is a different path and never draws from them: the provider's retries
  // are legitimate traffic, not a client polling.
  const checkout = new FixedWindows();
  const prefix = config.controlPrefix;

  const app = new Hono<ControlEnv>();

  app.get("/healthz", (c) => c.json({ ok: true, network: config.network }));

  mountControl(app, { db, config, holder, bus, facilitator, pix, testnet: deps.testnet ?? null });

  // One announcement per credit, whichever path confirmed it: the webhook,
  // the offer poll, or both racing. `creditPixCharge` only fires this on the
  // call that wrote the grant, keyed by `pix:<chargeId>`.
  const onPixCredited = (paid: PixPaidNotice) => {
    bus.publish({
      type: "payment",
      at: new Date(now()).toISOString(),
      requestId: newId("req"),
      offerId: paid.offerId,
      identityId: paid.identityId,
      rail: "pix",
      amount: paid.amountCents,
      asset: "BRL",
      creditedCredits: paid.credits,
      transaction: `pix:${paid.chargeId}`,
    });
  };

  // Same announcement as the Pix poll, for a pending `exact` payment the
  // offer-status poll confirms on-chain.
  const onExactCredited = (paid: ExactPaidNotice) => {
    bus.publish({
      type: "payment",
      at: new Date(now()).toISOString(),
      requestId: newId("req"),
      offerId: paid.offerId,
      identityId: paid.identityId,
      rail: "exact",
      amount: paid.amount,
      asset: paid.asset,
      creditedCredits: paid.credits,
      transaction: paid.transaction,
    });
  };

  app.get(`${prefix}/offers/:id`, async (c) => {
    const limited = checkout.tryAcquire(
      checkoutBuckets(c, "offer-status", OFFER_STATUS_PER_ADDRESS, OFFER_STATUS_PER_OFFER),
      now(),
    );
    if (!limited.ok) return rateLimited(c, "offer_status", limited.retryAfterSeconds);
    const result = await offerStatus(
      db,
      pix,
      c.req.param("id"),
      now(),
      onPixCredited,
      chain,
      onExactCredited,
    );
    return c.json(result.body, result.status as 200);
  });

  // A wallet pays an offer out of band: the browser at the checkout holds the
  // offer link, not the agent's credentials, so there is no request of its own
  // to carry PAYMENT-SIGNATURE. The offer id is the capability, exactly as it
  // is for the Pix poll, and the credits land on the offer's own identity -
  // never on whoever posted here.
  app.post(`${prefix}/offers/:id/pay`, async (c) => {
    const limited = checkout.tryAcquire(
      checkoutBuckets(c, "offer-pay", OFFER_PAY_PER_ADDRESS, OFFER_PAY_PER_OFFER),
      now(),
    );
    if (!limited.ok) return rateLimited(c, "offer_pay", limited.retryAfterSeconds);
    const offerId = c.req.param("id");
    const requestId = newId("req");
    const started = now();
    const offer = await getOffer(db, offerId);
    if (!offer) return c.json({ error: "offer_not_found" }, 404);

    const refused = (errorReason: string) =>
      publishRefusal({
        identityId: offer.identityId,
        requestId,
        route: `POST ${prefix}/offers/:id/pay`,
        offerId: offer.id,
        errorReason,
        credits: 0,
        latencyMs: now() - started,
        quotaScope: "none",
      });

    let header = c.req.header("payment-signature");
    if (!header) {
      const bodyRead = await readBody(c.req.raw, config.maxBodyBytes, config.bodyReadTimeoutMs);
      if (!bodyRead.ok) return c.json({ error: bodyRead.error }, bodyRead.status);
      const body = bodyJson(bodyRead.body);
      header =
        body && typeof body === "object" && typeof (body as { payment?: unknown }).payment === "string"
          ? (body as { payment: string }).payment
          : "";
    }
    if (!header) {
      refused("invalid_payload");
      return c.json({ error: "missing_payment", errorReason: "invalid_payload" }, 402);
    }

    const decoded = decodePaymentPayload(header);
    // The payload has to name this offer. Otherwise a payload for a cheaper
    // offer of the same identity would settle here and credit this one.
    if (!decoded.ok || readOfferId(decoded.value) !== offerId) {
      refused("invalid_payment_requirements");
      return c.json({ error: "offer_mismatch", errorReason: "invalid_payment_requirements" }, 402);
    }

    const result = await settlePayment(
      db,
      facilitator,
      header,
      offer.identityId,
      holder.current(),
      chain,
    );
    if (!result.ok) {
      if (result.response) c.header(HEADER_PAYMENT_RESPONSE, paymentResponseHeader(result.response) ?? "");
      // The refusal names the offer this endpoint verified — the URL's own —
      // not whatever id the payload carried.
      refused(result.errorReason);
      log({ msg: "checkout payment rejected", offerId, error: result.error, errorReason: result.errorReason });
      return c.json({ error: result.error, errorReason: result.errorReason }, 402);
    }
    c.header(HEADER_PAYMENT_RESPONSE, paymentResponseHeader(result.response) ?? "");
    if (result.credited) {
      bus.publish({
        type: "payment",
        at: new Date(now()).toISOString(),
        requestId,
        offerId: result.offer.id,
        identityId: offer.identityId,
        rail: "exact",
        amount: result.paid.amount,
        asset: result.paid.asset,
        creditedCredits: result.offer.packCredits,
        transaction: result.response.transaction,
      });
    }
    log({
      msg: "checkout payment settled",
      offerId,
      transaction: result.response.transaction,
      credits: result.offer.packCredits,
    });
    return c.json({
      status: "paid",
      creditedCredits: result.offer.packCredits,
      transaction: result.response.transaction,
      paid: result.paid,
    });
  });

  app.post(`${prefix}/webhooks/abacatepay`, async (c) => {
    // Bounded like every other body: the signature check needs the raw bytes,
    // not an unbounded buffer.
    const bodyRead = await readBody(c.req.raw, config.maxBodyBytes, config.bodyReadTimeoutMs);
    if (!bodyRead.ok) return c.json({ error: bodyRead.error }, bodyRead.status);
    const raw = bodyText(bodyRead.body);
    const result = await handlePixWebhook(
      db,
      pix,
      config,
      raw,
      c.req.raw.headers,
      new URL(c.req.url),
      onPixCredited,
    );
    return c.json(result.body, result.status as 200);
  });

  // Traefik forwardAuth describes the original request in headers. Envoy
  // ext_authz does not: it calls the authorization service with the original
  // method and the original path appended to `path_prefix`, so the request
  // under decision is read off this request's own method and path instead.
  const decideHandler = (c: Context, allowStatus: 200 | 204) => {
    const header = c.req.header("x-forwarded-uri");
    const uri = header ?? forwardedUriOf(new URL(c.req.url), `${prefix}/decide`);
    return handle(c, {
      method: c.req.header("x-forwarded-method") ?? c.req.method,
      path: pathOf(uri),
      search: searchOf(uri),
      decide: true,
      allowStatus,
    });
  };
  // Traefik forwardAuth takes any 2xx as allowed, and 204 says plainly that
  // there is no body to forward.
  app.get(`${prefix}/decide`, (c) => decideHandler(c, 204));
  // Envoy ext_authz over HTTP allows on 200 and **denies on every other
  // status**, 204 included, returning the auth response to the client. It also
  // sends no X-Forwarded-Uri: it appends the original path to `path_prefix`,
  // which is what this route matches. So this subtree answers 200.
  app.all(`${prefix}/decide/*`, (c) => decideHandler(c, 200));

  app.post(`${prefix}/usage`, async (c) => {
    const bodyRead = await readBody(c.req.raw, config.maxBodyBytes, config.bodyReadTimeoutMs);
    if (!bodyRead.ok) return c.json({ error: bodyRead.error }, bodyRead.status);
    const body = bodyJson(bodyRead.body);
    const read =
      body && typeof body === "object"
        ? (name: string): unknown => Reflect.get(body, name)
        : (): undefined => undefined;
    const reservationField = read("reservationId");
    const originField = read("originStatus");
    const tokensField = read("outputTokens");
    const reservationId = typeof reservationField === "string" ? reservationField : "";
    // An expired reservation is refused exactly like an unknown one: after the
    // lifetime the edge no longer gets to decide what this request cost.
    const reservation = reservations.take(reservationId, now());
    if (!reservation) return c.json({ error: "reservation_not_found" }, 404);
    const originStatus = typeof originField === "number" ? originField : null;
    const outputTokens = typeof tokensField === "number" ? tokensField : null;
    const spend = reservation.spend;
    let charged = spend.credits;
    const failed = originStatus !== null && originStatus >= 500;
    if (failed) {
      if (spend.kind === "free" && spend.bucketKey && spend.limits) {
        await quota.refund(spend.bucketKey, spend.limits, spend.credits, now());
      }
      charged = 0;
    } else if (reservation.metered && outputTokens !== null) {
      charged = await applyMeter(spend, reservation.identityId, Math.max(1, Math.ceil(outputTokens)));
    }
    const tracked = await track({
      identityId: reservation.identityId,
      requestId: reservation.requestId,
      method: "POST",
      route: reservation.route,
      credits: charged,
      decision: charged === 0 ? "refunded" : spend.kind === "credit" ? "allow_credit" : "allow_free",
      originStatus,
      latencyMs: null,
      requestHash: reservationId,
      scope: reservation.scope,
    });
    if (spend.kind === "credit" && spend.credits > charged) {
      await refundCredits(db, {
        identityId: reservation.identityId,
        credits: spend.credits - charged,
        usageEventId: tracked.id,
      });
    }
    bus.publish(tracked.event);
    return c.json({ credits: charged, originStatus });
  });

  app.all("*", (c) => {
    const url = new URL(c.req.url);
    if (url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) {
      return c.json({ error: "not_found" }, 404);
    }
    return handle(c, { method: c.req.method, path: url.pathname, search: url.search, decide: false });
  });

  return app;

  /**
   * The two buckets a public checkout call is charged to.
   *
   * The address scope bounds enumeration and total load from one client; the
   * offer scope bounds hammering a single live offer — the poll a real
   * checkout runs fits well inside it, so legitimate polling is untouched.
   */
  function checkoutBuckets(
    c: Context,
    scope: string,
    perAddress: number,
    perOffer: number,
  ): { key: string; limit: number; windowMs: number }[] {
    const address = clientAddress(c, config.trustProxy);
    return [
      { key: `${scope}:${address}`, limit: perAddress, windowMs: CHECKOUT_WINDOW_MS },
      { key: `${scope}:${address}|${c.req.param("id")}`, limit: perOffer, windowMs: CHECKOUT_WINDOW_MS },
    ];
  }

  /**
   * The 429 an operational limit answers — never the proxy path, where an
   * exhausted quota is always a 402.
   *
   * The log line names the endpoint and the wait only: no address, no offer
   * id, nothing the client sent.
   */
  function rateLimited(c: Context, endpoint: string, retryAfterSeconds: number): Response {
    c.header("Retry-After", String(retryAfterSeconds));
    log({ msg: "checkout request refused", reason: "rate_limited", endpoint, retryAfterSeconds });
    return c.json({ error: "rate_limited" }, 429);
  }

  async function handle(
    c: Context,
    input: {
      method: string;
      path: string;
      search: string;
      decide: boolean;
      /** Status that means "allowed" to this edge. See {@link decideHandler}. */
      allowStatus?: 200 | 204;
    },
  ): Promise<Response> {
    if (input.decide && c.req.header("payment-signature")) {
      return c.json(
        {
          error: "payment_signature_bypasses_forward_auth",
          hint: "Route requests that carry PAYMENT-SIGNATURE straight to the gateway. Verify and settle take longer than an auth timeout.",
        },
        400,
      );
    }

    const described = describeIdentity(c.req.raw.headers, clientAddress(c, config.trustProxy));
    const identity = await ensureIdentity(db, described);
    // One id per HTTP attempt: a retried call is a new event, not an edit of
    // the old one. The value is random, never the request hash, because the
    // console correlates attempts by it.
    const requestId = newId("req");
    const started = now();
    let state = abuse.get(identity.id) ?? initialAbuseState(identity.abuseScore);
    const policy = holder.current();
    const decision = decide(policy, table, input.method, input.path);

    // The route is refused before any money moves. Settling first would take the
    // client's payment for a request that is then answered 404: paid and refused.
    if (decision.kind === "deny") {
      return c.json({ error: decision.reason, path: input.path }, 404);
    }

    const routeLabel = decision.route?.match ?? UNMATCHED_ROUTE_LABEL;

    // The body is validated before any money moves: a request that ends in
    // 413 or 408 here has not touched the client's payment yet, so the
    // refusal needs no receipt in PAYMENT-RESPONSE.
    const bodyRead = input.decide
      ? { ok: true as const }
      : await readBody(c.req.raw, config.maxBodyBytes, config.bodyReadTimeoutMs);
    if (!bodyRead.ok) {
      // Route pattern only, never the raw path: the path is whatever the
      // client sent, and refusal logs carry no client-controlled value.
      log({
        msg: "request body refused",
        identityId: identity.id,
        error: bodyRead.error,
        route: routeLabel,
      });
      return c.json({ error: bodyRead.error }, bodyRead.status);
    }

    let settled: SettleSuccess | undefined;
    const signature = c.req.header("payment-signature");
    // A free route is served before any signature is read: `GET /v1/health`
    // must never answer 402, even to a malformed PAYMENT-SIGNATURE.
    if (!input.decide && decision.kind !== "free" && signature) {
      const result = await settlePayment(db, facilitator, signature, identity.id, policy, chain);
      if (!result.ok) {
        rememberAbuse(
          identity.id,
          state,
          c.req.raw.headers,
          requestHash(input.method, input.path, input.search),
          null,
        );
        if (result.response) c.header(HEADER_PAYMENT_RESPONSE, paymentResponseHeader(result.response) ?? "");
        c.header("X-AWall-Identity", identity.id);
        c.header("X-AWall-Abuse-Score", abuseScoreOf(state).toFixed(2));
        // A refused attempt is an HTTP attempt too: without it the stream
        // would show a 402 that "never happened". It is published, not
        // recorded: usage events count served requests, not failed payments.
        publishRefusal({
          identityId: identity.id,
          requestId,
          route: routeLabel,
          offerId: result.offerId,
          errorReason: result.errorReason,
          credits: decision.kind === "charge" ? decision.credits : 0,
          latencyMs: now() - started,
          quotaScope: decision.kind === "charge" ? decision.scope : "none",
        });
        log({
          msg: "payment rejected",
          identityId: identity.id,
          error: result.error,
          errorReason: result.errorReason,
        });
        return c.json({ error: result.error, errorReason: result.errorReason }, 402);
      }
      settled = result;
      // The credit announcement goes out once: a replayed signature serves the
      // request again but must not look like a second payment on the console.
      if (result.credited) {
        bus.publish({
          type: "payment",
          at: new Date(now()).toISOString(),
          requestId,
          offerId: result.offer.id,
          identityId: identity.id,
          rail: "exact",
          amount: result.paid.amount,
          asset: result.paid.asset,
          creditedCredits: result.offer.packCredits,
          transaction: result.response.transaction,
        });
      }
    }

    const hash = requestHash(input.method, input.path, input.search, bodyRead.body);

    if (decision.kind === "free") {
      if (input.decide) {
        return allowHeaders(c, identity.id, state, 0, "none", null, undefined, input.allowStatus);
      }
      return proxy(c, {
        identityId: identity.id,
        requestId,
        state,
        route: routeLabel,
        scope: "none",
        spend: { kind: "free", credits: 0 },
        metered: false,
        hash,
        started,
        body: bodyRead.body,
        settled,
        offerId: settled?.offer.id,
      });
    }

    const bucketKey = `${identity.id}|${decision.scope}`;
    const took = await quota.take(bucketKey, decision.limits, decision.credits, now());
    let spend: Spend;
    if (took) {
      spend = { kind: "free", credits: decision.credits, bucketKey, limits: decision.limits };
    } else {
      const debited = await debitCredits(db, { identityId: identity.id, credits: decision.credits });
      if (!debited.ok) {
        const price = priceFor(policy, pricedAbuseScore(state));
        let offer = await createOffer(db, {
          identityId: identity.id,
          packCredits: price.packCredits,
          priceUsdcAtomic: price.usdcAtomic,
          priceXlmAtomic: price.xlmAtomic,
          priceBrlCents: price.brlCents,
          multiplier: price.multiplier,
          network: config.network,
          asset: config.asset,
          xlmAsset: config.xlmAsset,
          payTo: config.payTo,
          rails: ["exact", "pix"],
          exactAssets: policy.payment.exact_assets,
        });
        offer = await createPixCharge(db, pix, offer);
        const required = buildPaymentRequired(c.req.url, offer, config, prefix);
        const tracked = await track({
          identityId: identity.id,
          requestId,
          offerId: offer.id,
          method: input.method,
          route: routeLabel,
          credits: decision.credits,
          decision: "payment_required",
          originStatus: null,
          latencyMs: now() - started,
          requestHash: hash,
          scope: decision.scope,
        });
        bus.publish(tracked.event);
        rememberAbuse(identity.id, state, c.req.raw.headers, hash, null);
        c.header("PAYMENT-REQUIRED", encodeHeader(required));
        c.header("Retry-After", "2");
        c.header("X-AWall-Identity", identity.id);
        c.header("X-AWall-Cost-Credits", String(decision.credits));
        c.header("X-AWall-Credits-Remaining", "0");
        c.header("X-AWall-Abuse-Score", abuseScoreOf(state).toFixed(2));
        c.header("X-AWall-Price-Multiplier", price.multiplier.toFixed(2));
        return c.json(required, 402);
      }
      spend = { kind: "credit", credits: decision.credits, bucketKey, limits: decision.limits };
    }

    if (input.decide) {
      const reservationId = randomBytes(16).toString("hex");
      reservations.set(
        reservationId,
        {
          identityId: identity.id,
          requestId,
          route: routeLabel,
          spend,
          metered: decision.metered,
          scope: decision.scope,
        },
        now(),
      );
      const remaining = await quota.remaining(bucketKey, decision.limits, now());
      return allowHeaders(
        c,
        identity.id,
        state,
        decision.credits,
        decision.scope,
        remaining,
        reservationId,
        input.allowStatus,
      );
    }

    return proxy(c, {
      identityId: identity.id,
      requestId,
      state,
      route: routeLabel,
      scope: decision.scope,
      spend,
      metered: decision.metered,
      hash,
      started,
      body: bodyRead.body,
      settled,
      offerId: settled?.offer.id,
    });
  }

  async function proxy(
    c: Context,
    input: {
      identityId: string;
      requestId: string;
      state: AbuseState;
      route: string;
      scope: string;
      spend: Spend;
      metered: boolean;
      hash: string;
      started: number;
      body?: Uint8Array;
      settled?: SettleSuccess;
      offerId?: string;
    },
  ): Promise<Response> {
    const policy = holder.current();
    let response: Response;
    try {
      response = await forward(c.req.raw, policy.origin, input.body, config.originTimeoutMs);
    } catch (error) {
      if (input.spend.kind === "free" && input.spend.bucketKey && input.spend.limits) {
        await quota.refund(input.spend.bucketKey, input.spend.limits, input.spend.credits, now());
      }
      const tracked = await track({
        identityId: input.identityId,
        requestId: input.requestId,
        offerId: input.offerId,
        method: c.req.method,
        route: input.route,
        credits: 0,
        decision: "refunded",
        originStatus: null,
        latencyMs: now() - input.started,
        requestHash: input.hash,
        scope: input.scope,
      });
      if (input.spend.kind === "credit" && input.spend.credits > 0) {
        await refundCredits(db, {
          identityId: input.identityId,
          credits: input.spend.credits,
          usageEventId: tracked.id,
        });
      }
      bus.publish(tracked.event);
      rememberAbuse(input.identityId, input.state, c.req.raw.headers, input.hash, null);
      const status = isTimeout(error) ? 504 : 502;
      log({ msg: "origin failed", identityId: input.identityId, status, route: input.route });
      return c.json({ error: status === 504 ? "origin_timeout" : "origin_unreachable" }, status);
    }

    const text = await response.text();
    let charged = input.spend.credits;
    const failed = response.status >= 500;
    if (failed && input.spend.kind === "free" && input.spend.bucketKey && input.spend.limits) {
      await quota.refund(input.spend.bucketKey, input.spend.limits, input.spend.credits, now());
      charged = 0;
    } else if (failed) {
      charged = 0;
    } else if (input.metered) {
      charged = await applyMeter(input.spend, input.identityId, meteredCost(text, input.spend.credits));
    }

    const tracked = await track({
      identityId: input.identityId,
      requestId: input.requestId,
      offerId: input.offerId,
      method: c.req.method,
      route: input.route,
      credits: charged,
      decision: failed
        ? "refunded"
        : input.spend.kind === "credit" && input.spend.credits > 0
          ? "allow_credit"
          : "allow_free",
      originStatus: response.status,
      latencyMs: now() - input.started,
      requestHash: input.hash,
      scope: input.scope,
    });
    if (input.spend.kind === "credit" && input.spend.credits > charged) {
      await refundCredits(db, {
        identityId: input.identityId,
        credits: input.spend.credits - charged,
        usageEventId: tracked.id,
      });
    }
    bus.publish(tracked.event);
    rememberAbuse(input.identityId, input.state, c.req.raw.headers, input.hash, response.status);

    const headers = new Headers();
    for (const [name, value] of response.headers) headers.set(name, value);
    headers.set("X-AWall-Identity", input.identityId);
    headers.set("X-AWall-Cost-Credits", String(charged));
    headers.set("X-AWall-Abuse-Score", abuseScoreOf(abuse.get(input.identityId) ?? input.state).toFixed(2));
    headers.set("X-AWall-Latency-Ms", String(Math.max(0, now() - input.started)));
    if (input.scope !== "none" && input.spend.bucketKey && input.spend.limits) {
      headers.set("X-AWall-Quota-Scope", input.scope);
      headers.set(
        "X-AWall-Free-Remaining-Credits",
        String(await quota.remaining(input.spend.bucketKey, input.spend.limits, now())),
      );
    }
    const balance = await getBalance(db, input.identityId);
    if (balance !== null) headers.set("X-AWall-Credits-Remaining", balance.toString());
    if (input.settled) {
      const receipt = paymentResponseHeader(input.settled.response);
      if (receipt) headers.set(HEADER_PAYMENT_RESPONSE, receipt);
    }
    return new Response(text, { status: response.status, headers });
  }

  async function applyMeter(spend: Spend, identityId: string, actual: number): Promise<number> {
    if (actual === spend.credits) return actual;
    if (spend.kind === "free" && spend.bucketKey && spend.limits) {
      if (actual < spend.credits) await quota.refund(spend.bucketKey, spend.limits, spend.credits - actual, now());
      else await quota.take(spend.bucketKey, spend.limits, actual - spend.credits, now());
      return actual;
    }
    if (actual > spend.credits) {
      const extra = await debitCredits(db, { identityId, credits: actual - spend.credits });
      return extra.ok ? actual : spend.credits;
    }
    return actual;
  }

  function rememberAbuse(
    identityId: string,
    state: AbuseState,
    headers: Headers,
    hash: string,
    originStatus: number | null,
  ): void {
    const next = observeAbuse(state, {
      now: now(),
      requestHash: hash,
      originStatus,
      ignoresCacheValidators: ignoresCacheValidators(headers),
    });
    abuse.set(identityId, next);
    void updateAbuseScore(db, identityId, abuseScoreOf(next)).catch((error: unknown) => {
      log({ msg: "abuse score not saved", identityId, error: error instanceof Error ? error.message : "error" });
    });
  }

  async function track(input: {
    identityId: string;
    requestId: string;
    offerId?: string;
    method: string;
    route: string;
    credits: number;
    decision: LedgerDecision;
    originStatus: number | null;
    latencyMs: number | null;
    requestHash: string;
    scope: string;
  }): Promise<{ id: bigint; event: LiveEvent }> {
    const stored = await recordUsageEvent(db, {
      identityId: input.identityId,
      method: input.method,
      route: input.route,
      credits: input.credits,
      decision: input.decision,
      originStatus: input.originStatus,
      latencyMs: input.latencyMs,
      requestHash: input.requestHash,
    });
    await bumpUsageRollup(db, {
      identityId: input.identityId,
      route: input.route,
      at: new Date(now()),
      credits: input.credits,
      paidCredits: input.decision === "allow_credit" ? input.credits : 0,
    });
    // The event is handed back, not published: a `refunded` decision only goes
    // on the wire after refundCredits has committed the ledger entry, or the
    // stream would announce a refund the database does not yet show.
    const event: LiveEvent = {
      type: "request",
      at: new Date(now()).toISOString(),
      requestId: input.requestId,
      ...(input.offerId ? { offerId: input.offerId } : {}),
      identityId: input.identityId,
      route: input.route,
      decision: input.decision,
      credits: input.credits,
      originStatus: input.originStatus,
      latencyMs: input.latencyMs ?? 0,
      quotaScope: input.scope,
    };
    return { id: stored.id, event };
  }

  /**
   * A refused payment attempt, on the wire with a verified offer reference
   * and a known error code — never the payload's raw offer string nor free
   * text a facilitator returned.
   */
  function publishRefusal(input: {
    identityId: string;
    requestId: string;
    route: string;
    offerId?: string;
    errorReason: string;
    credits: number;
    latencyMs: number;
    quotaScope: string;
  }): void {
    bus.publish({
      type: "request",
      at: new Date(now()).toISOString(),
      requestId: input.requestId,
      ...(input.offerId ? { offerId: input.offerId } : {}),
      errorReason: isKnownErrorReason(input.errorReason)
        ? input.errorReason
        : "unexpected_verify_error",
      identityId: input.identityId,
      route: input.route,
      decision: "payment_refused",
      credits: input.credits,
      originStatus: null,
      latencyMs: input.latencyMs,
      quotaScope: input.quotaScope,
    });
  }

  function allowHeaders(
    c: Context,
    identityId: string,
    state: AbuseState,
    credits: number,
    scope: string,
    remaining: number | null,
    reservationId: string | undefined,
    allowStatus: 200 | 204 = 204,
  ): Response {
    c.header("X-AWall-Identity", identityId);
    c.header("X-AWall-Cost-Credits", String(credits));
    c.header("X-AWall-Abuse-Score", abuseScoreOf(state).toFixed(2));
    if (scope !== "none") c.header("X-AWall-Quota-Scope", scope);
    if (remaining !== null) c.header("X-AWall-Free-Remaining-Credits", String(remaining));
    if (reservationId) c.header("X-AWall-Reservation", reservationId);
    c.status(allowStatus);
    return c.body(null);
  }
}

/**
 * Rebuild the request under decision from an Envoy ext_authz call.
 *
 * Envoy calls the authorization service with the original method and with the
 * original path appended to the filter's `path_prefix`, and sends no
 * `X-Forwarded-Uri`. Stripping the prefix gives back the path the client asked
 * for. A call straight at the prefix carries no path, which stays `/` and is
 * answered by the policy's `unmatched` rule, exactly as before.
 *
 * @param url - URL of the decision request.
 * @param prefix - Decision route, such as `/awall/decide`.
 * @returns The original request URI, path plus query.
 */
export function forwardedUriOf(url: URL, prefix: string): string {
  const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
  return `${path || "/"}${url.search}`;
}

function pathOf(uri: string): string {
  const q = uri.indexOf("?");
  return (q === -1 ? uri : uri.slice(0, q)) || "/";
}

function searchOf(uri: string): string {
  const q = uri.indexOf("?");
  return q === -1 ? "" : uri.slice(q);
}
