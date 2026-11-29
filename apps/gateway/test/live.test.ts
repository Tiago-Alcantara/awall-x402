import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createOffer,
  getBalance,
  getOffer,
  grantCredits,
  listLedgerEntries,
  listPayments,
  listUsageEvents,
  listUsageRollups,
} from "@awall/ledger";
import { AbacatePayClient } from "@awall/pix";
import { policySchema } from "@awall/policy";
import { FacilitatorClient, decodeHeader, encodeHeader } from "@awall/settlement";
import { createApp } from "../src/app.js";
import { LiveBus, type LiveEvent } from "../src/control.js";
import { readConfig } from "../src/config.js";
import { createTestDb } from "./db.js";

const config = readConfig({
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  AWALL_ADMIN_TOKEN: "admin-secret",
  AWALL_CONSOLE_ORIGIN: "http://localhost:4179",
  ABACATEPAY_WEBHOOK_SECRET: "whsec_test",
} as NodeJS.ProcessEnv);

const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TX = "ab".repeat(32);

const policyInput = {
  origin: "http://127.0.0.1:59999",
  free_tier: { window_seconds: 60, credits: 4, burst: 0 },
  pricing: {
    pack_credits: 10000,
    price_usdc: "0.50",
    price_xlm: "5.00",
    price_brl_cents: 290,
    max_multiplier: 3,
  },
  routes: [{ match: "GET /v1/search", credits: 2 }],
};

const policy = policySchema.parse(policyInput);

type RequestEvent = Extract<LiveEvent, { type: "request" }>;
type PaymentEvent = Extract<LiveEvent, { type: "payment" }>;

/** The events a connected console would have seen, in publish order. */
function tap(): { bus: LiveBus; events: LiveEvent[] } {
  const bus = new LiveBus();
  const events: LiveEvent[] = [];
  bus.subscribe((event) => events.push(event));
  return { bus, events };
}

function requests(events: LiveEvent[]): RequestEvent[] {
  return events.filter((event): event is RequestEvent => event.type === "request");
}

function payments(events: LiveEvent[]): PaymentEvent[] {
  return events.filter((event): event is PaymentEvent => event.type === "payment");
}

