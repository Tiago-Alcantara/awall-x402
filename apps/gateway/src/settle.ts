import {
  getOffer,
  grantCredits,
  promotePendingPayment,
  type Database,
  type Offer,
} from "@awall/ledger";
import type { Policy } from "@awall/policy";
import {
  HEADER_PAYMENT_RESPONSE,
  decodePaymentPayload,
  encodeHeader,
  isKnownErrorReason,
  isReconcilableTransaction,
  revalidateAccepted,
  type ChainReader,
  type FacilitatorClient,
  type PaymentPayload,
  type SettlementResponse,
} from "@awall/settlement";
import { reconcilePendingPayments } from "./reconcile.js";
import { exactKindForAsset, exactRequirements } from "./x402.js";

export type SettleSuccess = {
  ok: true;
  offer: Offer;
  balance: bigint;
  response: SettlementResponse;
  /** Asset and amount that were actually settled (USDC or XLM). */
  paid: { amount: string; asset: string };
  /**
   * Whether this call moved credits onto the balance. A replayed signature
   * still serves the request, but the credit was confirmed already: `false`
   * here keeps the live feed from announcing the same payment twice.
   */
  credited: boolean;
};

export type SettleFailure = {
  ok: false;
  status: 402;
  error: string;
  errorReason: string;
  /**
   * Canonical id of the offer row the payload named, set only when that row
   * exists. Never the raw string the client sent: anything the wire publishes
   * must be a reference the gateway verified.
   */
  offerId?: string;
  response?: SettlementResponse;
};

/**
 * Verify and settle a `PAYMENT-SIGNATURE`, then credit the pack.
 *
 * The amount charged is the stored offer's. A client that rewrites `amount`
 * fails revalidation and is not billed. A facilitator that is down, answers
 * garbage, or returns `settlement_pending` never produces a credit and never
 * a 500: the caller turns the failure into a 402.
 *
 * The offer must belong to the identity making the request. Otherwise the
 * credits would land on another identity and this request would still be
 * refused, so the payer would pay for nothing. The mismatch is refused before
 * `/verify`, while the client still holds its money.
 *
 * @param db - Ledger connection.
 * @param facilitator - Facilitator client, or null when none is configured.
 * @param header - Raw `PAYMENT-SIGNATURE` header.
 * @param identityId - Identity of the request that carries the header.
 * @param policy - Policy in force. The paid asset has to be in its
 *   `payment.exact_assets` as well as in the offer's recorded set, so a pending
 *   offer stops accepting an asset the operator removed after issuing it.
 * @param chain - On-chain lookup for pending payments, or null when none is
 *   configured.
 * @returns The credited offer, or a 402 reason.
 */
