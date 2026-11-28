import { afterEach, describe, expect, it, vi } from "vitest";
import { createOffer, getBalance, grantCredits } from "@awall/ledger";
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

const policy = policySchema.parse({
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
});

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
              id: "pix_race",
              amount: 290,
              status: "PENDING",
              brCode: "000201",
              expiresAt: "2026-12-01T00:00:00.000Z",
              devMode: true,
            },
          });
        }
        return json({ success: true, data: { id: "pix_race", status: "PAID", expiresAt: null } });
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
      data: { transparent: { id: "pix_race" } },
    });
    const webhook = () =>
      app.request("/awall/webhooks/abacatepay?webhookSecret=whsec_test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    // Delivery duplicated, and a client poll racing both of them.
    expect((await webhook()).status).toBe(200);
    expect((await webhook()).status).toBe(200);
    expect((await app.request(`/awall/offers/${offerId}`)).status).toBe(200);

    expect(await getBalance(db, identityId)).toBe(10000n);
    const announced = payments(events);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({
      offerId,
      rail: "pix",
      asset: "BRL",
      amount: "290",
      creditedCredits: 10000,
      transaction: "pix:pix_race",
    });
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

  it("names the offer a refused payload meant, without a payment event", async () => {
    const db = await createTestDb();
    const { bus, events } = tap();
    const app = createApp(config, policy, { db, bus, facilitator: settledFacilitator() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await exhaust(app, "ghost-payer");

    const refused = await pay(app, "ghost-payer", "ofr_ghost", "5000000");
    expect(refused.status).toBe(402);

    const refusal = requests(events).find((event) => event.decision === "payment_refused");
    expect(refusal?.offerId).toBe("ofr_ghost");
    expect(refusal?.errorReason).toBe("invalid_payment_requirements");
    expect(payments(events)).toHaveLength(0);
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}
