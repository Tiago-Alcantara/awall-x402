import type { TestnetBalance } from "./types.js";

/**
 * A decimal amount as Horizon writes it: ASCII digits, at most one decimal
 * point. Sign, exponent and separators are rejected outright.
 */
const DECIMAL = /^\d+(\.\d+)?$/;

/**
 * Pick the XLM balance out of an account's balance lines.
 *
 * @param balances - Balance lines as reported by Horizon.
 * @returns The XLM balance as a decimal string, `"0"` when there is none.
 */
export function xlmBalance(balances: TestnetBalance[]): string {
  const balance = balances.find(balance => balance.assetType === "native")?.balance;
  return typeof balance === "string" ? balance : "0";
}

/**
 * Whether the value is a well-formed positive decimal amount.
 *
 * The decision stays on the text: money is never a float, so a string like
 * `"0.00000001"` past Float64 precision still counts as positive and a
 * numeric JSON value does not slip in. A positive decimal is digits, at most
 * one decimal point and at least one non-zero digit.
 *
 * @param value - Raw balance value, straight off the wire.
 * @returns Whether `value` is a decimal string strictly greater than zero.
 */
export function isPositiveDecimal(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return DECIMAL.test(text) && /[1-9]/.test(text);
}

/**
 * The XLM balance, kept only when it reads back as a positive decimal.
 *
 * @param balances - Balance lines as reported by Horizon.
 * @returns The confirmed balance, or `undefined` when the value is missing,
 *   malformed or not positive.
 */
export function confirmedXlmBalance(balances: TestnetBalance[]): string | undefined {
  const balance = balances.find(balance => balance.assetType === "native")?.balance;
  if (typeof balance !== "string") return undefined;
  const xlm = balance.trim();
  return isPositiveDecimal(xlm) ? xlm : undefined;
}

/**
 * @param balance - Balance as a decimal string.
 * @returns Whether the balance is zero.
 */
export function isZero(balance: string): boolean {
  return /^0(\.0*)?$/.test(balance.trim());
}
