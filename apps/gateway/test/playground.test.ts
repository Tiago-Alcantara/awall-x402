import { afterEach, describe, expect, it, vi } from "vitest";
import { getBalance, playgroundWallets } from "@awall/ledger";
import { loadPolicy, policySchema } from "@awall/policy";
import { FacilitatorClient, decodeHeader, encodeHeader } from "@awall/settlement";
import type { StellarTestnet } from "@awall/testnet";
import { createApp } from "../src/app.js";
import { readConfig, withDeploymentOrigin } from "../src/config.js";
import { createTestDb } from "./db.js";

const config = readConfig({
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  AWALL_ADMIN_TOKEN: "admin-secret",
} as NodeJS.ProcessEnv);
const policy = loadPolicy(new URL("../../../awall.playground.yaml", import.meta.url).pathname);

/** The playground shape with a different `exact_assets`, for policy-swap tests. */
function policyWith(exactAssets: string[], freeCredits = 1) {
  return {
    origin: "http://127.0.0.1:59999",
    free_tier: { window_seconds: 60, credits: freeCredits, burst: 0 },
    payment: { exact_assets: exactAssets },
    pricing: {
      pack_credits: 10000,
      price_usdc: "0.50",
      price_xlm: "5.00",
      price_brl_cents: 290,
      max_multiplier: 3.0,
    },
    routes: [{ match: "GET /v1/search", credits: 1 }],
  };
}

const ADMIN = { authorization: "Bearer admin-secret", "content-type": "application/json" };

async function putPolicy(app: ReturnType<typeof createApp>, body: unknown): Promise<Response> {
  return app.request("/awall/policy", { method: "PUT", headers: ADMIN, body: JSON.stringify(body) });
}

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
          : { success: true, transaction: "ef".repeat(32), network: "stellar:testnet", payer: "GBUYER" },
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

describe("asset revalidation against the policy in force", () => {
  it("stops settling an asset the operator removed after the offer was issued", async () => {
    stubOrigin(200);
    const db = await createTestDb();
    const calls: string[] = [];
    // Issued under a policy that announces both assets, like the normal one.
    const app = await createApp(config, policySchema.parse(policyWith(["usdc", "xlm"], 1)), {
      db,
      facilitator: facilitator((path) => {
        calls.push(path);
        return { isValid: true };
      }),
    });
    const { res, accepts } = await exhaust(app, "pre-swap");
    const identityId = res.headers.get("X-AWall-Identity") ?? "";
    const offerId = accepts[0]?.extra.offerId ?? "";
    expect(accepts.map((entry) => entry.asset)).toContain(USDC);

    // The operator restricts the policy to XLM while the offer is pending.
    expect((await putPolicy(app, policyWith(["xlm"]))).status).toBe(200);

    const signed = signature(offerId, "5000000", USDC);
    const viaProxy = await app.request("/v1/search", {
      headers: { "x-api-key": "pre-swap", "payment-signature": signed },
    });
    expect(viaProxy.status).toBe(402);
    await expect(viaProxy.json()).resolves.toMatchObject({
      errorReason: "invalid_payment_requirements",
    });

    const viaCheckout = await app.request(`/awall/offers/${offerId}/pay`, {
      method: "POST",
      headers: { "payment-signature": signed },
    });
    expect(viaCheckout.status).toBe(402);

    expect(calls).toEqual([]);
    expect(await getBalance(db, identityId)).toBe(0n);
  });

  it("reports where the policy in force came from", async () => {
    // Booted from a persisted override: the indicator must say so, or an
    // operator checking GET /awall/policy would trust the file instead.
    const overridden = await createApp(config, policy, {
      db: await createTestDb(),
      policySource: "override",
    });
    const stored = (await (
      await overridden.request("/awall/policy", { headers: ADMIN })
    ).json()) as { source: string };
    expect(stored.source).toBe("override");

    const app = await createApp(config, policy, { db: await createTestDb() });
    const fromYaml = (await (
      await app.request("/awall/policy", { headers: ADMIN })
    ).json()) as { source: string };
    expect(fromYaml.source).toBe("yaml");

    expect((await putPolicy(app, policyWith(["xlm"]))).status).toBe(200);
    const applied = (await (
      await app.request("/awall/policy", { headers: ADMIN })
    ).json()) as { source: string };
    expect(applied.source).toBe("override");
  });

  it("does not revive an asset a pending offer never announced", async () => {
    stubOrigin(200);
    const calls: string[] = [];
    const app = await createApp(config, policy, {
      db: await createTestDb(),
      facilitator: facilitator((path) => {
        calls.push(path);
        return { isValid: true };
      }),
    });
    const { accepts } = await exhaust(app, "post-swap");
    const offerId = accepts[0]?.extra.offerId ?? "";

    // Widening the policy cannot widen the terms the offer recorded.
    expect((await putPolicy(app, policyWith(["usdc", "xlm"]))).status).toBe(200);

    const paid = await app.request(`/awall/offers/${offerId}/pay`, {
      method: "POST",
      headers: { "payment-signature": signature(offerId, "5000000", USDC) },
    });
    expect(paid.status).toBe(402);
    expect(calls).toEqual([]);
  });
});