export async function settlePayment(
  db: Database,
  facilitator: FacilitatorClient | null,
  header: string,
  identityId: string,
  policy: Policy,
  chain: ChainReader | null = null,
): Promise<SettleSuccess | SettleFailure> {
  const decoded = decodePaymentPayload(header);
  if (!decoded.ok) {
    return fail("invalid_payload", "invalid_payload");
  }
  const payload = decoded.value;
  if (payload.accepted.scheme !== "exact") {
    return fail(
      "pix_settles_via_webhook",
      "unsupported_scheme",
      receipt(payload.accepted.network, "unsupported_scheme"),
    );
  }

  const offerId = readOfferId(payload);
  if (!offerId) return fail("missing_offer", "invalid_payment_requirements");

  const offer = await getOffer(db, offerId);
  if (!offer) return fail("offer_not_found", "invalid_payment_requirements");
  if (offer.identityId !== identityId) {
    return fail(
      "offer_identity_mismatch",
      "invalid_payment_requirements",
      receipt(offer.network, "invalid_payment_requirements"),
      offer.id,
    );
  }

  // A settle that answered `settlement_pending` may have confirmed since. Its
  // signature can never pass `/verify` again — the auth entries were consumed
  // on-chain — so the transaction hash is reconciled against Horizon instead
  // of asking the facilitator once more. This runs ahead of the expiry and
  // asset checks: a confirmed transfer already took the client's money, so
  // the credit is owed whatever the offer state or the policy in force now.
  const reconciled = await reconcilePendingPayments(db, chain, offer);
  if (reconciled) {
    return {
      ok: true,
      offer,
      balance: reconciled.balanceAfter,
      response: reconciled.response,
      paid: { amount: reconciled.payment.amount, asset: reconciled.payment.asset },
      credited: reconciled.credited,
    };
  }

  if (offer.status === "expired") {
    return fail("offer_expired", "invalid_payment_requirements", undefined, offer.id);
  }

  // The asset must hold in both sets: the terms the offer recorded when it was
  // issued, and the policy in force now. A swap cannot revive an asset the
  // offer never announced, and a pending offer stops accepting an asset the
  // operator removed.
  const kind = exactKindForAsset(offer, payload.accepted.asset);
  if (
    kind === null ||
    !offer.exactAssets.includes(kind) ||
    !policy.payment.exact_assets.includes(kind)
  ) {
    return fail(
      "unsupported_asset",
      "invalid_payment_requirements",
      receipt(offer.network, "invalid_payment_requirements"),
      offer.id,
    );
  }
  const expected = exactRequirements(offer, kind);
  const revalidated = revalidateAccepted(payload.accepted, expected);
  if (!revalidated.ok) {
    return fail(
      `terms_diverged:${revalidated.field}`,
      revalidated.errorReason,
      receipt(expected.network, revalidated.errorReason),
      offer.id,
    );
  }

  if (!facilitator) {
    return fail("facilitator_unavailable", "unexpected_verify_error", receipt(expected.network, "unexpected_verify_error"), offer.id);
  }

  const verified = await facilitator.verify(payload, expected);
  if (!verified.ok) {
    return fail(
      `facilitator_${verified.failure.kind}`,
      "unexpected_verify_error",
      receipt(expected.network, "unexpected_verify_error"),
      offer.id,
    );
  }
  if (verified.value.status === "invalid") {
    // The facilitator's reason is free text: it may carry anything. The wire
    // only ever sees a code from the known catalogue; the raw body survives
    // nowhere else.
    const reason = isKnownErrorReason(verified.value.invalidReason)
      ? verified.value.invalidReason
      : "unexpected_verify_error";
    return fail(reason, reason, receipt(expected.network, reason), offer.id);
  }

  const settled = await facilitator.settle(payload, expected);
  if (!settled.ok) {
    return fail(
      `facilitator_${settled.failure.kind}`,
      "unexpected_settle_error",
      receipt(expected.network, "unexpected_settle_error"),
      offer.id,
    );
  }

  if (settled.value.network !== expected.network) {
    // The client rejects this already; the check stands again here because
    // every branch below records a payment on `offer.network` keyed by the
    // receipt's `transaction`. A receipt from another network would turn a
    // hash nobody can reconcile on the offer's network into the idempotency
    // key of a "settled" payment there.
    return fail(
      "network_mismatch",
      "unexpected_settle_error",
      receipt(expected.network, "unexpected_settle_error"),
      offer.id,
    );
  }

  if (settled.value.status === "pending") {
    if (settled.value.reconcilable) {
      await grantCredits(db, {
        identityId: offer.identityId,
        offerId: offer.id,
        credits: offer.packCredits,
        payment: {
          rail: "exact",
          amount: expected.amount,
          asset: expected.asset,
          network: offer.network,
          idempotencyKey: settled.value.transaction,
          txHash: settled.value.transaction,
          payer: settled.value.payer ?? null,
          settleResponse: settled.value.response,
          status: "pending",
          errorReason: "settlement_pending",
        },
      });
    }
    return fail("settlement_pending", "settlement_pending", settled.value.response, offer.id);
  }

  if (settled.value.status === "failed") {
    // Same filter as the verify stage: the recorded reason and the wire one
    // are codes, while the raw facilitator body stays in `settleResponse`.
    const reason = isKnownErrorReason(settled.value.errorReason)
      ? settled.value.errorReason
      : "unexpected_settle_error";
    // Namespaced: a terminal failure must not take the transaction hash, or a
    // later settle of the same hash would collide with it and never credit.
    const key = `failed:${settled.value.transaction || offer.id}:${reason}`;
    await grantCredits(db, {
      identityId: offer.identityId,
      offerId: offer.id,
      credits: offer.packCredits,
      payment: {
        rail: "exact",
        amount: expected.amount,
        asset: expected.asset,
        network: offer.network,
        idempotencyKey: key,
        txHash: settled.value.transaction || null,
        payer: settled.value.payer ?? null,
        settleResponse: settled.value.response,
        status: "failed",
        errorReason: reason,
      },
    });
    return fail(reason, reason, settled.value.response, offer.id);
  }

  if (!isReconcilableTransaction(settled.value.network, settled.value.transaction)) {
    // The parser enforces this already; the check stands again here because
    // `transaction` becomes the payment's idempotency key (`tx_hash`). A
    // value the network cannot reconcile must not mint a payment row nor
    // reach the feed, and the sanitized receipt keeps the facilitator's
    // string out of PAYMENT-RESPONSE too.
    return fail(
      "unreconcilable_transaction",
      "unexpected_settle_error",
      receipt(expected.network, "unexpected_settle_error"),
      offer.id,
    );
  }

  const pending = await promotePendingPayment(db, {
    idempotencyKey: settled.value.transaction,
    offerId: offer.id,
    payer: settled.value.payer ?? null,
    settleResponse: settled.value.response,
  });
  if (!pending.ok && pending.reason === "offer_mismatch") {
    // The transaction was first presented against another offer. Crediting the
    // pending row is correct — crediting it while announcing this payload's
    // offer is not — so the divergence is refused and the row stays
    // reconcilable by the offer it belongs to.
    return fail(
      "offer_mismatch",
      "invalid_payment_requirements",
      receipt(offer.network, "invalid_payment_requirements"),
      offer.id,
    );
  }
  const paid = { amount: expected.amount, asset: expected.asset };
  if (pending.ok) {
    return {
      ok: true,
      offer,
      balance: pending.balanceAfter,
      response: settled.value.response,
      paid,
      credited: pending.credited,
    };
  }

  const granted = await grantCredits(db, {
    identityId: offer.identityId,
    offerId: offer.id,
    credits: offer.packCredits,
    payment: {
      rail: "exact",
      amount: expected.amount,
      asset: expected.asset,
      network: offer.network,
      idempotencyKey: settled.value.transaction,
      txHash: settled.value.transaction,
      payer: settled.value.payer ?? null,
      settleResponse: settled.value.response,
      status: "settled",
    },
  });
  return {
    ok: true,
    offer,
    balance: granted.balanceAfter,
    response: settled.value.response,
    paid,
    credited: granted.credited,
  };
}

/** Header value for a settlement receipt. */
export function paymentResponseHeader(response: SettlementResponse | undefined): string | undefined {
  if (!response) return undefined;
  return encodeHeader(response);
}

export { HEADER_PAYMENT_RESPONSE };

/**
 * Offer the payload says it pays for.
 *
 * @param payload - Decoded `PAYMENT-SIGNATURE`.
 * @returns The offer id, or `undefined` when the payload names none.
 */
export function readOfferId(payload: PaymentPayload): string | undefined {
  const id = payload.accepted.extra["offerId"];
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function receipt(network: string, errorReason: string): SettlementResponse {
  return {
    success: false,
    transaction: "",
    network: network as `${string}:${string}`,
    errorReason,
  };
}

function fail(
  error: string,
  errorReason: string,
  response?: SettlementResponse,
  offerId?: string,
): SettleFailure {
  return {
    ok: false,
    status: 402,
    error,
    errorReason,
    ...(offerId ? { offerId } : {}),
    ...(response ? { response } : {}),
  };
}
