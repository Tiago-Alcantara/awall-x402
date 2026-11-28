import { and, eq, inArray, lte } from "drizzle-orm";
import type { Database } from "./db.js";
import { newOfferId } from "./ids.js";
import { offers, type Offer } from "./schema.js";

/** An offer lives for 15 minutes. */
export const OFFER_TTL_MS = 15 * 60 * 1000;

export type OfferStatus = "pending" | "paid" | "expired" | "canceled";
export type Rail = "exact" | "pix";
/** Stellar asset codes an `exact` rail may accept, by symbol. */
export type ExactAssetKind = "usdc" | "xlm";

export type CreateOfferInput = {
  identityId: string;
  /** Credits the payment buys. */
  packCredits: number;
  /** Atomic units of USDC with 7 decimals, as an integer string. */
  priceUsdcAtomic: string;
  /** Atomic units of XLM with 7 decimals, as an integer string. */
  priceXlmAtomic: string;
  priceBrlCents: number;
  /** Abuse multiplier applied to the base price. */
  multiplier: number;
  /** CAIP-2, e.g. `stellar:testnet`. */
  network: string;
  /** USDC SEP-41 contract (`C…`). */
  asset: string;
  /** Native XLM Stellar Asset Contract (`C…`). */
  xlmAsset: string;
  /** Receiving wallet, or `merchant` on the Pix rail. */
  payTo: string;
  rails: Rail[];
  /**
   * Stellar asset codes the `exact` rail announces and accepts, from the
   * policy's `payment.exact_assets`. Defaults to both, which is what offers
   * issued before the column existed announced.
   */
  exactAssets?: ExactAssetKind[];
  pixChargeId?: string | null;
  /** Pix copy-and-paste code. */
  pixBrCode?: string | null;
  /** Defaults to now + `OFFER_TTL_MS`. */
  expiresAt?: Date;
  /** Clock override, for tests. */
  now?: Date;
};

/**
 * Store the terms issued in a 402.
 *
 * The charged amount is read back from this row when the client returns with a
 * `PAYMENT-SIGNATURE`: nothing from the client decides the value.
 *
 * @param db - Connection or open transaction.
 * @param input - Terms to store.
 * @returns The stored offer, with its `ofr_` id.
 */
export async function createOffer(db: Database, input: CreateOfferInput): Promise<Offer> {
  const now = input.now ?? new Date();
  const [row] = await db
    .insert(offers)
    .values({
      id: newOfferId(),
      identityId: input.identityId,
      packCredits: input.packCredits,
      priceUsdcAtomic: input.priceUsdcAtomic,
      priceXlmAtomic: input.priceXlmAtomic,
      priceBrlCents: input.priceBrlCents,
      multiplier: input.multiplier,
      network: input.network,
      asset: input.asset,
      xlmAsset: input.xlmAsset,
      payTo: input.payTo,
      rails: input.rails,
      exactAssets: input.exactAssets ?? ["usdc", "xlm"],
      pixChargeId: input.pixChargeId ?? null,
      pixBrCode: input.pixBrCode ?? null,
      status: "pending",
      expiresAt: input.expiresAt ?? new Date(now.getTime() + OFFER_TTL_MS),
      createdAt: now,
    })
    .returning();
  if (!row) throw new Error("offers insert returned no row");
  return row;
}

/**
 * Read an offer, expiring it first when its deadline has passed.
 *
 * Expiry is decided here, on the server, never by trusting the
 * `maxTimeoutSeconds` the client sends back.
 *
 * @param db - Connection or open transaction.
 * @param id - Offer id.
 * @param now - Clock override, for tests.
 * @returns The offer, or `null` when unknown.
 */
export async function getOffer(
  db: Database,
  id: string,
  now: Date = new Date(),
): Promise<Offer | null> {
  await db
    .update(offers)
    .set({ status: "expired" })
    .where(and(eq(offers.id, id), eq(offers.status, "pending"), lte(offers.expiresAt, now)));
  const [row] = await db.select().from(offers).where(eq(offers.id, id));
  return row ?? null;
}

export type MarkOfferPaidResult =
  | { ok: true; offer: Offer }
  | { ok: false; reason: "unknown_offer"; offer: null }
  | { ok: false; reason: "not_pending"; offer: Offer };

/**
 * Move a pending offer to `paid`.
 *
 * Only a `pending` offer moves, so a replayed webhook cannot revive an expired
 * or canceled one. `grantCredits` already does this inside its own transaction;
 * this function is for the Pix flow, which confirms the charge separately.
 *
 * @param db - Connection or open transaction.
 * @param id - Offer id.
 * @returns The paid offer, or why it did not move.
 */
/**
 * Store the Pix charge created for an offer.
 *
 * @param db - Connection or open transaction.
 * @param id - Offer id.
 * @param charge - Provider charge id and the copy-and-paste code.
 * @returns The updated offer, or `null` when the offer does not exist.
 */
export async function attachPixCharge(
  db: Database,
  id: string,
  charge: { pixChargeId: string; pixBrCode: string | null },
): Promise<Offer | null> {
  const [row] = await db
    .update(offers)
    .set({ pixChargeId: charge.pixChargeId, pixBrCode: charge.pixBrCode })
    .where(eq(offers.id, id))
    .returning();
  return row ?? null;
}

/**
 * Find the offer a Pix charge belongs to.
 *
 * @param db - Connection or open transaction.
 * @param pixChargeId - Provider charge id.
 * @returns The offer, or `null`.
 */
export async function findOfferByPixCharge(
  db: Database,
  pixChargeId: string,
): Promise<Offer | null> {
  const [row] = await db.select().from(offers).where(eq(offers.pixChargeId, pixChargeId));
  return row ?? null;
}

/**
 * Expire or cancel a pending offer.
 *
 * @param db - Connection or open transaction.
 * @param id - Offer id.
 * @param status - Terminal status to apply.
 * @returns The updated offer, or `null` when it was not pending.
 */
/**
 * Mark an offer paid after its deadline.
 *
 * The 15-minute window stops new authorizations; it does not undo money that
 * arrived. When the Pix provider confirms a charge whose offer the server has
 * already expired, the offer is still the one that was paid. A `canceled` offer
 * is left alone.
 *
 * @param db - Connection or open transaction.
 * @param id - Offer id.
 * @returns The paid offer, or `null` when there was nothing to move.
 */
export async function markOfferPaidLate(db: Database, id: string): Promise<Offer | null> {
  const [row] = await db
    .update(offers)
    .set({ status: "paid" })
    .where(and(eq(offers.id, id), inArray(offers.status, ["pending", "expired"])))
    .returning();
  return row ?? null;
}

export async function closeOffer(
  db: Database,
  id: string,
  status: "expired" | "canceled",
): Promise<Offer | null> {
  const [row] = await db
    .update(offers)
    .set({ status })
    .where(and(eq(offers.id, id), eq(offers.status, "pending")))
    .returning();
  return row ?? null;
}

export async function markOfferPaid(db: Database, id: string): Promise<MarkOfferPaidResult> {
  const [updated] = await db
    .update(offers)
    .set({ status: "paid" })
    .where(and(eq(offers.id, id), eq(offers.status, "pending")))
    .returning();
  if (updated) return { ok: true, offer: updated };
  const [existing] = await db.select().from(offers).where(eq(offers.id, id));
  if (!existing) return { ok: false, reason: "unknown_offer", offer: null };
  return { ok: false, reason: "not_pending", offer: existing };
}
