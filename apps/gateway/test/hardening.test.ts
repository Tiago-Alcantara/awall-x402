import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createConsoleUser,
  ensureIdentity,
  playgroundWallets,
  recordUsageEvent,
  usageEvents,
} from "@awall/ledger";
import { policySchema } from "@awall/policy";
import { FacilitatorClient, decodeHeader, encodeHeader } from "@awall/settlement";
import type { StellarTestnet } from "@awall/testnet";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth.js";
import { readConfig } from "../src/config.js";
import { runUsageRetention } from "../src/maintenance.js";
import { createTestDb } from "./db.js";

const baseEnv = {
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  AWALL_ADMIN_TOKEN: "admin-secret",
  AWALL_MAX_BODY_BYTES: "64",
  AWALL_BODY_READ_TIMEOUT_MS: "150",
} as NodeJS.ProcessEnv;

const config = readConfig(baseEnv);
const trusting = readConfig({ ...baseEnv, AWALL_TRUST_PROXY: "1" });

// argon2id is deliberately expensive: the session test hashes a password;
// see auth.test.ts for the same note.
vi.setConfig({ testTimeout: 30_000 });

/** A free POST route, so a body reaches the proxy instead of a 404. */
const echoPolicy = policySchema.parse({
  origin: "http://127.0.0.1:59999",
  free_tier: { window_seconds: 60, credits: 4, burst: 0 },
  pricing: {
    pack_credits: 10000,
    price_usdc: "0.50",
    price_xlm: "5.00",
    price_brl_cents: 290,
    max_multiplier: 3.0,
  },
  routes: [{ match: "POST /v1/echo", free: true }],
});

function stubOrigin(status: number): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ ok: status < 400 }), { status })),
  );
}

/** A body the server has to stream: no Content-Length, one chunk at a time. */
function streamRequest(
  url: string,
  chunks: Uint8Array[],
  perChunkMs: number[] = [],
): Request {
  let i = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (cancelled) return;
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      const wait = perChunkMs[i] ?? 0;
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      controller.enqueue(chunks[i] as Uint8Array);
      i += 1;
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Request(url, { method: "POST", body: stream, duplex: "half" });
}

const chunk = (text: string) => new TextEncoder().encode(text);

/** A client address the gateway believes, behind a trusted edge. */
function fromIp(ip: string): { "x-forwarded-for": string } {
  return { "x-forwarded-for": ip };
}

const ADMIN = { authorization: "Bearer admin-secret" };

/**
 * A fake Stellar testnet where every friendbot call lands: the account shows
 * up with a confirmed balance on the re-read, like Horizon answers after a
 * successful funding.
 */
function fundedTestnet(): StellarTestnet {
  const accounts = new Set<string>();
  return {
    loadBalances: async (address) =>
      accounts.has(address) ? [{ assetType: "native", balance: "10000.0000000" }] : undefined,
    fund: async (address) => {
      accounts.add(address);
    },
  };
}

