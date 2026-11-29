import { afterEach, describe, expect, it, vi } from "vitest";
import { policySchema } from "@awall/policy";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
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