function facilitator(handler: (path: string) => unknown) {
  return new FacilitatorClient({
    baseUrl: "http://facilitator.test",
    fetch: async (url) => {
      const path = new URL(url).pathname;
      const body = handler(path);
      if (body === "down") throw new TypeError("connect ECONNREFUSED");
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
}

const settledFacilitator = () =>
  facilitator((path) => {
    if (path.endsWith("/verify")) return { isValid: true, payer: "GBUYER" };
    return { success: true, transaction: TX, network: "stellar:testnet", payer: "GBUYER" };
  });

function signature(offerId: string, amount: string, asset = ASSET): string {
  const payload = {
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: "stellar:testnet",
      amount,
      asset,
      payTo: config.payTo,
      maxTimeoutSeconds: 60,
      extra: { areFeesSponsored: true, packCredits: 10000, offerId },
    },
    payload: { transaction: "signed" },
  };
  return encodeHeader(payload);
}

async function exhaust(
  app: ReturnType<typeof createApp>,
  key: string,
): Promise<{ offerId: string; identityId: string; amount: string }> {
  const headers = { "x-api-key": key };
  for (let i = 0; i < 2; i += 1) await app.request("/v1/search", { headers });
  const res = await app.request("/v1/search", { headers });
  const decoded = decodeHeader(res.headers.get("PAYMENT-REQUIRED") ?? "");
  if (!decoded.ok) throw new Error("no payment required");
  const accepts = decoded.value["accepts"] as {
    amount: string;
    extra: { offerId: string };
  }[];
  return {
    offerId: accepts[0]?.extra.offerId ?? "",
    identityId: res.headers.get("X-AWall-Identity") ?? "",
    amount: accepts[0]?.amount ?? "",
  };
}

async function pay(
  app: ReturnType<typeof createApp>,
  key: string,
  offerId: string,
  amount: string,
): Promise<Response> {
  return app.request("/v1/search", {
    headers: { "x-api-key": key, "payment-signature": signature(offerId, amount) },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("live event correlation", () => {
  it("links the 402, the payment and the served retry by offerId", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, amount } = await exhaust(app, "cycle-payer");
    const paid = await pay(app, "cycle-payer", offerId, amount);
    expect(paid.status).toBe(200);

    const required = requests(events).find((event) => event.decision === "payment_required");
    expect(required?.offerId).toBe(offerId);
    expect(required?.requestId).toMatch(/^req_/);

    const payment = payments(events).at(-1);
    expect(payment?.offerId).toBe(offerId);
    expect(payment?.rail).toBe("exact");
    expect(payment?.asset).toBe(ASSET);
    expect(payment?.creditedCredits).toBe(10000);
    expect(payment?.requestId).toMatch(/^req_/);

    // The retry that paid is itself a request event, naming the same offer.
    const served = requests(events).find((event) => event.decision === "allow_credit");
    expect(served?.offerId).toBe(offerId);
    // The payment was confirmed inside that very attempt: one requestId joins them.
    expect(payment?.requestId).toBe(served?.requestId);

    // One id per attempt: no two request events share a requestId.
    const ids = requests(events).map((event) => event.requestId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(required?.requestId).not.toBe(served?.requestId);
  });

  it("pays only the offer that was paid, when an identity holds two", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const first = await exhaust(app, "two-offers");
    // Still out of credits: the next attempt is a second 402, a second offer.
    const second402 = await app.request("/v1/search", { headers: { "x-api-key": "two-offers" } });
    expect(second402.status).toBe(402);
    const decoded = decodeHeader(second402.headers.get("PAYMENT-REQUIRED") ?? "");
    if (!decoded.ok) throw new Error("no payment required");
    const accepts = decoded.value["accepts"] as { extra: { offerId: string } }[];
    const secondOfferId = accepts[0]?.extra.offerId ?? "";
    expect(secondOfferId).not.toBe(first.offerId);

    const paid = await pay(app, "two-offers", first.offerId, first.amount);
    expect(paid.status).toBe(200);

    const paidOffers = payments(events).map((event) => event.offerId);
    expect(paidOffers).toEqual([first.offerId]);
    // Each 402 names only the offer it created.
    const required402 = requests(events).filter((event) => event.decision === "payment_required");
    expect(required402.map((event) => event.offerId).sort()).toEqual(
      [first.offerId, secondOfferId].sort(),
    );
    // Nothing in the stream attributes the second offer to the payment.
    expect(payments(events).some((event) => event.offerId === secondOfferId)).toBe(false);
  });

  it("announces a Pix credit once when the webhook and the poll race", async () => {
    const db = await createTestDb();
    const pix = new AbacatePayClient({
      apiKey: "key",
      baseUrl: "http://pix.test",
      fetch: async (url) => {
        if (String(url).includes("/create")) {
          return json({
            success: true,
            data: {
              id: "pix_char_race",
              amount: 290,
              status: "PENDING",
              brCode: "000201",
              expiresAt: "2026-12-01T00:00:00.000Z",
              devMode: true,
            },
          });
        }
        return json({ success: true, data: { id: "pix_char_race", status: "PAID", expiresAt: null } });
      },
    });
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, pix });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, identityId } = await exhaust(app, "pix-payer");

    const body = JSON.stringify({
      id: "log_1",
      event: "transparent.completed",
      apiVersion: 2,
      devMode: true,
      data: { transparent: { id: "pix_char_race" } },
    });
    const webhook = () =>
      app.request("/awall/webhooks/abacatepay?webhookSecret=whsec_test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    // Delivery duplicated, and a client poll racing both of them.
    const [firstHook, secondHook, poll] = await Promise.all([
      webhook(),
      webhook(),
      app.request(`/awall/offers/${offerId}`),
    ]);
    expect(firstHook.status).toBe(200);
    expect(secondHook.status).toBe(200);
    expect(poll.status).toBe(200);

    expect(await getBalance(db, identityId)).toBe(10000n);
    const announced = payments(events);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({
      offerId,
      rail: "pix",
      asset: "BRL",
      amount: "290",
      creditedCredits: 10000,
      transaction: "pix:pix_char_race",
    });
  });

  it("never credits nor publishes a Pix charge id outside the provider's format", async () => {
    const db = await createTestDb();
    const MARKER = "MARKER-PII.fulano@example.com";
    let provider = 0;
    const pix = new AbacatePayClient({
      apiKey: "key",
      baseUrl: "http://pix.test",
      fetch: async (url) => {
        provider += 1;
        // The provider answers with personal data where the charge id goes,
        // on creation and on confirmation alike.
        if (String(url).includes("/create")) {
          return json({
            success: true,
            data: {
              id: MARKER,
              amount: 290,
              status: "PENDING",
              brCode: "000201",
              expiresAt: "2026-12-01T00:00:00.000Z",
              devMode: true,
            },
          });
        }
        return json({ success: true, data: { id: MARKER, status: "PAID", expiresAt: null } });
      },
    });
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, pix });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, identityId } = await exhaust(app, "pix-pii");

    // The charge was refused at creation: the offer keeps no provider id.
    expect((await getOffer(db, offerId))?.pixChargeId ?? null).not.toBe(MARKER);

    const webhook = await app.request("/awall/webhooks/abacatepay?webhookSecret=whsec_test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "log_1",
        event: "transparent.completed",
        apiVersion: 2,
        devMode: true,
        data: { transparent: { id: MARKER } },
      }),
    });
    expect(webhook.status).toBe(202);

    // An offer stored before the check, carrying the bad id, is not credited
    // by the poll either: `pix:<chargeId>` would be the idempotency key.
    const legacy = await createOffer(db, {
      identityId,
      packCredits: 10000,
      priceUsdcAtomic: "5000000",
      priceXlmAtomic: "50000000",
      priceBrlCents: 290,
      multiplier: 1,
      network: "stellar:testnet",
      asset: ASSET,
      xlmAsset: XLM,
      payTo: config.payTo,
      rails: ["pix"],
      pixChargeId: MARKER,
      pixBrCode: "000201",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const before = provider;
    const poll = await app.request(`/awall/offers/${legacy.id}`);
    expect(poll.status).toBe(202);
    expect(provider).toBe(before);

    expect(await getBalance(db, identityId)).toBe(0n);
    expect(await listPayments(db)).toHaveLength(0);
    expect(payments(events)).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain(MARKER);
  });

  it("leaves offerId out of a debit that names no offer", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const seen = await app.request("/v1/search", { headers: { "x-api-key": "funded" } });
    const identityId = seen.headers.get("X-AWall-Identity") ?? "";
    const offer = await createOffer(db, {
      identityId,
      packCredits: 100,
      priceUsdcAtomic: "5000000",
      priceXlmAtomic: "50000000",
      priceBrlCents: 290,
      multiplier: 1,
      network: "stellar:testnet",
      asset: ASSET,
      xlmAsset: XLM,
      payTo: config.payTo,
      rails: ["exact"],
    });
    await grantCredits(db, {
      identityId,
      offerId: offer.id,
      credits: 100,
      payment: {
        rail: "exact",
        amount: "5000000",
        asset: ASSET,
        network: "stellar:testnet",
        idempotencyKey: "seed-funded",
      },
    });

    // Past the free quota, so the request debits the balance: the pack it came
    // from is not attributed to it. Time and identity never imply an offer.
    await app.request("/v1/search", { headers: { "x-api-key": "funded" } });
    const debited = await app.request("/v1/search", { headers: { "x-api-key": "funded" } });
    expect(debited.status).toBe(200);

    const debit = requests(events).find((event) => event.decision === "allow_credit");
    expect(debit).toBeTruthy();
    expect(debit?.offerId).toBeUndefined();
    expect(debit?.requestId).toMatch(/^req_/);
  });

  it("reports the refund of a failed origin call on the same requestId", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));

    const failed = await app.request("/v1/search", { headers: { "x-api-key": "unlucky" } });
    expect(failed.status).toBe(500);

    const refunded = requests(events).find((event) => event.decision === "refunded");
    expect(refunded).toBeTruthy();
    expect(refunded?.requestId).toMatch(/^req_/);
    expect(refunded?.credits).toBe(0);
    expect(refunded?.originStatus).toBe(500);
    expect(refunded?.offerId).toBeUndefined();
  });

  it("shows a pending settle as a refusal, then the credit once it lands", async () => {
    const db = await createTestDb();
    let mode: "pending" | "settled" = "pending";
    const { bus, events } = tap();
    const app = createApp(config, policy, {
      db,
      bus,
      facilitator: facilitator((path) => {
        if (path.endsWith("/verify")) return { isValid: true, payer: "GBUYER" };
        if (mode === "pending") {
          return {
            success: false,
            errorReason: "settlement_pending",
            transaction: TX,
            network: "stellar:testnet",
          };
        }
        return { success: true, transaction: TX, network: "stellar:testnet", payer: "GBUYER" };
      }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount } = await exhaust(app, "pending-payer");

    const refused = await pay(app, "pending-payer", offerId, amount);
    expect(refused.status).toBe(402);
    // Pending is not a payment: the stream shows the refused attempt, and no
    // payment event until a settle actually credits.
    expect(payments(events)).toHaveLength(0);
    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal?.offerId).toBe(offerId);
    expect(refusal?.errorReason).toBe("settlement_pending");

    mode = "settled";
    const confirmed = await pay(app, "pending-payer", offerId, amount);
    expect(confirmed.status).toBe(200);
    const announced = payments(events);
    expect(announced).toHaveLength(1);
    expect(announced[0]?.offerId).toBe(offerId);
  });

  it("does not announce a replayed signature as a second payment", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount } = await exhaust(app, "replay-payer");

    expect((await pay(app, "replay-payer", offerId, amount)).status).toBe(200);
    // Same signature, same transaction: served again from the balance, but the
    // credit was already announced.
    expect((await pay(app, "replay-payer", offerId, amount)).status).toBe(200);

    expect(payments(events)).toHaveLength(1);
    expect(payments(events)[0]?.offerId).toBe(offerId);
  });

  it("announces the checkout payment once, tied to the offer it paid", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount, identityId } = await exhaust(app, "checkout-payer");

    const checkout = () =>
      app.request(`/awall/offers/${offerId}/pay`, {
        method: "POST",
        headers: { "payment-signature": signature(offerId, amount) },
      });
    expect((await checkout()).status).toBe(200);
    expect((await checkout()).status).toBe(200);

    const announced = payments(events);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({ offerId, identityId, rail: "exact" });
    expect(await getBalance(db, identityId)).toBe(10000n);
  });

  it("never publishes an offer id the client invented", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await exhaust(app, "ghost-payer");

    const refused = await pay(app, "ghost-payer", "MARKER-QA-INVENTED", "5000000");
    expect(refused.status).toBe(402);

    // The refusal still goes out — a 402 is an attempt — but the offer field
    // only names a row the gateway verified, which the marker is not.
    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal).toBeTruthy();
    expect(refusal?.offerId).toBeUndefined();
    expect(refusal?.errorReason).toBe("invalid_payment_requirements");
    expect(JSON.stringify(events)).not.toContain("MARKER-QA-INVENTED");
    expect(payments(events)).toHaveLength(0);
  });

  it("maps a facilitator's free-text reason to a known error code", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, {
      db,
      bus,
      facilitator: facilitator((path) => {
        if (path.endsWith("/verify")) {
          return { isValid: false, invalidReason: "MARKER-FAC-FREETEXT", payer: "GBUYER" };
        }
        return {
          success: false,
          errorReason: "MARKER-FAC-FREETEXT",
          network: "stellar:testnet",
          transaction: "",
        };
      }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount } = await exhaust(app, "fac-marker");

    const refused = await pay(app, "fac-marker", offerId, amount);
    expect(refused.status).toBe(402);

    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal).toBeTruthy();
    // The offer is canonical — it exists — but the reason is never the free
    // text the facilitator returned, only a code from the known catalogue.
    expect(refusal?.offerId).toBe(offerId);
    expect(refusal?.errorReason).toBe("unexpected_verify_error");
    expect(JSON.stringify(events)).not.toContain("MARKER-FAC-FREETEXT");
  });

  it("refuses to promote a pending hash presented against another offer", async () => {
    const db = await createTestDb();
    let mode: "pending" | "settled" = "pending";
    const { bus, events } = tap();
    const app = createApp(config, policy, {
      db,
      bus,
      facilitator: facilitator((path) => {
        if (path.endsWith("/verify")) return { isValid: true, payer: "GBUYER" };
        if (mode === "pending") {
          return {
            success: false,
            errorReason: "settlement_pending",
            transaction: TX,
            network: "stellar:testnet",
          };
        }
        return { success: true, transaction: TX, network: "stellar:testnet", payer: "GBUYER" };
      }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const first = await exhaust(app, "crossed-payer");
    // The hash pends against offer A.
    expect((await pay(app, "crossed-payer", first.offerId, first.amount)).status).toBe(402);

    // Still unpaid: the next attempt is a second 402 that mints offer B.
    const second402 = await app.request("/v1/search", { headers: { "x-api-key": "crossed-payer" } });
    expect(second402.status).toBe(402);
    const decoded = decodeHeader(second402.headers.get("PAYMENT-REQUIRED") ?? "");
    if (!decoded.ok) throw new Error("no payment required");
    const accepts = decoded.value["accepts"] as { extra: { offerId: string } }[];
    const secondOfferId = accepts[0]?.extra.offerId ?? "";
    expect(secondOfferId).not.toBe(first.offerId);

    // The facilitator confirms the pending hash — but the payload names B.
    mode = "settled";
    const crossed = await pay(app, "crossed-payer", secondOfferId, first.amount);
    expect(crossed.status).toBe(402);

    const refusals = requests(events).filter((event) => event.decision === "payment_refused");
    const crossedRefusal = refusals.at(-1);
    expect(crossedRefusal?.offerId).toBe(secondOfferId);
    expect(crossedRefusal?.errorReason).toBe("invalid_payment_requirements");
    // Nothing was credited and nothing announced a payment — either offer.
    expect(payments(events)).toHaveLength(0);
    expect((await getOffer(db, first.offerId))?.status).toBe("pending");
    expect((await getOffer(db, secondOfferId))?.status).toBe("pending");
    expect(await getBalance(db, first.identityId)).toBe(0n);

    // The offer the hash belongs to still reconciles it.
    const confirmed = await pay(app, "crossed-payer", first.offerId, first.amount);
    expect(confirmed.status).toBe(200);
    expect(payments(events)).toHaveLength(1);
    expect(payments(events)[0]?.offerId).toBe(first.offerId);
  });

  it("publishes checkout refusals with the verified offer id", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, {
      db,
      bus,
      facilitator: facilitator((path) => {
        if (path.endsWith("/verify")) return { isValid: true, payer: "GBUYER" };
        return {
          success: false,
          errorReason: "settlement_pending",
          transaction: TX,
          network: "stellar:testnet",
        };
      }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount } = await exhaust(app, "checkout-refused");

    const checkout = (sig: string) =>
      app.request(`/awall/offers/${offerId}/pay`, {
        method: "POST",
        headers: { "payment-signature": sig },
      });

    // A payload naming another offer: the refusal names the URL's offer,
    // never the client's string.
    expect((await checkout(signature("MARKER-CLIENT-OFFER", amount))).status).toBe(402);
    const refusals = () =>
      requests(events).filter((event) => event.decision === "payment_refused");
    expect(refusals().at(-1)).toMatchObject({
      decision: "payment_refused",
      offerId,
      errorReason: "invalid_payment_requirements",
    });
    expect(JSON.stringify(events)).not.toContain("MARKER-CLIENT-OFFER");

    // A payload naming this offer but diverging on terms.
    expect((await checkout(signature(offerId, "1"))).status).toBe(402);
    expect(refusals().at(-1)).toMatchObject({
      decision: "payment_refused",
      offerId,
      errorReason: "invalid_payment_requirements",
    });

    // And a facilitator-side pendency at checkout is on the wire too.
    expect((await checkout(signature(offerId, amount))).status).toBe(402);
    expect(refusals().at(-1)).toMatchObject({
      decision: "payment_refused",
      offerId,
      errorReason: "settlement_pending",
    });
    for (const refusal of refusals()) expect(refusal.requestId).toMatch(/^req_/);
    expect(payments(events)).toHaveLength(0);
  });

  it("announces a refund only after the ledger entry exists", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus });
    // Free quota only drains when the origin answers: a failed free request
    // just refunds the bucket. So the first calls succeed and the origin
    // starts failing once the request debits credits.
    let originCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: (originCalls += 1) <= 2 ? 200 : 500 })),
    );

    const seen = await app.request("/v1/search", { headers: { "x-api-key": "refunded-payer" } });
    const identityId = seen.headers.get("X-AWall-Identity") ?? "";
    const offer = await createOffer(db, {
      identityId,
      packCredits: 100,
      priceUsdcAtomic: "5000000",
      priceXlmAtomic: "50000000",
      priceBrlCents: 290,
      multiplier: 1,
      network: "stellar:testnet",
      asset: ASSET,
      xlmAsset: XLM,
      payTo: config.payTo,
      rails: ["exact"],
    });
    await grantCredits(db, {
      identityId,
      offerId: offer.id,
      credits: 100,
      payment: {
        rail: "exact",
        amount: "5000000",
        asset: ASSET,
        network: "stellar:testnet",
        idempotencyKey: "seed-refund",
      },
    });

    // Burn the free quota at the failing origin, then subscribe: the next
    // attempt debits credits and its refund is what we snapshot.
    await app.request("/v1/search", { headers: { "x-api-key": "refunded-payer" } });
    const snapshots: Promise<string[]>[] = [];
    bus.subscribe((event) => {
      if (event.type === "request" && event.decision === "refunded") {
        snapshots.push(
          listLedgerEntries(db, identityId).then((rows) => rows.map((row) => row.reason)),
        );
      }
    });

    const failed = await app.request("/v1/search", { headers: { "x-api-key": "refunded-payer" } });
    expect(failed.status).toBe(500);

    // At the instant the `refunded` frame went out, the refund entry had to
    // be committed already — the stream confirms a fact, it does not predict.
    expect(snapshots).toHaveLength(1);
    expect(await snapshots[0]).toContain("refund");
  });

  it("publishes a generic route label when no policy route matched", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    // `charge`, not `free`: a free route is served before PAYMENT-SIGNATURE
    // is read (#61), so only a charged unmatched path can produce a refusal.
    const open = policySchema.parse({
      ...policyInput,
      defaults: { unmatched: "charge", credits: 1 },
    });
    const app = createApp(config, open, { db, bus });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const path = "/users/MARKER-QA-PII-123/statement";

    // A refused payment on a path the policy does not list: the refusal frame
    // still goes out, but `route` cannot be the raw path — it carries whatever
    // the client put there, which is how personal data reached the feed.
    const refused = await app.request(path, {
      headers: { "x-api-key": "qa", "payment-signature": "e30=" },
    });
    expect(refused.status).toBe(402);
    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal).toBeTruthy();

    // A served unmatched request records and publishes the same label.
    const served = await app.request(path, { headers: { "x-api-key": "qa" } });
    expect(served.status).toBe(200);
    const free = requests(events).find((event) => event.decision === "allow_free");
    expect(free).toBeTruthy();

    expect(refusal?.route).toBe("(unmatched)");
    expect(free?.route).toBe("(unmatched)");
    const stored = await listUsageEvents(db);
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((row) => row.route === "(unmatched)")).toBe(true);
    expect(JSON.stringify(events)).not.toContain("MARKER-QA-PII-123");
  });

  it("keeps the client path out of the 402 frame, usage events and rollups once the quota is spent", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    // Supported configuration, not the published playground one (`deny`): an
    // unmatched path is charged, so the free quota runs out and the next call
    // is a 402 without any PAYMENT-SIGNATURE in play.
    const open = policySchema.parse({
      ...policyInput,
      defaults: { unmatched: "charge", credits: 2 },
    });
    const app = createApp(config, open, { db, bus });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const path = "/users/MARKER-QA-PATH-58/statement";
    const call = () =>
      app.request(`${path}?doc=MARKER-QA-QUERY-58`, {
        method: "POST",
        headers: { "x-api-key": "qa-charge-58", "content-type": "application/json" },
        body: JSON.stringify({ note: "MARKER-QA-BODY-58" }),
      });

    // 4 free credits at 2 per call: two served, then the quota is spent.
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    const exhausted = await call();
    expect(exhausted.status).toBe(402);

    const required = requests(events).find((event) => event.decision === "payment_required");
    expect(required?.route).toBe("(unmatched)");
    expect(requests(events).every((event) => event.route === "(unmatched)")).toBe(true);

    const stored = await listUsageEvents(db);
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((row) => row.route === "(unmatched)")).toBe(true);
    const rollups = await listUsageRollups(db);
    expect(rollups.length).toBeGreaterThan(0);
    expect(rollups.every((row) => row.route === "(unmatched)")).toBe(true);

    // Usage rows carry bigint credits, which JSON.stringify refuses.
    const text = (value: unknown) =>
      JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    const published = text(events) + text(stored) + text(rollups);
    for (const marker of ["MARKER-QA-PATH-58", "MARKER-QA-QUERY-58", "MARKER-QA-BODY-58"]) {
      expect(published).not.toContain(marker);
    }
  });

  it("refuses to credit a settle receipt whose transaction is not a hash", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, {
      db,
      bus,
      facilitator: facilitator((path) => {
        if (path.endsWith("/verify")) return { isValid: true, payer: "GWALLET" };
        // A success receipt whose `transaction` is free text, not a hash.
        return {
          success: true,
          transaction: "MARKER-FAC-RECEIPT",
          network: "stellar:testnet",
          payer: "GWALLET",
        };
      }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { offerId, amount, identityId } = await exhaust(app, "marker-tx");

    const paid = await app.request(`/awall/offers/${offerId}/pay`, {
      method: "POST",
      headers: { "payment-signature": signature(offerId, amount) },
    });

    // `transaction` is the payment's idempotency key — `tx_hash`. A value the
    // network cannot reconcile cannot justify a credit, so the attempt is a
    // refusal like any other settle failure, and nothing reaches the feed.
    expect(paid.status).toBe(402);
    await expect(paid.json()).resolves.toMatchObject({ errorReason: "unexpected_settle_error" });
    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal).toBeTruthy();
    expect(refusal?.offerId).toBe(offerId);
    expect(payments(events)).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain("MARKER-FAC-RECEIPT");
    expect(await getBalance(db, identityId)).toBe(0n);
    expect(await listPayments(db)).toHaveLength(0);
  });

  /** A well-formed EVM hash: reconcilable on `eip155:1`, never on Stellar. */
  const EVM_TX = `0x${"cd".repeat(32)}`;
  const evmReceipt = {
    success: true,
    transaction: EVM_TX,
    network: "eip155:1",
    payer: "GWALLET",
  };

  /** A client that skips the parser's network check, to reach the gateway's own. */
  class UncheckedNetworkFacilitator extends FacilitatorClient {
    constructor() {
      super({ baseUrl: "http://facilitator.test" });
    }
    override async verify(...args: Parameters<FacilitatorClient["verify"]>) {
      void args;
      return {
        ok: true as const,
        value: { status: "valid" as const, response: { isValid: true } },
      };
    }
    override async settle(...args: Parameters<FacilitatorClient["settle"]>) {
      void args;
      return {
        ok: true as const,
        value: {
          status: "settled" as const,
          transaction: EVM_TX,
          network: "eip155:1" as const,
          response: { success: true, transaction: EVM_TX, network: "eip155:1" as const },
        },
      };
    }
  }

  /** The decoded PAYMENT-RESPONSE, as text, or "" when there is none. */
  function receiptText(res: Response): string {
    const header = res.headers.get("PAYMENT-RESPONSE");
    if (!header) return "";
    const decoded = decodeHeader(header);
    return decoded.ok ? JSON.stringify(decoded.value) : header;
  }

  const otherNetworkCases = [
    {
      name: "the facilitator client",
      make: () =>
        facilitator((path) => (path.endsWith("/verify") ? { isValid: true, payer: "GWALLET" } : evmReceipt)),
    },
    { name: "the gateway settle step", make: () => new UncheckedNetworkFacilitator() },
  ];

  for (const { name, make } of otherNetworkCases) {
    describe(`a success receipt from another network, caught by ${name}`, () => {
      it("is refused on the agent flow", async () => {
        const db = await createTestDb();
        const { bus, events } = tap();
        const app = createApp(config, policy, { db, bus, facilitator: make() });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
        const { offerId, amount, identityId } = await exhaust(app, "marker-net-agent");

        const res = await pay(app, "marker-net-agent", offerId, amount);

        // The offer asked for `stellar:testnet`. An EVM hash is no Stellar
        // hash: crediting on it would store a "settled" Stellar payment keyed
        // by an identifier nobody can look up there.
        expect(res.status).toBe(402);
        await expect(res.json()).resolves.toMatchObject({ errorReason: "unexpected_settle_error" });
        expect(receiptText(res)).not.toContain(EVM_TX);
        expect(payments(events)).toHaveLength(0);
        expect(JSON.stringify(events)).not.toContain(EVM_TX);
        expect(await getBalance(db, identityId)).toBe(0n);
        expect(await listPayments(db)).toHaveLength(0);
      });

      it("is refused on the checkout flow", async () => {
        const db = await createTestDb();
        const { bus, events } = tap();
        const app = createApp(config, policy, { db, bus, facilitator: make() });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
        const { offerId, amount, identityId } = await exhaust(app, "marker-net-checkout");

        const paid = await app.request(`/awall/offers/${offerId}/pay`, {
          method: "POST",
          headers: { "payment-signature": signature(offerId, amount) },
        });

        expect(paid.status).toBe(402);
        await expect(paid.json()).resolves.toMatchObject({ errorReason: "unexpected_settle_error" });
        expect(receiptText(paid)).not.toContain(EVM_TX);
        const refusal = requests(events).find((event) => event.decision === "payment_refused");
        expect(refusal?.offerId).toBe(offerId);
        expect(payments(events)).toHaveLength(0);
        expect(JSON.stringify(events)).not.toContain(EVM_TX);
        expect(await getBalance(db, identityId)).toBe(0n);
        expect(await listPayments(db)).toHaveLength(0);
      });
    });
  }
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}