function mintWallet(
  app: ReturnType<typeof createApp>,
  headers: Record<string, string>,
): Promise<Response> | Response {
  return app.request("/awall/playground/wallet", { method: "POST", headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bounded input reads", () => {
  it("refuses a chunked body over the limit without Content-Length", async () => {
    stubOrigin(200);
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    const res = await app.request(
      streamRequest("http://localhost/v1/echo", [chunk("x".repeat(64)), chunk("y")]),
    );
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toEqual({ error: "body_too_large" });
  });

  it("still answers 413 for a declared body over the limit", async () => {
    stubOrigin(200);
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    const res = await app.request("/v1/echo", {
      method: "POST",
      headers: { "content-length": "65" },
      body: "x".repeat(65),
    });
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toEqual({ error: "body_too_large" });
  });

  it("answers 408 when the body never finishes arriving", async () => {
    stubOrigin(200);
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    // One byte, then silence: the read has to die on its own deadline.
    const res = await app.request(
      streamRequest("http://localhost/v1/echo", [chunk("x"), chunk("y")], [0, 60_000]),
    );
    expect(res.status).toBe(408);
    await expect(res.json()).resolves.toEqual({ error: "body_read_timeout" });
  });

  it("answers 408 to a client that drips forever under the size limit", async () => {
    stubOrigin(200);
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    const res = await app.request(
      streamRequest(
        "http://localhost/v1/echo",
        [chunk("x"), chunk("y"), chunk("z"), chunk("w")],
        [0, 60, 60, 60],
      ),
    );
    expect(res.status).toBe(408);
    await expect(res.json()).resolves.toEqual({ error: "body_read_timeout" });
  });

  it("proxies a streamed body inside the limits", async () => {
    stubOrigin(200);
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    const res = await app.request(
      streamRequest("http://localhost/v1/echo", [chunk("hello "), chunk("body")], [0, 10]),
    );
    expect(res.status).toBe(200);
  });

  it("refuses an oversized body on a public control endpoint too", async () => {
    const app = createApp(config, echoPolicy, { db: await createTestDb() });
    const res = await app.request("/awall/usage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pad: "x".repeat(64) }),
    });
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toEqual({ error: "body_too_large" });
  });

  it("keeps refusals out of the log's reach for client-controlled values", async () => {
    stubOrigin(200);
    const marker = "SYNTHETIC-PII-MARKER";
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => lines.push(args.map(String).join(" ")));
    try {
      const app = createApp(config, echoPolicy, { db: await createTestDb() });
      const res = await app.request("/v1/echo?q=" + marker, {
        method: "POST",
        headers: { "x-api-key": marker, "content-length": "65" },
        body: "x".repeat(65),
      });
      expect(res.status).toBe(413);
      const refusal = lines.find((line) => line.includes('"request body refused"'));
      expect(refusal).toBeDefined();
      for (const line of lines) expect(line).not.toContain(marker);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("public checkout limits", () => {
  it("answers 429 on the offer status past the per-offer budget", async () => {
    const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
    const responses = await Promise.all(
      Array.from({ length: 70 }, () =>
        app.request("/awall/offers/ofr_poll", { headers: fromIp("203.0.113.10") }),
      ),
    );
    const statuses = responses.map((res) => res.status);
    // The offer does not exist: allowed calls answer 404, refused ones 429.
    expect(statuses.filter((status) => status === 404)).toHaveLength(60);
    expect(statuses.filter((status) => status === 429)).toHaveLength(10);
    const refused = responses.find((res) => res.status === 429);
    expect(refused?.headers.get("retry-after")).toBeTruthy();
    await expect(refused?.json()).resolves.toEqual({ error: "rate_limited" });
  });

  it("does not interrupt the poll a real checkout runs", async () => {
    const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
    // One status read every two seconds for a minute: the poll the checkout
    // page runs while a Pix charge is alive.
    for (let i = 0; i < 30; i += 1) {
      const res = await app.request("/awall/offers/ofr_polling", { headers: fromIp("203.0.113.11") });
      expect(res.status).toBe(404);
    }
  });

  it("keeps serving another client while one is limited", async () => {
    const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
    const blocked = fromIp("203.0.113.12");
    for (let i = 0; i < 60; i += 1) {
      await app.request("/awall/offers/ofr_hammered", { headers: blocked });
    }
    expect(
      (await app.request("/awall/offers/ofr_hammered", { headers: blocked })).status,
    ).toBe(429);
    // Another address, and another offer from the same address inside its
    // per-address ceiling, are still served.
    expect(
      (await app.request("/awall/offers/ofr_hammered", { headers: fromIp("203.0.113.13") })).status,
    ).toBe(404);
    expect((await app.request("/awall/offers/ofr_other", { headers: blocked })).status).toBe(404);
  });

  it("answers 429 on payment posts past the per-offer budget", async () => {
    const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
    const responses = await Promise.all(
      Array.from({ length: 15 }, () =>
        app.request("/awall/offers/ofr_paying/pay", { method: "POST", headers: fromIp("203.0.113.14") }),
      ),
    );
    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 404)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  });

  it("never draws the provider webhook from the checkout buckets", async () => {
    const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
    const headers = fromIp("203.0.113.15");
    for (let i = 0; i < 60; i += 1) {
      await app.request("/awall/offers/ofr_busy", { headers });
    }
    expect((await app.request("/awall/offers/ofr_busy", { headers })).status).toBe(429);
    // Same address, different route: the provider's own calls are not a poll.
    const webhook = await app.request("/awall/webhooks/abacatepay", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: "{}",
    });
    expect(webhook.status).not.toBe(429);
  });

  it("keeps client-supplied values out of the refusal log", async () => {
    const marker = "SYNTHETIC-PII-MARKER";
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => lines.push(args.map(String).join(" ")));
    try {
      const app = createApp(trusting, echoPolicy, { db: await createTestDb() });
      for (let i = 0; i < 70; i += 1) {
        await app.request(`/awall/offers/ofr_${marker}`, { headers: fromIp("203.0.113.16") });
      }
      expect(lines.some((line) => line.includes('"checkout request refused"'))).toBe(true);
      for (const line of lines) expect(line).not.toContain(marker);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("scheduled usage retention", () => {
  it("purges events past the seven-day retention with read-only control on", async () => {
    const db = await createTestDb();
    const identity = await ensureIdentity(db, {
      id: "idt_retention",
      kind: "fingerprint",
      fingerprint: "fp",
    });
    const stale = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    for (let i = 0; i < 3; i += 1) {
      await recordUsageEvent(db, {
        identityId: identity.id,
        method: "GET",
        route: "GET /v1/search",
        credits: 2,
        decision: "allow_free",
        requestHash: `old-${i}`,
        createdAt: stale,
      });
    }
    await recordUsageEvent(db, {
      identityId: identity.id,
      method: "GET",
      route: "GET /v1/search",
      credits: 2,
      decision: "allow_free",
      requestHash: "fresh",
    });

    // The flag locks the HTTP endpoint, and the internal task does not care:
    // it reuses the ledger operation directly, which is exactly the point.
    const readOnly = readConfig({ ...baseEnv, AWALL_READONLY_CONTROL: "1" });
    const deleted = await runUsageRetention(db, readOnly.usageRetentionMs);
    expect(deleted).toBe(3);
    expect(await db.select().from(usageEvents)).toHaveLength(1);

    const app = createApp(readOnly, echoPolicy, { db });
    const purge = await app.request("/awall/maintenance/purge", {
      method: "POST",
      headers: { authorization: "Bearer admin-secret" },
    });
    expect(purge.status).toBe(403);
    await expect(purge.json()).resolves.toEqual({ error: "control_plane_readonly" });
  });
});

describe("playground wallet limits under concurrency", () => {
  it("lets only the remaining daily slots through under parallel calls", async () => {
    const db = await createTestDb();
    // Ninety-nine wallets already minted today, recorded the way the route
    // records them, so exactly one slot of the instance cap is left.
    await db.insert(playgroundWallets).values(
      Array.from({ length: 99 }, (_, i) => ({
        publicKey: `G${String(i).padStart(55, "0")}`,
      })),
    );
    const app = createApp(trusting, echoPolicy, { db, testnet: fundedTestnet() });

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        mintWallet(app, { ...ADMIN, ...fromIp(`203.0.113.${40 + i}`) }),
      ),
    );
    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 429)).toHaveLength(9);
    expect(await db.select().from(playgroundWallets)).toHaveLength(100);
  });

  it("serves another client address while one is at the per-IP limit", async () => {
    const app = createApp(trusting, echoPolicy, {
      db: await createTestDb(),
      testnet: fundedTestnet(),
    });
    for (let i = 0; i < 5; i += 1) {
      expect((await mintWallet(app, { ...ADMIN, ...fromIp("203.0.113.50") })).status).toBe(200);
    }
    const refused = await mintWallet(app, { ...ADMIN, ...fromIp("203.0.113.50") });
    expect(refused.status).toBe(429);
    await expect(refused.json()).resolves.toEqual({ error: "rate_limited" });
    // A different client address the edge reported is not the limited one.
    expect((await mintWallet(app, { ...ADMIN, ...fromIp("203.0.113.51") })).status).toBe(200);
  });

  it("does not let a forged X-Forwarded-For escape the limit without a trusted edge", async () => {
    // No AWALL_TRUST_PROXY: every caller shares the socket address, so a
    // made-up header value changes nothing and the limit still binds.
    const app = createApp(config, echoPolicy, {
      db: await createTestDb(),
      testnet: fundedTestnet(),
    });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push(
        (await mintWallet(app, { ...ADMIN, ...fromIp(`198.51.100.${i}`) })).status,
      );
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(5);
    expect(statuses[5]).toBe(429);
  });
});

describe("playground wallet actor", () => {
  it("logs a derived actor for a bearer caller, funded or limited, never the header value", async () => {
    const marker = "SYNTHETIC-ACTOR-MARKER";
    const app = createApp(trusting, echoPolicy, {
      db: await createTestDb(),
      testnet: fundedTestnet(),
    });
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => lines.push(args.map(String).join(" ")));
    try {
      const headers = { ...ADMIN, ...fromIp("203.0.113.60"), "x-awall-actor": marker };
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push((await mintWallet(app, headers)).status);
      }
      expect(statuses[5]).toBe(429);

      // Both outcomes name the caller: the funded calls before the limit and
      // the refusal after it.
      for (const msg of ['"playground wallet funded"', '"playground wallet refused"']) {
        const matching = lines.filter((line) => line.includes(msg));
        expect(matching.length).toBeGreaterThan(0);
        for (const line of matching) {
          expect(line).not.toContain(marker);
          expect(line).toMatch(/"actor":"addr:[0-9a-f]{16}"/);
        }
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("logs a derived actor for a session, funded or limited, never the username", async () => {
    const db = await createTestDb();
    const password = "correct horse battery staple";
    // Not hex, so a digest never contains it by chance; short, so the login
    // body stays under the 64-byte limit this config sets.
    const username = "quinn";
    const created = await createConsoleUser(db, {
      username,
      passwordHash: await hashPassword(password),
    });
    if (!created.ok) throw new Error("setup failed: username taken");
    const app = createApp(trusting, echoPolicy, { db, testnet: fundedTestnet() });
    const login = await app.request("/awall/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get("set-cookie") ?? "").split(";", 1)[0] ?? "";

    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => lines.push(args.map(String).join(" ")));
    try {
      let last: Response | undefined;
      for (let i = 0; i < 11; i += 1) {
        // A fresh client address per call: the session limit, not the IP
        // one, is what runs out.
        last = await mintWallet(app, { cookie, ...fromIp(`203.0.113.${80 + i}`) });
      }
      expect(last?.status).toBe(429);

      for (const msg of ['"playground wallet funded"', '"playground wallet refused"']) {
        const matching = lines.filter((line) => line.includes(msg));
        expect(matching.length).toBeGreaterThan(0);
        for (const line of matching) {
          expect(line).not.toContain(username);
          expect(line).toMatch(/"actor":"user:[0-9a-f]{16}"/);
        }
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe("body read before settlement", () => {
  it("refuses an oversized body without touching the facilitator", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const app = createApp(config, chargedEchoPolicy, {
      db,
      facilitator: recordingFacilitator(calls),
    });
    stubOrigin(200);
    const { offerId, amount } = await exhaust(app, "fat-body-payer");

    const refused = await app.request("/v1/echo", {
      method: "POST",
      headers: {
        "x-api-key": "fat-body-payer",
        "payment-signature": signature(offerId, amount),
        "content-length": "65",
      },
      body: "x".repeat(65),
    });
    expect(refused.status).toBe(413);
    // Nothing was verified or settled: the client still holds the payment,
    // so the refusal carries no PAYMENT-RESPONSE receipt.
    expect(calls).toEqual([]);
    expect(refused.headers.get("PAYMENT-RESPONSE")).toBeNull();

    // The same signature still pays once the body is inside the limit.
    const paid = await app.request("/v1/echo", {
      method: "POST",
      headers: {
        "x-api-key": "fat-body-payer",
        "payment-signature": signature(offerId, amount),
      },
      body: "small",
    });
    expect(paid.status).toBe(200);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(calls).toEqual(["/verify", "/settle"]);
  });

  it("answers 408 on a stalled body without touching the facilitator", async () => {
    const db = await createTestDb();
    const calls: string[] = [];
    const app = createApp(config, chargedEchoPolicy, {
      db,
      facilitator: recordingFacilitator(calls),
    });
    stubOrigin(200);
    const { offerId, amount } = await exhaust(app, "slow-body-payer");

    const request = streamRequest(
      "http://localhost/v1/echo",
      [chunk("x"), chunk("y")],
      [0, 60_000],
    );
    request.headers.set("x-api-key", "slow-body-payer");
    request.headers.set("payment-signature", signature(offerId, amount));
    const refused = await app.request(request);
    expect(refused.status).toBe(408);
    await expect(refused.json()).resolves.toEqual({ error: "body_read_timeout" });
    expect(calls).toEqual([]);
    expect(refused.headers.get("PAYMENT-RESPONSE")).toBeNull();
  });
});

/** GET /v1/search to mint an offer, POST /v1/echo to spend it on a body. */
const chargedEchoPolicy = policySchema.parse({
  origin: "http://127.0.0.1:59999",
  free_tier: { window_seconds: 60, credits: 4, burst: 0 },
  pricing: {
    pack_credits: 10000,
    price_usdc: "0.50",
    price_xlm: "5.00",
    price_brl_cents: 290,
    max_multiplier: 3.0,
  },
  routes: [
    { match: "GET /v1/search", credits: 2 },
    { match: "POST /v1/echo", credits: 2 },
  ],
});

const TESTNET_ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

function recordingFacilitator(calls: string[]): FacilitatorClient {
  return new FacilitatorClient({
    baseUrl: "http://facilitator.test",
    fetch: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      const body = path.endsWith("/verify")
        ? { isValid: true, payer: "GBUYER" }
        : { success: true, transaction: "ab".repeat(32), network: "stellar:testnet", payer: "GBUYER" };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
}

function signature(offerId: string, amount: string): string {
  return encodeHeader({
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: "stellar:testnet",
      amount,
      asset: TESTNET_ASSET,
      payTo: config.payTo,
      maxTimeoutSeconds: 60,
      extra: { areFeesSponsored: true, packCredits: 10000, offerId },
    },
    payload: { transaction: "signed" },
  });
}

/** Spend the free quota of a key and return the offer the 402 names. */
async function exhaust(
  app: ReturnType<typeof createApp>,
  key: string,
): Promise<{ offerId: string; amount: string }> {
  const headers = { "x-api-key": key };
  for (let i = 0; i < 2; i += 1) await app.request("/v1/search", { headers });
  const res = await app.request("/v1/search", { headers });
  expect(res.status).toBe(402);
  const decoded = decodeHeader(res.headers.get("PAYMENT-REQUIRED") ?? "");
  if (!decoded.ok) throw new Error("no payment required");
  const accepts = decoded.value["accepts"] as {
    amount: string;
    extra: { offerId: string };
  }[];
  return { offerId: accepts[0]?.extra.offerId ?? "", amount: accepts[0]?.amount ?? "" };
}