describe("reapplying the playground file in a deployment", () => {
  // The compose stack reaches the protected API by its service name, while the
  // file names the laptop port. Reapplying the file used to swap one for the
  // other and turn every proxied request into 502 origin_unreachable.
  const deployed = readConfig({
    AWALL_PORT: "8402",
    STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
    AWALL_ADMIN_TOKEN: "admin-secret",
    AWALL_ORIGIN: "http://origin:8787",
  } as NodeJS.ProcessEnv);

  function recordOrigin(): string[] {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        urls.push(input instanceof Request ? input.url : String(input));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );
    return urls;
  }

  it("keeps AWALL_ORIGIN in force after a PUT of the file as JSON", async () => {
    const urls = recordOrigin();
    expect(policy.origin).toBe("http://localhost:8787");
    const app = await createApp(deployed, withDeploymentOrigin(policy, deployed), {
      db: await createTestDb(),
    });
    await exhaust(app, "before-reapply");

    const put = await putPolicy(app, policy);
    expect(put.status).toBe(200);
    const applied = (await put.json()) as { policy: { origin: string }; originPinned: boolean };
    expect(applied.policy.origin).toBe("http://origin:8787");
    expect(applied.originPinned).toBe(true);

    const current = (await (await app.request("/awall/policy", { headers: ADMIN })).json()) as {
      source: string;
      policy: { origin: string; payment: { exact_assets: string[] }; free_tier: { credits: number } };
      versions: { content: { origin: string } }[];
    };
    expect(current.source).toBe("override");
    expect(current.policy.origin).toBe("http://origin:8787");
    expect(current.policy.payment.exact_assets).toEqual(["xlm"]);
    expect(current.policy.free_tier.credits).toBe(1);

    const { res } = await exhaust(app, "after-reapply");
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((url) => url.startsWith("http://origin:8787/"))).toBe(true);
  });

  it("takes the origin from the document when AWALL_ORIGIN is empty", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, { db: await createTestDb() });
    const put = await putPolicy(app, { ...policy, origin: "http://127.0.0.1:59998" });
    expect(put.status).toBe(200);
    const applied = (await put.json()) as { policy: { origin: string }; originPinned: boolean };
    expect(applied.policy.origin).toBe("http://127.0.0.1:59998");
    expect(applied.originPinned).toBe(false);
  });

  it("stores the version exactly as sent and fills the defaults only in force", async () => {
    stubOrigin(200);
    const app = await createApp(config, policy, { db: await createTestDb() });
    // The route carries no `free` or `metered`, like the converted YAML file.
    const sent = policyWith(["xlm"]);
    expect((await putPolicy(app, sent)).status).toBe(200);
    const current = (await (await app.request("/awall/policy", { headers: ADMIN })).json()) as {
      policy: { routes: Record<string, unknown>[] };
      versions: { content: unknown }[];
    };
    expect(current.versions[0]?.content).toEqual(sent);
    expect(current.policy.routes[0]).toMatchObject({ free: false, metered: false });
  });

  it("logs the origin's host and port, never its path or query", async () => {
    stubOrigin(200);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    try {
      const app = await createApp(config, policy, { db: await createTestDb() });
      const marker = "SYNTHETIC-SECRET-MARKER";
      const put = await putPolicy(app, {
        ...policyWith(["xlm"]),
        origin: `http://user:${marker}@127.0.0.1:59998/base?token=${marker}`,
      });
      expect(put.status).toBe(200);
      const applied = lines.find((line) => line.includes('"policy applied"'));
      expect(applied).toBeDefined();
      expect(lines.some((line) => line.includes(marker))).toBe(false);
      expect(JSON.parse(applied ?? "{}")).toMatchObject({ originHost: "127.0.0.1:59998", originPinned: false });
    } finally {
      spy.mockRestore();
    }
  });
});

