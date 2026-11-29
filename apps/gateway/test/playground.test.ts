import { afterEach, describe, expect, it, vi } from "vitest";
import { getBalance } from "@awall/ledger";
import { loadPolicy, policySchema } from "@awall/policy";
import { FacilitatorClient, decodeHeader, encodeHeader } from "@awall/settlement";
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
