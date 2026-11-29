import {
  failPendingPayment,
  findPendingPaymentsForOffer,
  markOfferPaidLate,
  promotePendingPayment,
  type Database,
  type Offer,
  type Payment,
} from "@awall/ledger";
import {
  findPayingTransfer,
  isReconcilableTransaction,
  isStellarNetwork,
  type ChainReader,
  type ChainTransfer,
  type SettlementResponse,
} from "@awall/settlement";
import { log } from "./log.js";

/** A pending payment that turned out to be confirmed on-chain. */
export type ReconciledPayment = {
  /** The ledger row that was promoted. */
  payment: Payment;
  /** The on-chain transfer that pays it. */
  transfer: ChainTransfer;
  /** Balance after the grant. */
  balanceAfter: bigint;
  /**
   * Whether this call moved credits onto the balance. A racing resubmission
   * or poll still reads the confirmation, but the grant was written already:
   * `false` here keeps the live feed from announcing the same payment twice.
   */
  credited: boolean;
  /** Receipt returned to the client and kept for audit. */
  response: SettlementResponse;
};

/**
 * Credit an offer whose earlier settle left a `pending` payment that has
 * since confirmed on-chain.
 *
 * A signature resubmitted after `settlement_pending` can never pass the
 * facilitator again — `/verify` simulates the authorization, and the consumed
 * auth entries fail simulation — so the facilitator is not asked at all.
 * Horizon is the source of truth: the transaction is read by hash, and the
 * payment is promoted only when the chain shows a confirmed `transfer` that
 * matches the contract, the destination and the amount the payment row
 * recorded at settle time. Nothing the client sent decides any of the three.
 *
 * Promotion is keyed by the transaction hash (`idempotency_key` UNIQUE), so
 * racing resubmissions and repeated polls credit once at most. A `canceled`
 * offer is never reconciled: the operator closed it deliberately.
 *
 * @param db - Ledger connection.
 * @param chain - Horizon lookup, or null when none is configured.
 * @param offer - Offer the resubmission or the poll names.
 * @returns The promoted payment, or `null` when nothing confirmed yet.
 */
export async function reconcilePendingPayments(
  db: Database,
  chain: ChainReader | null,
  offer: Offer,
): Promise<ReconciledPayment | null> {
  if (!chain || offer.status === "canceled" || !isStellarNetwork(offer.network)) {
    return null;
  }
  const pending = await findPendingPaymentsForOffer(db, offer.id);
  for (const payment of pending) {
    const txHash = payment.txHash;
    if (
      !txHash ||
      !isReconcilableTransaction(payment.network as `${string}:${string}`, txHash)
    ) {
      continue;
    }
    const lookup = await chain.lookup(txHash);
    if (lookup.status === "failed") {
      // Terminal on Stellar: the hash exists and the transaction failed, so it
      // can never pay. Marking it failed stops later polls from re-reading
      // Horizon for a hash that is already final.
      await failPendingPayment(db, {
        idempotencyKey: payment.idempotencyKey,
        errorReason: "settle_exact_stellar_transaction_failed",
      });
      continue;
    }
    if (lookup.status !== "confirmed") continue;
    const transfer = findPayingTransfer(lookup.transfers, {
      asset: payment.asset,
      payTo: offer.payTo,
      amount: payment.amount,
    });
    if (!transfer) continue;

    const response: SettlementResponse = {
      success: true,
      transaction: txHash,
      network: offer.network as `${string}:${string}`,
      payer: transfer.from,
      extra: { reconciledOnChain: true },
    };
    const promoted = await promotePendingPayment(db, {
      idempotencyKey: payment.idempotencyKey,
      // Rows come from `findPendingPaymentsForOffer` already, and the guard
      // writes the invariant down again: a pending row only promotes for the
      // offer it was presented against.
      offerId: offer.id,
      payer: transfer.from,
      settleResponse: response,
    });
    if (!promoted.ok) {
      log({ msg: "pending payment vanished at promotion", offerId: offer.id, txHash });
      continue;
    }
    if (promoted.credited) {
      log({ msg: "pending payment confirmed on-chain", offerId: offer.id, txHash });
      // The promotion only moves a `pending` offer. A payment made in time
      // that confirmed after the deadline is still owed the `paid` mark, the
      // same late-credit grace the Pix rail applies.
      if (offer.status !== "pending") await markOfferPaidLate(db, offer.id);
    }
    return {
      payment,
      transfer,
      balanceAfter: promoted.balanceAfter,
      credited: promoted.credited,
      response,
    };
  }
  return null;
}
