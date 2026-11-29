import { afterEach, describe, expect, it, vi } from "vitest";
import { getBalance } from "@awall/ledger";
import { loadPolicy } from "@awall/policy";
import { FacilitatorClient, decodeHeader, encodeHeader } from "@awall/settlement";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { createTestDb } from "./db.js";

const config = readConfig({
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
} as NodeJS.ProcessEnv);
const policy = loadPolicy(new URL("../../../awall.playground.yaml", import.meta.url).pathname);

const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

function stubOrigin(status: number): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ ok: status < 400 }), { status })),
  );
}

function signature(offerId: string, amount: string, asset: string): string {
  return encodeHeader({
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
  });
}

function facilitator(handler: (path: string) => unknown) {
  return new FacilitatorClient({
    baseUrl: "http://facilitator.test",
    fetch: async (url) =>
      new Response(JSON.stringify(handler(new URL(url).pathname)), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  });
}

type AcceptsEntry = {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  extra: { offerId: string; assetCode?: string };
};

/** First call is served, second exhausts the one-credit quota and returns the 402. */
async function exhaust(
  app: ReturnType<typeof createApp>,
  key: string,
): Promise<{ res: Response; accepts: AcceptsEntry[] }> {
  const headers = { "x-api-key": key };
  const first = await app.request("/v1/search", { headers });
  expect(first.status).toBe(200);
  const res = await app.request("/v1/search", { headers });
  expect(res.status).toBe(402);
  const decoded = decodeHeader(res.headers.get("PAYMENT-REQUIRED") ?? "");
  if (!decoded.ok) throw new Error("no payment required");
  return { res, accepts: decoded.value["accepts"] as AcceptsEntry[] };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("playground policy", () => {
  it("answers 402 on the second call of a fresh identity", async () => {
    stubOrigin(200);
    const { res } = await exhaust(await createApp(config, policy, { db: await createTestDb() }), "fresh");
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
  });

  it("announces exactly exact in XLM and pix on the same offer", async () => {
    stubOrigin(200);
    const { accepts } = await exhaust(
      await createApp(config, policy, { db: await createTestDb() }),
      "announced",
    );
    expect(accepts).toHaveLength(2);
    expect(accepts[0]).toMatchObject({
      scheme: "exact",
      network: "stellar:testnet",
      amount: "50000000",
      asset: XLM,
      extra: { areFeesSponsored: true, assetCode: "XLM" },
    });
    expect(accepts[1]).toMatchObject({
      scheme: "pix",
      network: "pix:bcb",
      asset: "BRL",
      payTo: "merchant",
    });
  });

  it("shows only the announced assets on the offer status", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, { db: await createTestDb() });
    const { accepts } = await exhaust(app, "status");
    const status = await app.request(`/awall/offers/${accepts[0]?.extra.offerId ?? ""}`);
    expect(status.status).toBe(202);
    const body = (await status.json()) as { stellar: Record<string, unknown> };
    expect(body.stellar["xlm"]).toMatchObject({ asset: XLM, code: "XLM" });
    expect(body.stellar["usdc"]).toBeUndefined();
  });

  it("refuses USDC on the offer without calling the facilitator or crediting", async () => {
    stubOrigin(200);
    const db = await createTestDb();
    const calls: string[] = [];
    const app = await createApp(config, policy, {
      db,
      facilitator: facilitator((path) => {
        calls.push(path);
        return { isValid: true };
      }),
    });
    const { res, accepts } = await exhaust(app, "usdc-payer");
    const identityId = res.headers.get("X-AWall-Identity") ?? "";
    const offerId = accepts[0]?.extra.offerId ?? "";

    const paid = await app.request("/v1/search", {
      headers: {
        "x-api-key": "usdc-payer",
        "payment-signature": signature(offerId, "5000000", USDC),
      },
    });
    expect(paid.status).toBe(402);
    await expect(paid.json()).resolves.toMatchObject({
      errorReason: "invalid_payment_requirements",
    });
    expect(calls).toEqual([]);
    expect(await getBalance(db, identityId)).toBe(0n);
  });

  it("refuses USDC through the checkout pay endpoint too", async () => {
    stubOrigin(200);
    const calls: string[] = [];
    const app = await createApp(config, policy, {
      db: await createTestDb(),
      facilitator: facilitator((path) => {
        calls.push(path);
        return { isValid: true };
      }),
    });
    const { accepts } = await exhaust(app, "checkout-payer");
    const offerId = accepts[0]?.extra.offerId ?? "";

    const paid = await app.request(`/awall/offers/${offerId}/pay`, {
      method: "POST",
      headers: { "payment-signature": signature(offerId, "5000000", USDC) },
    });
    expect(paid.status).toBe(402);
    expect(calls).toEqual([]);
  });

  it("still settles the announced XLM rail", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, {
      db: await createTestDb(),
      facilitator: facilitator((path) =>
        path.endsWith("/verify")
          ? { isValid: true, payer: "GBUYER" }
          : { success: true, transaction: "xlm-tx", network: "stellar:testnet", payer: "GBUYER" },
      ),
    });
    const { accepts } = await exhaust(app, "xlm-payer");
    const xlm = accepts.find((entry) => entry.asset === XLM);
    const paid = await app.request("/v1/search", {
      headers: {
        "x-api-key": "xlm-payer",
        "payment-signature": signature(accepts[0]?.extra.offerId ?? "", xlm?.amount ?? "", XLM),
      },
    });
    expect(paid.status).toBe(200);
    expect(paid.headers.get("X-AWall-Credits-Remaining")).toBe("9999");
  });

  it("keeps GET /v1/health free and never answers 402 on it", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, { db: await createTestDb() });
    for (let i = 0; i < 5; i += 1) {
      const res = await app.request("/v1/health", { headers: { "x-api-key": "health" } });
      expect(res.status).toBe(200);
    }
  });

  it("serves a free route even with a malformed PAYMENT-SIGNATURE", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, { db: await createTestDb() });
    const res = await app.request("/v1/health", {
      headers: { "x-api-key": "health-signed", "payment-signature": "e30=" },
    });
    expect(res.status).toBe(200);
  });
});
