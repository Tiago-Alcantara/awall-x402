/**
 * Read-only Horizon client for reconciling `exact` payments on-chain.
 *
 * The facilitator's `/verify` simulates the signed authorization, and a
 * signature whose transaction already confirmed fails that simulation: the
 * auth entries were consumed on-chain. Once a settle answer reports
 * `settlement_pending` with a transaction hash, the only honest check left is
 * Horizon itself — the transaction either landed or it did not.
 *
 * Like {@link FacilitatorClient}, every failure is a returned value, never a
 * thrown exception: the gateway turns a failed reconciliation into a 402 with
 * an `errorReason`, not into a 500.
 */

import { scValToNative, xdr } from "@stellar/stellar-sdk";

/** Default request timeout. Horizon lookups are read-only and fast. */
export const HORIZON_TIMEOUT_MS = 10_000;

/** Most operations a single Horizon page returns. */
const OPERATIONS_PAGE_LIMIT = 200;

/** Host function kind Horizon reports for a contract invocation. */
const INVOKE_CONTRACT = "HostFunctionTypeHostFunctionTypeInvokeContract";

/** One `transfer` call read from a confirmed transaction. */
export type ChainTransfer = {
  /** SEP-41 contract that was invoked (`C…`). */
  contract: string;
  /** Sender address (`G…`, `C…` or muxed `M…`). */
  from: string;
  /** Recipient address. */
  to: string;
  /** Atomic units moved, as an integer string. */
  amount: string;
};

/**
 * What Horizon knows about a transaction hash.
 *
 * `confirmed` means the transaction landed and carries the `transfer` calls it
 * made — the caller still has to match them against the offer's terms.
 * `failed` is terminal: the hash exists, the transaction can never pay.
 * `not_found` means the network has not seen the hash, so the payment may
 * still confirm later. `unavailable` says Horizon itself could not be read:
 * the caller must not conclude anything about the payment.
 */
export type ChainLookup =
  | { status: "confirmed"; transfers: ChainTransfer[] }
  | { status: "failed" }
  | { status: "not_found" }
  | { status: "unavailable"; message: string };

/**
 * The chain-lookup capability the gateway reconciles with. Injectable, so
 * tests answer without any Horizon at all.
 */
export type ChainReader = {
  /**
   * @param txHash - Transaction hash, hex-encoded.
   * @returns What the network says about the transaction.
   */
  lookup(txHash: string): Promise<ChainLookup>;
};

/** Construction options. `fetch` and `timeoutMs` are injectable for tests. */
export type HorizonChainReaderOptions = {
  /** Horizon base URL, for example `https://horizon-testnet.stellar.org`. */
  horizonUrl: string;
  /** Fetch implementation. Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch;
  /** Per-request timeout in milliseconds. Defaults to {@link HORIZON_TIMEOUT_MS}. */
  timeoutMs?: number;
};

/**
 * Horizon-backed {@link ChainReader}.
 *
 * Stateless and cheap to construct; hold one per configured Horizon.
 */
export class HorizonChainReader implements ChainReader {
  private readonly horizonUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  /**
   * @param options - Horizon URL plus the injectable `fetch` and timeout.
   */
  constructor(options: HorizonChainReaderOptions) {
    this.horizonUrl = options.horizonUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? HORIZON_TIMEOUT_MS;
  }

  /**
   * Read one transaction and the transfers its contract invocations made.
   *
   * A transaction without a successful flag is `failed`, because a submitted
   * transaction that did not succeed is final on Stellar. The transfers come
   * from the decoded `invokeHostFunction` parameters, so a payment reported as
   * confirmed still has to be matched against the offer's asset, destination
   * and amount before anything is credited.
   *
   * @param txHash - Transaction hash, hex-encoded.
   * @returns What the network says about the transaction.
   */
  async lookup(txHash: string): Promise<ChainLookup> {
    const path = `/transactions/${encodeURIComponent(txHash)}`;
    const transaction = await this.get(path);
    if (!transaction.ok) {
      if (transaction.notFound) return { status: "not_found" };
      return { status: "unavailable", message: transaction.message };
    }
    if (transaction.value["successful"] !== true) {
      return { status: "failed" };
    }

    const operations = await this.get(`${path}/operations?limit=${OPERATIONS_PAGE_LIMIT}`);
    if (!operations.ok) {
      return { status: "unavailable", message: operations.message };
    }
    const records = readRecords(operations.value);
    if (!records) {
      return { status: "unavailable", message: "/operations body has no records" };
    }

    const transfers: ChainTransfer[] = [];
    for (const record of records) {
      const transfer = readTransfer(record);
      if (transfer) transfers.push(transfer);
    }
    return { status: "confirmed", transfers };
  }

