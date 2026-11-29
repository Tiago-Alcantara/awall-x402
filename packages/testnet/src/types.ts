/** One balance line of a classic account. */
export type TestnetBalance = {
  /** `"native"` for XLM, `credit_alphanum4`/`credit_alphanum12` otherwise. */
  assetType: string;
  assetCode?: string;
  assetIssuer?: string;
  /**
   * Balance as a decimal string, as Horizon reports it. Typed `unknown`
   * because the value crosses an HTTP boundary: a number, a sign or malformed
   * text arrives here before anyone validates it, and callers that act on the
   * amount must check it themselves.
   */
  balance: unknown;
};

/** The network operations an XLM testnet setup needs. */
export type StellarTestnet = {
  /**
   * @param address - Account to read.
   * @returns Its balances, or `undefined` when the account does not exist.
   */
  loadBalances(address: string): Promise<TestnetBalance[] | undefined>;
  /**
   * Create and fund the account with testnet XLM (friendbot).
   *
   * @param address - Account to fund.
   */
  fund(address: string): Promise<void>;
};

/**
 * The extra capability a network needs for the USDC-specific preparation:
 * opening the trustline the agent and the payee require to hold USDC.
 */
export type UsdcTrustline = {
  /**
   * Submit a `changeTrust` operation for USDC, signed by the account itself.
   *
   * @param secret - Secret key of the account.
   */
  addTrustline(secret: string): Promise<void>;
};
