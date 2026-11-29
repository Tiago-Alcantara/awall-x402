import { Keypair } from "@stellar/stellar-sdk";
import { fundAccount } from "./account.js";
import { confirmedXlmBalance } from "./balances.js";
import type { StellarTestnet } from "./types.js";

/**
 * A fresh Stellar keypair.
 *
 * The secret is the one sensitive value this package ever produces. It is
 * handed to the caller once, for the single response that delivers it, and is
 * never stored, logged or put in an error by this package.
 */
export type WalletKeypair = {
  /** Public key, `G…`. Safe to persist and to log. */
  address: string;
  /** Secret key, `S…`. Return once, then forget. */
  secret: string;
};

/** Generate a new keypair. Local work only: no network, no account yet. */
export function generateKeypair(): WalletKeypair {
  const keypair = Keypair.random();
  return { address: keypair.publicKey(), secret: keypair.secret() };
}

/** A wallet confirmed funded on the network. */
export type ProvisionedWallet = {
  address: string;
  /** Confirmed XLM balance, as Horizon reports it. Never presumed. */
  xlm: string;
};

export type ProvisionWalletResult =
  | { ok: true; wallet: ProvisionedWallet }
  | {
      ok: false;
      /** Account whose funding failed. Public key, safe to log. */
      address: string;
      /**
       * `funding_failed`: friendbot or Horizon errored, or the account stayed
       * missing. `balance_unconfirmed`: the account exists but no positive
       * XLM balance could be read back and validated.
       */
      reason: "funding_failed" | "balance_unconfirmed";
    };

/**
 * Bring a freshly generated account to a confirmed, funded state.
 *
 * Friendbot creates and funds the account; the balance is then read back from
 * the network, because a success the caller pays for cannot be presumed from
 * the faucet having answered. Failure is a return value, not an exception, so
 * the caller turns it into a domain error of its own.
 *
 * @param network - Injected network operations.
 * @param keys - Keypair to fund. A new one is generated when omitted.
 * @returns The funded wallet with its confirmed balance, or why it failed.
 */
export async function provisionWallet(
  network: StellarTestnet,
  keys: WalletKeypair = generateKeypair(),
): Promise<ProvisionWalletResult> {
  let funded;
  try {
    funded = await fundAccount(network, keys.address);
  } catch {
    return { ok: false, address: keys.address, reason: "funding_failed" };
  }
  const xlm = confirmedXlmBalance(funded.balances);
  if (xlm === undefined) {
    return { ok: false, address: keys.address, reason: "balance_unconfirmed" };
  }
  return { ok: true, wallet: { address: keys.address, xlm } };
}