const pubnetConfig = readConfig({
  AWALL_PORT: "8402",
  STELLAR_NETWORK: "stellar:pubnet",
  STELLAR_ASSET: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  X402_FACILITATOR_URL: "https://facilitator.example",
  AWALL_ADMIN_TOKEN: "admin-secret",
} as NodeJS.ProcessEnv);

type TestnetMode = "fund" | "zero" | "negative" | "garbage" | "numeric" | "reload-fails";

/**
 * A fake Stellar testnet that behaves like Horizon plus friendbot.
 *
 * @param mode - `fund` makes the faucet throw, `reload-fails` makes the
 * re-read after funding throw, and the other modes leave the funded account
 * with a balance Horizon should never report.
 * @returns The fake network and a log of the calls it received.
 */
function fakeTestnet(mode?: TestnetMode): { network: StellarTestnet; calls: string[] } {
  const calls: string[] = [];
  const accounts = new Set<string>();
  return {
    calls,
    network: {
      loadBalances: async (address) => {
        calls.push(`load ${address}`);
        if (!accounts.has(address)) return undefined;
        if (mode === "reload-fails") throw new Error("horizon 503");
        const balance =
          mode === "zero"
            ? "0.0000000"
            : mode === "negative"
              ? "-2.0000000"
              : mode === "garbage"
                ? "not-a-number"
                : mode === "numeric"
                  ? 10000
                  : "10000.0000000";
        return [{ assetType: "native", balance }];
      },
      fund: async (address) => {
        calls.push(`fund ${address}`);
        if (mode === "fund") throw new Error("friendbot refused to fund the account: 500");
        accounts.add(address);
      },
    },
  };
}

async function mintWallet(
  app: ReturnType<typeof createApp>,
  headers: Record<string, string> = ADMIN,
): Promise<Response> {
  return app.request("/awall/playground/wallet", { method: "POST", headers });
}

