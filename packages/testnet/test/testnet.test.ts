import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  createHorizonTestnet,
  fundAccount,
  generateKeypair,
  isZero,
  provisionWallet,
  xlmBalance,
  type StellarTestnet,
  type TestnetBalance,
} from "../src/index.js";

const ADDRESS = Keypair.random().publicKey();
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const NATIVE: TestnetBalance = { assetType: "native", balance: "10000.0000000" };

/**
 * A fake testnet whose state changes as the setup acts on it.
 *
 * @param state - Initial state of the account.
 * @param state.exists - Whether the account already exists.
 * @returns The fake network and a log of the calls it received.
 */
function fakeTestnet(state: { exists: boolean }): {
  network: StellarTestnet;
  calls: string[];
} {
  const calls: string[] = [];
  let { exists } = state;

  return {
    calls,
    network: {
      loadBalances: async address => {
        calls.push(`load ${address}`);
        if (!exists) return undefined;
        return [NATIVE];
      },
      fund: async address => {
        calls.push(`fund ${address}`);
        exists = true;
      },
    },
  };
}

describe("xlmBalance", () => {
  it("reads the native balance line", () => {
    expect(xlmBalance([NATIVE])).toBe("10000.0000000");
  });

  it("reports zero when no native line is there", () => {
    expect(xlmBalance([])).toBe("0");
  });
});

describe("fundAccount", () => {
  it("funds the account when it does not exist yet", async () => {
    const { network, calls } = fakeTestnet({ exists: false });

    const account = await fundAccount(network, ADDRESS);

    expect(calls).toEqual([`load ${ADDRESS}`, `fund ${ADDRESS}`, `load ${ADDRESS}`]);
    expect(account.created).toBe(true);
    expect(xlmBalance(account.balances)).toBe("10000.0000000");
  });

  it("only reads the balance of an account that already exists", async () => {
    const { network, calls } = fakeTestnet({ exists: true });

    const account = await fundAccount(network, ADDRESS);

    expect(calls).toEqual([`load ${ADDRESS}`]);
    expect(account.created).toBe(false);
    expect(xlmBalance(account.balances)).toBe("10000.0000000");
  });

  it("fails loudly when friendbot leaves no account behind", async () => {
    const network: StellarTestnet = {
      loadBalances: async () => undefined,
      fund: async () => {},
    };

    await expect(fundAccount(network, ADDRESS)).rejects.toThrow(/still missing/);
  });
});

describe("isZero", () => {
  it("recognizes the balances Horizon reports as empty", () => {
    expect(isZero("0")).toBe(true);
    expect(isZero("0.0000000")).toBe(true);
    expect(isZero("0.0000001")).toBe(false);
    expect(isZero("100.0000000")).toBe(false);
  });
});

describe("generateKeypair", () => {
  it("produces a valid Stellar keypair", () => {
    const keys = generateKeypair();
    expect(keys.address).toMatch(/^G[A-Z2-7]{55}$/);
    expect(keys.secret).toMatch(/^S[A-Z2-7]{55}$/);
    expect(Keypair.fromSecret(keys.secret).publicKey()).toBe(keys.address);
  });
});

describe("provisionWallet", () => {
  it("funds a fresh keypair and confirms the XLM balance", async () => {
    const calls: string[] = [];
    const network: StellarTestnet = {
      loadBalances: async address => {
        calls.push(`load ${address}`);
        return calls.filter(call => call.startsWith("fund")).length > 0 ? [NATIVE] : undefined;
      },
      fund: async address => {
        calls.push(`fund ${address}`);
      },
    };

    const result = await provisionWallet(network);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.wallet.xlm).toBe("10000.0000000");
    expect(calls).toEqual([
      `load ${result.wallet.address}`,
      `fund ${result.wallet.address}`,
      `load ${result.wallet.address}`,
    ]);
  });

  it("reports funding_failed when friendbot refuses", async () => {
    const keys = generateKeypair();
    const network: StellarTestnet = {
      loadBalances: async () => undefined,
      fund: async () => {
        throw new Error("friendbot refused to fund the account: 429");
      },
    };

    const result = await provisionWallet(network, keys);

    expect(result).toEqual({ ok: false, address: keys.address, reason: "funding_failed" });
    expect(JSON.stringify(result)).not.toContain(keys.secret);
  });

  it("reports balance_unconfirmed when no positive XLM balance reads back", async () => {
    const keys = generateKeypair();
    const network: StellarTestnet = {
      loadBalances: async () => [{ assetType: "native", balance: "0.0000000" }],
      fund: async () => {},
    };

    const result = await provisionWallet(network, keys);

    expect(result).toEqual({ ok: false, address: keys.address, reason: "balance_unconfirmed" });
  });
});

describe("createHorizonTestnet", () => {
  const endpoints = {
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
  };

  it("builds the XLM-only adapter without a USDC issuer", () => {
    const network = createHorizonTestnet(endpoints);

    expect(network.loadBalances).toBeTypeOf("function");
    expect(network.fund).toBeTypeOf("function");
    expect("addTrustline" in network).toBe(false);
  });

  it("composes the USDC trustline capability when the issuer is set", () => {
    const network = createHorizonTestnet({ ...endpoints, usdcIssuer: ISSUER });

    expect(network.loadBalances).toBeTypeOf("function");
    expect(network.fund).toBeTypeOf("function");
    expect(network.addTrustline).toBeTypeOf("function");
  });
});
