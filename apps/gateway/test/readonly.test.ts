import { describe, expect, it, vi } from "vitest";
import { createConsoleUser, type Database } from "@awall/ledger";
import { policySchema } from "@awall/policy";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { hashPassword } from "../src/auth.js";
import { createTestDb } from "./db.js";

const baseEnv = {
  AWALL_PORT: "8402",
  STELLAR_PAY_TO: "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  AWALL_ADMIN_TOKEN: "admin-secret",
  AWALL_CONSOLE_ORIGIN: "http://localhost:4179",
} as NodeJS.ProcessEnv;

const config = readConfig(baseEnv);
const readOnlyConfig = readConfig({ ...baseEnv, AWALL_READONLY_CONTROL: "1" });

const ADMIN = { authorization: "Bearer admin-secret" } as const;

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

// argon2id is memory-hard on purpose; the session tests hash a login.
vi.setConfig({ testTimeout: 30_000 });

const PASSWORD = "correct horse battery staple";
const storedHash = hashPassword(PASSWORD);

async function seedUser(db: Database, username = "ada"): Promise<void> {
  const created = await createConsoleUser(db, { username, passwordHash: await storedHash });
  if (!created.ok) throw new Error("setup failed: username taken");
}

/** Sign in and return the cookie header to replay. */
async function signedInCookie(app: ReturnType<typeof createApp>): Promise<string> {
  const login = await app.request("/awall/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "ada", password: PASSWORD }),
  });
  expect(login.status).toBe(200);
  const setCookie = login.headers.get("set-cookie");
  expect(setCookie).not.toBeNull();
  return (setCookie ?? "").split(";", 1)[0] ?? "";
}

/** A body that would fail policy validation - when validation runs at all. */
const INVALID_POLICY_BODY = JSON.stringify({ not: "a policy" });

function putPolicy(app: ReturnType<typeof createApp>, headers: Record<string, string>, body: string) {
  return app.request("/awall/policy", {
    method: "PUT",
    headers: { ...headers, "content-type": "application/json" },
    body,
  });
}

describe("read-only control plane", () => {
  it("refuses the administrative writes with session and bearer, before reading the body", async () => {
    const db = await createTestDb();
    await seedUser(db);
    const app = createApp(readOnlyConfig, policy, { db });
    const cookie = await signedInCookie(app);

    const credentials: Record<string, string>[] = [{ cookie }, { ...ADMIN }];
    for (const headers of credentials) {
      // A valid JSON body and an invalid one get the same answer: the flag is
      // checked before validation, so the 403 does not reveal whether the
      // body would have parsed.
      for (const body of [JSON.stringify(policy), INVALID_POLICY_BODY]) {
        const refused = await putPolicy(app, headers, body);
        expect(refused.status).toBe(403);
        expect(await refused.json()).toEqual({ error: "control_plane_readonly" });
      }
      const purge = await app.request("/awall/maintenance/purge", {
        method: "POST",
        headers,
      });
      expect(purge.status).toBe(403);
      expect(await purge.json()).toEqual({ error: "control_plane_readonly" });
    }

    // And nothing was written: no new policy version, no purge audit entry.
    const audit = await app.request("/awall/audit", { headers: { cookie } });
    const rows = (await audit.json()) as { audit: unknown[] };
    expect(rows.audit).toHaveLength(0);
  });

  it("keeps reads, login, logout and the stream ticket working", async () => {
    const db = await createTestDb();
    await seedUser(db);
    const app = createApp(readOnlyConfig, policy, { db });

    // Unauthenticated stays 401, writes included: the flag is not a back door.
    const anonymous = await app.request("/awall/stats/summary");
    expect(anonymous.status).toBe(401);
    const anonymousWrite = await app.request("/awall/maintenance/purge", { method: "POST" });
    expect(anonymousWrite.status).toBe(401);

    const cookie = await signedInCookie(app);

    for (const read of ["/awall/stats/summary", "/awall/policy", "/awall/identities"]) {
      const response = await app.request(read, { headers: { cookie } });
      expect(response.status).toBe(200);
    }

    const me = await app.request("/awall/auth/me", { headers: { cookie } });
    expect(await me.json()).toMatchObject({ auth: "session", readOnlyControl: true });

    const ticket = await app.request("/awall/stats/stream-ticket", {
      method: "POST",
      headers: { cookie },
    });
    expect(ticket.status).toBe(200);

    const logout = await app.request("/awall/auth/logout", {
      method: "POST",
      headers: { cookie },
    });
    expect(logout.status).toBe(200);
  });

  it("changes nothing when the flag is off", async () => {
    const db = await createTestDb();
    await seedUser(db);
    const app = createApp(config, policy, { db });
    const cookie = await signedInCookie(app);

    const me = await app.request("/awall/auth/me", { headers: { cookie } });
    expect(await me.json()).toMatchObject({ auth: "session", readOnlyControl: false });

    // The invalid body reaches validation, as it always did.
    const invalid = await putPolicy(app, { cookie }, INVALID_POLICY_BODY);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: "invalid_policy" });

    const valid = await putPolicy(app, { cookie }, JSON.stringify(policy));
    expect(valid.status).toBe(200);

    const purge = await app.request("/awall/maintenance/purge", {
      method: "POST",
      headers: { cookie },
    });
    expect(purge.status).toBe(200);
  });
});
