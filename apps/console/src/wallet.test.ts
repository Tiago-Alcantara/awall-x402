import { describe, expect, it, vi } from "vitest";
import { createPlaygroundWallet } from "./api";
import {
  PLAYGROUND_WALLET_STORAGE_KEY,
  balanceLookupErrorMessage,
  clearPublicWallet,
  fetchTestnetXlmBalance,
  isStellarPublicAddress,
  loadPublicWallet,
  savePublicWallet,
  stellarExpertAccountUrl,
  walletGenerationErrorMessage,
  type StoredPublicWallet,
} from "./wallet";

const PUBLIC_ADDRESS = "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO";
const SECRET_KEY = "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    dump: () => store,
  };
}

describe("console playground wallet helpers", () => {
  it("persists only the public address and last XLM reading, never a secret", () => {
    const storage = memoryStorage();
    const record: StoredPublicWallet & { secret?: string } = {
      network: "stellar:testnet",
      address: PUBLIC_ADDRESS,
      lastKnownXlm: "10000.0000000",
      lastCheckedAt: "2026-11-28T12:00:00.000Z",
      createdAt: "2026-11-28T12:00:00.000Z",
      secret: SECRET_KEY,
    };

    savePublicWallet(storage, record);

    const raw = storage.getItem(PLAYGROUND_WALLET_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain(SECRET_KEY);
    expect(raw).not.toContain("secret");

    const loaded = loadPublicWallet(storage);
    expect(loaded).toEqual({
      network: "stellar:testnet",
      address: PUBLIC_ADDRESS,
      lastKnownXlm: "10000.0000000",
      lastCheckedAt: "2026-11-28T12:00:00.000Z",
      createdAt: "2026-11-28T12:00:00.000Z",
    });

    clearPublicWallet(storage);
    expect(loadPublicWallet(storage)).toBeNull();
  });

  it("scrubs storage if a secret field or non-public address is ever present", () => {
    const storage = memoryStorage();
    storage.setItem(
      PLAYGROUND_WALLET_STORAGE_KEY,
      JSON.stringify({
        network: "stellar:testnet",
        address: PUBLIC_ADDRESS,
        lastKnownXlm: "10000.0000000",
        lastCheckedAt: "2026-11-28T12:00:00.000Z",
        createdAt: "2026-11-28T12:00:00.000Z",
        secret: SECRET_KEY,
      }),
    );
    expect(loadPublicWallet(storage)).toBeNull();
    expect(storage.getItem(PLAYGROUND_WALLET_STORAGE_KEY)).toBeNull();

    expect(isStellarPublicAddress(PUBLIC_ADDRESS)).toBe(true);
    expect(isStellarPublicAddress(SECRET_KEY)).toBe(false);
  });

  it("reads only the native XLM balance from Horizon and surfaces retryable errors", async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          balances: [
            { asset_type: "credit_alphanum4", asset_code: "USDC", balance: "50.0000000" },
            { asset_type: "native", balance: "9994.9999900" },
          ],
        }),
        { status: 200 },
      ),
    );
    const ok = await fetchTestnetXlmBalance(PUBLIC_ADDRESS, { fetchFn: okFetch });
    expect(ok).toMatchObject({ ok: true, xlm: "9994.9999900" });

    const notFoundFetch = vi.fn(async () => new Response("{}", { status: 404 }));
    const missing = await fetchTestnetXlmBalance(PUBLIC_ADDRESS, { fetchFn: notFoundFetch });
    expect(missing).toEqual({ ok: false, kind: "not_found", status: 404 });
    if (!missing.ok) {
      expect(balanceLookupErrorMessage(missing)).toContain("Consultar saldo novamente");
    }

    const downFetch = vi.fn(async () => {
      throw new Error("network down");
    });
    const down = await fetchTestnetXlmBalance(PUBLIC_ADDRESS, { fetchFn: downFetch });
    expect(down).toEqual({ ok: false, kind: "network_error" });
    if (!down.ok) {
      expect(balanceLookupErrorMessage(down)).toContain("Consultar saldo novamente");
    }
  });

  it("builds the stellar.expert account link", () => {
    expect(stellarExpertAccountUrl("stellar:testnet", PUBLIC_ADDRESS)).toBe(
      `https://stellar.expert/explorer/testnet/account/${PUBLIC_ADDRESS}`,
    );
    expect(stellarExpertAccountUrl("stellar:pubnet", PUBLIC_ADDRESS)).toBe(
      `https://stellar.expert/explorer/public/account/${PUBLIC_ADDRESS}`,
    );
  });

  it("maps POST /awall/playground/wallet responses and retry guidance", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            network: "stellar:testnet",
            address: PUBLIC_ADDRESS,
            secret: SECRET_KEY,
            xlm: "10000.0000000",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "not_testnet" }), { status: 409 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "funding_unavailable" }), { status: 503 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "funding_unconfirmed" }), { status: 502 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "rate_limited" }), {
          status: 429,
          headers: { "Retry-After": "90" },
        }),
      );

    vi.stubGlobal("fetch", fetchMock);
    try {
      const created = await createPlaygroundWallet();
      expect(created).toEqual({
        ok: true,
        wallet: {
          network: "stellar:testnet",
          address: PUBLIC_ADDRESS,
          secret: SECRET_KEY,
          xlm: "10000.0000000",
        },
      });

      const notTestnet = await createPlaygroundWallet();
      expect(notTestnet).toEqual({ ok: false, kind: "not_testnet", status: 409 });

      const unavailable = await createPlaygroundWallet();
      expect(unavailable).toEqual({ ok: false, kind: "funding_unavailable", status: 503 });
      if (!unavailable.ok) {
        expect(walletGenerationErrorMessage(unavailable)).toContain("Friendbot");
        expect(walletGenerationErrorMessage(unavailable)).toContain("tentar novamente");
      }

      const unconfirmed = await createPlaygroundWallet();
      expect(unconfirmed).toEqual({ ok: false, kind: "funding_unconfirmed", status: 502 });
      if (!unconfirmed.ok) {
        expect(walletGenerationErrorMessage(unconfirmed)).toContain("saldo XLM");
        expect(walletGenerationErrorMessage(unconfirmed)).toContain("tentar novamente");
      }

      const limited = await createPlaygroundWallet();
      expect(limited).toEqual({
        ok: false,
        kind: "rate_limited",
        status: 429,
        retryAfterSeconds: 90,
      });
      if (!limited.ok) {
        expect(walletGenerationErrorMessage(limited)).toContain("2 min");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