  /**
   * Perform one GET and return the JSON object body.
   *
   * @param path - Path under the Horizon URL, with leading slash.
   * @returns The parsed body, or why the call produced none.
   */
  private async get(
    path: string,
  ): Promise<
    { ok: true; value: Record<string, unknown> } | { ok: false; notFound: boolean; message: string }
  > {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.horizonUrl}${path}`, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
    } catch (error) {
      return { ok: false, notFound: false, message: describeError(error) };
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 404) {
      return { ok: false, notFound: true, message: "horizon answered 404" };
    }
    if (!response.ok) {
      return {
        ok: false,
        notFound: false,
        message: `horizon answered ${response.status}`,
      };
    }
    const text = await response.text().catch(() => "");
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return { ok: true, value: parsed as Record<string, unknown> };
      }
    } catch {
      // falls through to the malformed answer below
    }
    return { ok: false, notFound: false, message: "horizon body is not a JSON object" };
  }
}

/** The terms a transfer must satisfy to pay an offer. */
export type ExpectedTransfer = {
  /** SEP-41 contract the offer charges (`C…`). */
  asset: string;
  /** Account the offer charges to. */
  payTo: string;
  /** Atomic units the offer charges, as an integer string. */
  amount: string;
};

/**
 * Find the transfer that pays the terms, when one exists.
 *
 * The contract and the destination must match exactly; the amount may be
 * higher, because an overpayment still buys the pack. Money is compared as
 * `bigint`, never as `number`.
 *
 * @param transfers - Transfers a confirmed transaction made.
 * @param expected - Terms the stored offer and payment row recorded.
 * @returns The paying transfer, or `undefined`.
 */
export function findPayingTransfer(
  transfers: ChainTransfer[],
  expected: ExpectedTransfer,
): ChainTransfer | undefined {
  const minimum = BigInt(expected.amount);
  return transfers.find(
    (transfer) =>
      transfer.contract === expected.asset &&
      transfer.to === expected.payTo &&
      BigInt(transfer.amount) >= minimum,
  );
}

/**
 * Read `_embedded.records` from a Horizon collection body.
 *
 * @param body - Parsed operations response.
 * @returns The records array, or `undefined` when absent.
 */
function readRecords(body: Record<string, unknown>): unknown[] | undefined {
  const embedded = body["_embedded"];
  if (typeof embedded !== "object" || embedded === null) return undefined;
  const records = (embedded as Record<string, unknown>)["records"];
  return Array.isArray(records) ? records : undefined;
}

/**
 * Decode one `invokeHostFunction` operation into the transfer it performs.
 *
 * Horizon renders each parameter as the base64 XDR of the `ScVal` it
 * serializes. An `invokeContract` call carries the contract address first and
 * the function name second, so a SEP-41 `transfer` is exactly the
 * `{contract, "transfer", from, to, amount}` shape read here.
 *
 * @param record - One operations record.
 * @returns The transfer, or `null` when the operation is not one.
 */
function readTransfer(record: unknown): ChainTransfer | null {
  if (typeof record !== "object" || record === null) return null;
  const op = record as Record<string, unknown>;
  if (op["type"] !== "invoke_host_function" || op["function"] !== INVOKE_CONTRACT) {
    return null;
  }
  const parameters = op["parameters"];
  if (!Array.isArray(parameters) || parameters.length < 5) return null;
  try {
    const decoded = parameters.slice(0, 5).map((parameter) => readScVal(parameter));
    const [contract, fn, from, to, amount] = decoded;
    if (
      typeof contract !== "string" ||
      fn !== "transfer" ||
      typeof from !== "string" ||
      typeof to !== "string" ||
      typeof amount !== "bigint"
    ) {
      return null;
    }
    return { contract, from, to, amount: amount.toString() };
  } catch {
    // A parameter that does not decode is not a transfer we can trust.
    return null;
  }
}

/**
 * Decode the base64 XDR of one operation parameter.
 *
 * @param parameter - `{value, type}` entry from Horizon.
 * @returns The native value the `ScVal` carries.
 */
function readScVal(parameter: unknown): unknown {
  if (typeof parameter !== "object" || parameter === null) return undefined;
  const value = (parameter as Record<string, unknown>)["value"];
  if (typeof value !== "string") return undefined;
  return scValToNative(xdr.ScVal.fromXDR(value, "base64"));
}

/** Describe a thrown value without assuming it is an `Error`. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
