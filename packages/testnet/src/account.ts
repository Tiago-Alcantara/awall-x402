import type { StellarTestnet, TestnetBalance } from "./types.js";

/** What funding one account found and did. */
export type FundedAccount = {
  /** Balance lines of the account after this call. */
  balances: TestnetBalance[];
  /** Whether this call created the account through the faucet. */
  created: boolean;
};

/**
 * Bring one account to the state an XLM-only flow needs: it exists and holds
 * testnet XLM. Friendbot pays for the creation, so the caller only reads the
 * balance afterwards.
 *
 * @param network - Injected network operations.
 * @param address - Public key of the account to fund.
 * @returns The account's balances and whether this call created it.
 * @throws When the account is still missing after funding it.
 */
export async function fundAccount(
  network: StellarTestnet,
  address: string,
): Promise<FundedAccount> {
  let balances = await network.loadBalances(address);
  if (balances !== undefined) return { balances, created: false };

  await network.fund(address);
  balances = await network.loadBalances(address);
  if (balances === undefined) {
    throw new Error(`${address} is still missing after friendbot funded it`);
  }
  return { balances, created: true };
}
