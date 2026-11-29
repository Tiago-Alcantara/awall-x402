/**
 * USDC-specific testnet preparation, on top of the shared account helpers.
 *
 * The USDC of Stellar testnet is a Stellar Asset Contract wrapping a classic
 * asset, so holding it needs a classic trustline to the issuer. A missing
 * trustline is the quietest way for the paid flow to fail, which is why this
 * module exists and why it reports the trustline explicitly.
 */
import {
  fundAccount,
  xlmBalance,
  type StellarTestnet,
  type TestnetBalance,
  type UsdcTrustline,
} from "@awall/testnet";

/** What the setup found and did for one account. */
export type AccountReport = {
  /** Human label, e.g. `"payer"`. */
  label: string;
  address: string;
  /** XLM balance as a decimal string. */
  xlm: string;
  /** USDC balance, or `"0"` when there is no trustline yet. */
  usdc: string;
  hasTrustline: boolean;
  /** Whether this run created the account. */
  created: boolean;
  /** Whether this run added the trustline. */
  trustlineAdded: boolean;
};

/** Balances of interest, extracted from a Horizon account. */
export type BalanceSummary = {
  xlm: string;
  usdc: string;
  hasTrustline: boolean;
};

/**
 * Pick the XLM and USDC balances out of an account's balance lines.
 *
 * @param balances - Balance lines as reported by Horizon.
 * @param issuer - Classic issuer of the USDC asset.
 * @returns The XLM balance, the USDC balance and whether the trustline exists.
 */
export function summarizeBalances(
  balances: TestnetBalance[],
  issuer: string,
): BalanceSummary {
  const usdc = balances.find(
    balance => balance.assetCode === "USDC" && balance.assetIssuer === issuer,
  );
  return {
    xlm: xlmBalance(balances),
    usdc: typeof usdc?.balance === "string" ? usdc.balance : "0",
    hasTrustline: usdc !== undefined,
  };
}

/**
 * Bring one account to the state the paid flow needs: funded, with a USDC
 * trustline, and reported.
 *
 * @param network - Injected network operations, with the trustline capability.
 * @param account - Which account to prepare.
 * @param account.label - Human label for the report.
 * @param account.address - Public key of the account.
 * @param account.secret - Secret key, used only to sign the trustline.
 * @param account.issuer - Classic USDC issuer on this network.
 * @returns What was found and what this run changed.
 * @throws When the account is still missing after funding it.
 */
export async function prepareAccount(
  network: StellarTestnet & UsdcTrustline,
  account: { label: string; address: string; secret: string; issuer: string },
): Promise<AccountReport> {
  const funded = await fundAccount(network, account.address);

  let summary = summarizeBalances(funded.balances, account.issuer);
  let trustlineAdded = false;

  if (!summary.hasTrustline) {
    await network.addTrustline(account.secret);
    const reloaded = await network.loadBalances(account.address);
    if (reloaded === undefined) {
      throw new Error(`${account.address} disappeared while adding the trustline`);
    }
    summary = summarizeBalances(reloaded, account.issuer);
    trustlineAdded = true;
  }

  return {
    label: account.label,
    address: account.address,
    xlm: summary.xlm,
    usdc: summary.usdc,
    hasTrustline: summary.hasTrustline,
    created: funded.created,
    trustlineAdded,
  };
}