describe("playground wallet", () => {
  it("answers without control-plane authentication", async () => {
    const { network } = fakeTestnet();
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

    // Public on purpose: an evaluating agent mints its own wallet. The caps
    // inside the route, not the auth middleware, hold the faucet.
    const response = await app.request("/awall/playground/wallet", { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ network: "stellar:testnet" });
  });

  it("refuses outside stellar:testnet without generating a keypair", async () => {
    const { network, calls } = fakeTestnet();
    const db = await createTestDb();
    const app = createApp(pubnetConfig, policy, { db, testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "not_testnet" });
    // No account was touched on the network and nothing was recorded.
    expect(calls).toEqual([]);
    expect(await db.select().from(playgroundWallets)).toEqual([]);
  });

  it("returns the address, the confirmed balance and the secret, once", async () => {
    const { network } = fakeTestnet();
    const db = await createTestDb();
    const app = createApp(config, policy, { db, testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Record<string, string>;
    expect(body.network).toBe("stellar:testnet");
    expect(body.address).toMatch(/^G[A-Z2-7]{55}$/);
    expect(body.secret).toMatch(/^S[A-Z2-7]{55}$/);
    expect(body.xlm).toBe("10000.0000000");

    // Persisted: public key and creation instant. The secret is nowhere.
    const rows = await db.select().from(playgroundWallets);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.publicKey).toBe(body.address);
    expect(JSON.stringify(rows)).not.toContain(body.secret as string);
  });

  it("keeps the secret out of every log line the call produces", async () => {
    const { network } = fakeTestnet();
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => lines.push(args.map(String).join(" ")));
    try {
      const response = await mintWallet(app);
      const body = (await response.json()) as { secret: string };
      expect(response.status).toBe(200);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line).not.toContain(body.secret);
    } finally {
      spy.mockRestore();
    }
  });

  it("answers 429 once the per-IP limit is spent, under concurrent calls", async () => {
    const { network } = fakeTestnet();
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

    const responses = await Promise.all(Array.from({ length: 22 }, () => mintWallet(app)));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect(statuses.filter((status) => status === 429)).toHaveLength(2);
    const refused = responses.find((response) => response.status === 429);
    expect(refused?.headers.get("retry-after")).toBeTruthy();
    expect(await refused?.json()).toEqual({ error: "rate_limited" });
  });

  it("answers 429 once the per-session limit is spent", async () => {
    const trusting = readConfig({
      AWALL_PORT: "8402",
      STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
      AWALL_ADMIN_TOKEN: "admin-secret",
      AWALL_TRUST_PROXY: "1",
    } as NodeJS.ProcessEnv);
    const { network } = fakeTestnet();
    const app = createApp(trusting, policy, { db: await createTestDb(), testnet: network });

    let last: Response | undefined;
    for (let i = 0; i < 31; i += 1) {
      // A fresh address each call: the bearer scope, not the IP, is charged.
      last = await mintWallet(app, {
        authorization: ADMIN.authorization,
        "x-forwarded-for": `203.0.113.${i}`,
      });
    }
    expect(last?.status).toBe(429);
    expect(await last?.json()).toEqual({ error: "rate_limited" });
  });

  it("gives anonymous callers a bucket of their own, larger than a session's", async () => {
    const trusting = readConfig({
      AWALL_PORT: "8402",
      STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
      AWALL_ADMIN_TOKEN: "admin-secret",
      AWALL_TRUST_PROXY: "1",
    } as NodeJS.ProcessEnv);
    const { network } = fakeTestnet();
    const app = createApp(trusting, policy, { db: await createTestDb(), testnet: network });

    // Spend the admin token's bucket first: it must not touch the agents'.
    for (let i = 0; i < 30; i += 1) {
      const response = await mintWallet(app, {
        authorization: ADMIN.authorization,
        "x-forwarded-for": `198.51.100.${i}`,
      });
      expect(response.status).toBe(200);
    }

    const statuses: number[] = [];
    for (let i = 0; i < 51; i += 1) {
      // A fresh address each call, no credentials: only the anonymous bucket is charged.
      const response = await mintWallet(app, { "x-forwarded-for": `203.0.113.${i}` });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 50).every((status) => status === 200)).toBe(true);
    expect(statuses[50]).toBe(429);
  });

  it("answers 429 once the instance daily cap is spent", async () => {
    const { network } = fakeTestnet();
    const db = await createTestDb();
    // One hundred wallets already minted today, recorded the way the route
    // records them.
    await db.insert(playgroundWallets).values(
      Array.from({ length: 100 }, (_, i) => ({
        publicKey: `G${String(i).padStart(55, "0")}`,
      })),
    );
    const app = createApp(config, policy, { db, testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "rate_limited" });
  });

  it("turns a friendbot outage into a domain error, never a presumed balance", async () => {
    const { network } = fakeTestnet("fund");
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "funding_unavailable" });
  });

  it("refuses a balance it could not confirm on the network", async () => {
    const { network } = fakeTestnet("zero");
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "funding_unconfirmed" });
  });

  it("refuses a funded account whose balance is not a positive decimal", async () => {
    for (const mode of ["negative", "garbage", "numeric"] as const) {
      const { network } = fakeTestnet(mode);
      const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

      const response = await mintWallet(app);
      // Never 200 with a presumed or malformed balance, never a generic 500.
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "funding_unconfirmed" });
    }
  });

  it("reports funding_unconfirmed when the re-read fails after friendbot funded", async () => {
    const { network, calls } = fakeTestnet("reload-fails");
    const app = createApp(config, policy, { db: await createTestDb(), testnet: network });

    const response = await mintWallet(app);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "funding_unconfirmed" });
    // The faucet ran: this is not funding_unavailable.
    expect(calls.some((call) => call.startsWith("fund"))).toBe(true);
  });
});
