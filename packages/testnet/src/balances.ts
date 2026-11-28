import type { TestnetBalance } from "./types.js";

/**
 * Pick the XLM balance out of an account's balance lines.
 *
 * @param balances - Balance lines as reported by Horizon.
 * @returns The XLM balance as a decimal string, `"0"` when there is none.
 */
export function xlmBalance(balances: TestnetBalance[]): string {
  return balances.find(balance => balance.assetType === "native")?.balance ?? "0";
}

/**
 * @param balance - Balance as a decimal string.
 * @returns Whether the balance is zero.
 */
export function isZero(balance: string): boolean {
  return /^0(\.0*)?$/.test(balance.trim());
}
