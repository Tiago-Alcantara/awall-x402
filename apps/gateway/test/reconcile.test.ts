import { describe, expect, it, vi, afterEach } from "vitest";
import {
  getBalance,
  getOffer,
  listLedgerEntries,
  listPayments,
} from "@awall/ledger";
import { policySchema } from "@awall/policy";
import {
  FacilitatorClient,
  decodeHeader,
  encodeHeader,
  type ChainLookup,
  type ChainReader,
} from "@awall/settlement";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { createTestDb } from "./db.js";

const config = readConfig({
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  AWALL_ADMIN_TOKEN: "admin-secret",
} as NodeJS.ProcessEnv);

const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const PAYER = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const TX = "ab".repeat(32);

type Modes = { verify: "valid" | "invalid"; settle: "pending" | "settled" };

/**
 * Facilitator stub: `/verify` answers `invalid` once the signature is spent,
 * exactly like the real one does when simulation replays a consumed
 * authorization.
 */
function facilitator(calls: string[], mode: Modes) {
  return new FacilitatorClient({
    baseUrl: "http://facilitator.test",
    fetch: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path.endsWith("/verify")) {
        if (mode.verify === "invalid") {
          return json({
            isValid: false,
            invalidReason: "invalid_exact_stellar_payload_simulation_failed",
          });
        }
        return json({ isValid: true, payer: PAYER });
      }
      if (mode.settle === "pending") {
        return json({
          success: false,
          errorReason: "settlement_pending",
          transaction: TX,
          network: "stellar:testnet",
        });
      }
      return json({ success: true, transaction: TX, network: "stellar:testnet", payer: PAYER });
    },
  });
}

/** Chain stub that answers a fixed lookup for every hash. */
function chainReturning(lookup: ChainLookup): ChainReader {
  return { lookup: async () => lookup };
}

/** The transfer the offer's payment row recorded, confirmed on-chain. */
function confirmedTransfer(
  overrides: Partial<{ to: string; contract: string; amount: string }> = {},
): ChainLookup {
  return {
    status: "confirmed",
    transfers: [
      {
        contract: overrides.contract ?? ASSET,
        from: PAYER,
        to: overrides.to ?? config.payTo,
        amount: overrides.amount ?? "5000000",
      },
    ],
  };
}

