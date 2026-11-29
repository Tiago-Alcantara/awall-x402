/** Scheme identifiers, fixed by `specs/scheme_pix.md`. */
export const PIX_SCHEME = "pix";
export const PIX_NETWORK = "pix:bcb";
export const PIX_ASSET = "BRL";
export const PIX_ASSET_TRANSFER_METHOD = "pixCharge";
export const PIX_PAYMENT_FLOW = "upfront";
export const PIX_PAY_TO = "merchant";

/**
 * The spec says `maxTimeoutSeconds` SHOULD be at least 300, and AbacatePay
 * rejects `expiresIn` below 300 seconds. Same floor on both sides.
 */
export const MIN_MAX_TIMEOUT_SECONDS = 300;

/** Default advertised window: 15 minutes, as in the spec example. */
export const DEFAULT_MAX_TIMEOUT_SECONDS = 900;

/** AbacatePay rejects charges below R$ 1,00. */
export const MIN_AMOUNT_CENTS = 100n;

/**
 * Shape of an AbacatePay v2 charge id: `pix_char_` followed by letters and
 * digits. The id becomes the payment's idempotency key (`pix:<chargeId>`) and
 * is published on the live feed, so anything else the provider might return —
 * free text, an e-mail, a document number — is refused rather than trusted.
 */
export const PIX_CHARGE_ID_PATTERN = /^pix_char_[A-Za-z0-9]{1,64}$/;

/** Whether `value` has the shape of an AbacatePay charge id. */
export function isPixChargeId(value: unknown): value is string {
  return typeof value === "string" && PIX_CHARGE_ID_PATTERN.test(value);
}

/** Documented AbacatePay v2 base URL. */
export const ABACATEPAY_BASE_URL = "https://api.abacatepay.com/v2";