/** Drive the first settle to `settlement_pending`, leaving one pending row. */
async function leavePending(
  app: ReturnType<typeof createApp>,
  offerId: string,
  amount: string,
): Promise<void> {
  const pending = await pay(app, offerId, amount);
  expect(pending.status).toBe(402);
  await expect(pending.json()).resolves.toMatchObject({ errorReason: "settlement_pending" });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("on-chain reconciliation", () => {
  it("credits a pending payment once its transaction confirms, exactly once", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const mode: Modes = { verify: "valid", settle: "pending" };
    const app = createApp(config, policySchema.parse(basePolicy()), {
      db,
      facilitator: facilitator(calls, mode),
      chain: chainReturning(confirmedTransfer()),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, identityId, amount } = await exhaust(app);
    await leavePending(app, offerId, amount);
    expect(await getBalance(db, identityId)).toBe(0n);

    // The signature is spent on-chain, so /verify can never pass it again.
    mode.verify = "invalid";

    // Horizon carries the proof instead: the resubmission is reconciled, not
    // re-verified.
    const confirmed = await pay(app, offerId, amount);
    expect(confirmed.status).toBe(200);
    const receipt = decodeHeader(confirmed.headers.get("PAYMENT-RESPONSE") ?? "");
    expect(receipt.ok && receipt.value["success"]).toBe(true);
    expect(receipt.ok && receipt.value["transaction"]).toBe(TX);
    expect(await getBalance(db, identityId)).toBe(9998n);
    expect((await getOffer(db, offerId))?.status).toBe("paid");
    // No second /verify and no second /settle: the chain decided.
    expect(calls).toEqual(["/verify", "/settle"]);

    const grants = (await listLedgerEntries(db, identityId)).filter((e) => e.reason === "grant");
    expect(grants).toHaveLength(1);

    // Resending the same signature again cannot credit a second time: the
    // payment row is already `settled`, keyed by the transaction hash.
    const again = await pay(app, offerId, amount);
    expect(again.status).toBe(402);
    expect(await getBalance(db, identityId)).toBe(9998n);
    expect(
      (await listLedgerEntries(db, identityId)).filter((e) => e.reason === "grant"),
    ).toHaveLength(1);
  });

  it("promotes the offer through the public status poll too", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const mode: Modes = { verify: "valid", settle: "pending" };
    const app = createApp(config, policySchema.parse(basePolicy()), {
      db,
      facilitator: facilitator(calls, mode),
      chain: chainReturning(confirmedTransfer()),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, identityId, amount } = await exhaust(app);
    await leavePending(app, offerId, amount);

    const status = await app.request(`/awall/offers/${offerId}`);
    expect(status.status).toBe(200);
    await expect(status.json()).resolves.toMatchObject({ status: "paid", creditedCredits: 10000 });
    expect(await getBalance(db, identityId)).toBe(10000n);

    const repeat = await app.request(`/awall/offers/${offerId}`);
    expect(repeat.status).toBe(200);
    expect(await getBalance(db, identityId)).toBe(10000n);
  });

  it("ignores a confirmed transaction that does not pay the offer", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const mode: Modes = { verify: "valid", settle: "pending" };
    const app = createApp(config, policySchema.parse(basePolicy()), {
      db,
      facilitator: facilitator(calls, mode),
      // Confirmed, but the destination is not the offer's `payTo`.
      chain: chainReturning(confirmedTransfer({ to: PAYER })),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, identityId, amount } = await exhaust(app);
    await leavePending(app, offerId, amount);
    mode.verify = "invalid";

    const resubmit = await pay(app, offerId, amount);
    expect(resubmit.status).toBe(402);
    await expect(resubmit.json()).resolves.toMatchObject({
      errorReason: "invalid_exact_stellar_payload_simulation_failed",
    });
    expect(await getBalance(db, identityId)).toBe(0n);
    expect((await listPayments(db, "pending"))).toHaveLength(1);
  });

  it("marks a transaction the network failed as failed and credits nothing", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const mode: Modes = { verify: "valid", settle: "pending" };
    const app = createApp(config, policySchema.parse(basePolicy()), {
      db,
      facilitator: facilitator(calls, mode),
      chain: chainReturning({ status: "failed" }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, identityId, amount } = await exhaust(app);
    await leavePending(app, offerId, amount);
    mode.verify = "invalid";

    const resubmit = await pay(app, offerId, amount);
    expect(resubmit.status).toBe(402);
    expect(await getBalance(db, identityId)).toBe(0n);
    const payments = await listPayments(db);
    expect(payments.map((p) => p.status)).toEqual(["failed"]);
  });

  it("still answers a sane 402 when Horizon is unreachable", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const mode: Modes = { verify: "valid", settle: "pending" };
    const app = createApp(config, policySchema.parse(basePolicy()), {
      db,
      facilitator: facilitator(calls, mode),
      chain: chainReturning({ status: "unavailable", message: "connect ECONNREFUSED" }),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    const { offerId, identityId, amount } = await exhaust(app);
    await leavePending(app, offerId, amount);
    mode.verify = "invalid";

    const resubmit = await pay(app, offerId, amount);
    expect(resubmit.status).toBe(402);
    await expect(resubmit.json()).resolves.toMatchObject({
      errorReason: "invalid_exact_stellar_payload_simulation_failed",
    });
    expect(await getBalance(db, identityId)).toBe(0n);
    expect((await listPayments(db, "pending"))).toHaveLength(1);
  });
});

function basePolicy() {
  return {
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
}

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
  key = "payer",
): Promise<{ offerId: string; identityId: string; amount: string }> {
  const headers = { "x-api-key": key };
  for (let i = 0; i < 2; i += 1) await app.request("/v1/search", { headers });
  const res = await app.request("/v1/search", { headers });
  const decoded = decodeHeader(res.headers.get("PAYMENT-REQUIRED") ?? "");
  if (!decoded.ok) throw new Error("no payment required");
  const accepts = decoded.value["accepts"] as { amount: string; extra: { offerId: string } }[];
  return {
    offerId: accepts[0]?.extra.offerId ?? "",
    identityId: res.headers.get("X-AWall-Identity") ?? "",
    amount: accepts[0]?.amount ?? "",
  };
}

async function pay(
  app: ReturnType<typeof createApp>,
  offerId: string,
  amount: string,
): Promise<Response> {
  return app.request("/v1/search", {
    headers: { "x-api-key": "payer", "payment-signature": signature(offerId, amount) },
  });
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}
