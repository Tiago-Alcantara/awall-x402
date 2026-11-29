import type { LiveEvent } from "./api";

export const MAX_TRAILS = 80;
export const MAX_TRAIL_ATTEMPTS = 20;

/** Known Stellar SAC contracts from gateway configuration (no invented data). */
export const STELLAR_TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const STELLAR_TESTNET_XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const STELLAR_PUBNET_XLM = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

export type AssetInfo = {
  code: string;
  network?: string;
};

export type AssetDirectory = Record<string, AssetInfo>;

export function defaultAssetDirectory(): AssetDirectory {
  return {
    [STELLAR_TESTNET_USDC]: { code: "USDC", network: "stellar:testnet" },
    [STELLAR_TESTNET_XLM]: { code: "XLM", network: "stellar:testnet" },
    [STELLAR_PUBNET_XLM]: { code: "XLM", network: "stellar:pubnet" },
  };
}

/**
 * Merge offer metadata from `/awall/payments` into the asset directory so even
 * custom pubnet contracts resolve to their code and network.
 */
export function extendAssetDirectory(
  current: AssetDirectory,
  offers: Record<string, unknown>[],
): AssetDirectory {
  let changed = false;
  const next: AssetDirectory = { ...current };
  for (const offer of offers) {
    const network = typeof offer["network"] === "string" ? offer["network"] : undefined;
    const usdcAsset = typeof offer["asset"] === "string" ? offer["asset"] : undefined;
    const xlmAsset = typeof offer["xlmAsset"] === "string" ? offer["xlmAsset"] : undefined;
    if (usdcAsset && (!next[usdcAsset] || (network && !next[usdcAsset]?.network))) {
      next[usdcAsset] = { code: "USDC", ...(network ? { network } : {}) };
      changed = true;
    }
    if (xlmAsset && (!next[xlmAsset] || (network && !next[xlmAsset]?.network))) {
      next[xlmAsset] = { code: "XLM", ...(network ? { network } : {}) };
      changed = true;
    }
  }
  return changed ? next : current;
}

export type FlowAttempt = {
  requestId: string;
  at: string;
  route?: string;
  decision: string;
  errorReason?: string;
  credits?: number;
  originStatus?: number | null;
  latencyMs?: number;
  quotaScope?: string;
};

export type FlowPayment = {
  requestId?: string;
  at: string;
  rail: string;
  asset?: string;
  amount?: string;
  creditedCredits?: number;
  transaction?: string;
};

export type OfferFlowTrail = {
  key: string;
  kind: "offer";
  offerId: string;
  identityId: string;
  route?: string;
  startedAt: string;
  updatedAt: string;
  initialRequest?: FlowAttempt;
  refusals: FlowAttempt[];
  omittedRefusals?: number;
  payment?: FlowPayment;
  servedRequests: FlowAttempt[];
  omittedServedRequests?: number;
};

export type RequestFlowTrail = {
  key: string;
  kind: "request";
  requestId: string;
  identityId: string;
  route?: string;
  decision: string;
  errorReason?: string;
  credits?: number;
  originStatus?: number | null;
  latencyMs?: number;
  quotaScope?: string;
  startedAt: string;
  updatedAt: string;
};

export type FlowTrail = OfferFlowTrail | RequestFlowTrail;

export type OfferTrailStatus =
  | "waiting_payment"
  | "pending_settlement"
  | "refused"
  | "paid"
  | "completed"
  | "refunded";

export type FlowStatusCategory =
  | ""
  | "waiting"
  | "paid"
  | "allow_free"
  | "allow_credit"
  | "refused"
  | "refunded";

const STELLAR_HASH_RE = /^[0-9a-fA-F]{64}$/;
const PIX_TRANSACTION_RE = /^pix:pix_char_[A-Za-z0-9]{1,64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

function readMoneyString(value: unknown): string | undefined {
  if (typeof value === "string") {
    return /^\d+$/.test(value) ? value : undefined;
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return String(value);
  }
  return undefined;
}

function readSafeNonNegativeInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function readNonNegativeFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function readOriginStatus(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 100 && value <= 599) {
    return value;
  }
  return undefined;
}

export function validateTransactionForRail(
  rail: string | undefined,
  transaction: unknown,
): string | undefined {
  if (typeof transaction !== "string" || transaction.length === 0) return undefined;
  if (rail === "exact") return STELLAR_HASH_RE.test(transaction) ? transaction : undefined;
  if (rail === "pix") return PIX_TRANSACTION_RE.test(transaction) ? transaction : undefined;
  return undefined;
}

/**
 * Validate and sanitize an incoming SSE frame at the boundary.
 *
 * Returns `null` only if the payload is not an object or lacks a recognized
 * event `type`; individual fields with invalid types or formats (such as
 * non-integer money, array-wrapped numbers, or malformed hashes) are discarded
 * so valid fields still render safely.
 */
export function parseLiveEvent(raw: unknown, fallbackType?: string): LiveEvent | null {
  if (!isPlainObject(raw)) return null;

  const rawType = raw["type"];
  const type =
    rawType === "request" || rawType === "payment"
      ? rawType
      : rawType === undefined && (fallbackType === "request" || fallbackType === "payment")
        ? fallbackType
        : null;
  if (!type) return null;

  const at = readIsoTimestamp(raw["at"]) ?? "";
  const identityId = typeof raw["identityId"] === "string" ? raw["identityId"] : "";
  const requestId = readNonEmptyString(raw["requestId"]);
  const offerId = readNonEmptyString(raw["offerId"]);
  const errorReason = readNonEmptyString(raw["errorReason"]);
  const route = readNonEmptyString(raw["route"]);
  const decision = readNonEmptyString(raw["decision"]);
  const credits = readSafeNonNegativeInt(raw["credits"]);
  const originStatus = readOriginStatus(raw["originStatus"]);
  const latencyMs = readNonNegativeFiniteNumber(raw["latencyMs"]);
  const quotaScope = readNonEmptyString(raw["quotaScope"]);
  const rail = readNonEmptyString(raw["rail"]);
  const amount = readMoneyString(raw["amount"]);
  const asset = readNonEmptyString(raw["asset"]);
  const creditedCredits = readSafeNonNegativeInt(raw["creditedCredits"]);
  const transaction = validateTransactionForRail(rail, raw["transaction"]);

  return {
    type,
    at,
    identityId,
    ...(requestId !== undefined ? { requestId } : {}),
    ...(offerId !== undefined ? { offerId } : {}),
    ...(errorReason !== undefined ? { errorReason } : {}),
    ...(route !== undefined ? { route } : {}),
    ...(decision !== undefined ? { decision } : {}),
    ...(credits !== undefined ? { credits } : {}),
    ...(originStatus !== undefined ? { originStatus } : {}),
    ...(latencyMs !== undefined ? { latencyMs } : {}),
    ...(quotaScope !== undefined ? { quotaScope } : {}),
    ...(rail !== undefined ? { rail } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(asset !== undefined ? { asset } : {}),
    ...(creditedCredits !== undefined ? { creditedCredits } : {}),
    ...(transaction !== undefined ? { transaction } : {}),
  };
}

function compareIso(a: string, b: string): number {
  const ta = a ? Date.parse(a) : Number.NaN;
  const tb = b ? Date.parse(b) : Number.NaN;
  const va = Number.isFinite(ta);
  const vb = Number.isFinite(tb);
  if (va && vb) return ta - tb;
  if (va && !vb) return 1;
  if (!va && vb) return -1;
  return 0;
}

function earlierIso(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return compareIso(a, b) <= 0 ? a : b;
}

function laterIso(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return compareIso(a, b) >= 0 ? a : b;
}

function attemptFromEvent(event: LiveEvent): FlowAttempt {
  return {
    requestId: event.requestId ?? "",
    at: event.at,
    ...(event.route ? { route: event.route } : {}),
    decision: event.decision ?? "",
    ...(event.errorReason ? { errorReason: event.errorReason } : {}),
    ...(typeof event.credits === "number" ? { credits: event.credits } : {}),
    ...(event.originStatus !== undefined ? { originStatus: event.originStatus } : {}),
    ...(typeof event.latencyMs === "number" ? { latencyMs: event.latencyMs } : {}),
    ...(event.quotaScope ? { quotaScope: event.quotaScope } : {}),
  };
}

function insertBoundedAttempt(
  list: FlowAttempt[],
  attempt: FlowAttempt,
  omittedCount: number,
): { items: FlowAttempt[]; omitted: number } {
  if (attempt.requestId && list.some((entry) => entry.requestId === attempt.requestId)) {
    return { items: list, omitted: omittedCount };
  }

  let insertAt = list.length;
  while (insertAt > 0 && compareIso(attempt.at, list[insertAt - 1]!.at) < 0) {
    insertAt -= 1;
  }

  const next = [...list.slice(0, insertAt), attempt, ...list.slice(insertAt)];
  if (next.length <= MAX_TRAIL_ATTEMPTS) {
    return { items: next, omitted: omittedCount };
  }

  const drop = next.length - MAX_TRAIL_ATTEMPTS;
  return {
    items: next.slice(drop),
    omitted: omittedCount + drop,
  };
}

function upsertTrailOrdered(trails: FlowTrail[], updated: FlowTrail): FlowTrail[] {
  const without = trails.filter((trail) => trail.key !== updated.key);
  let insertAt = 0;
  while (insertAt < without.length && compareIso(without[insertAt]!.updatedAt, updated.updatedAt) > 0) {
    insertAt += 1;
  }
  const next = [...without.slice(0, insertAt), updated, ...without.slice(insertAt)];
  return next.slice(0, MAX_TRAILS);
}

/**
 * Fold one SSE event into the active flow trails.
 *
 * - Events with `offerId` (`payment_required`, `payment_refused` on a canonical
 *   offer, `payment`, and `allow_credit`/`allow_free`/`refunded` retries carrying
 *   `PAYMENT-SIGNATURE`) join on `offerId` while keeping every attempt's own
 *   `requestId`.
 * - `payment` is deduplicated per `offerId` / `transaction` so racing Pix
 *   webhooks and polling or replayed signatures never show two settlements.
 * - `request` events without `offerId` (including aggregate-balance
 *   `allow_credit` debits) stay independent and are never attributed to an offer.
 * - Per-offer attempt lists are sorted chronologically and bounded to
 *   `MAX_TRAIL_ATTEMPTS` without ever dropping the settlement or latest status.
 */
export function applyLiveEvent(trails: FlowTrail[], rawEvent: LiveEvent): FlowTrail[] {
  const event = parseLiveEvent(rawEvent);
  if (!event) return trails;

  if (event.type === "payment") {
    const offerId = event.offerId;
    if (!offerId) return trails;
    const key = `offer:${offerId}`;
    const existing = trails.find((trail): trail is OfferFlowTrail => trail.key === key);

    const nextPayment: FlowPayment = {
      ...(event.requestId ? { requestId: event.requestId } : {}),
      at: event.at,
      rail: event.rail ?? "",
      ...(event.asset ? { asset: event.asset } : {}),
      ...(event.amount ? { amount: event.amount } : {}),
      ...(typeof event.creditedCredits === "number"
        ? { creditedCredits: event.creditedCredits }
        : {}),
      ...(event.transaction ? { transaction: event.transaction } : {}),
    };

    if (existing) {
      // Idempotency guard: if this offer already recorded a settlement, keep
      // the chronologically earliest settlement instead of duplicating it.
      if (existing.payment) {
        if (compareIso(nextPayment.at, existing.payment.at) < 0) {
          const updated: OfferFlowTrail = {
            ...existing,
            identityId: existing.identityId || event.identityId,
            startedAt: earlierIso(existing.startedAt, event.at),
            updatedAt: laterIso(existing.updatedAt, event.at),
            payment: nextPayment,
          };
          return upsertTrailOrdered(trails, updated);
        }
        return trails;
      }
      const updated: OfferFlowTrail = {
        ...existing,
        identityId: existing.identityId || event.identityId,
        startedAt: earlierIso(existing.startedAt, event.at),
        updatedAt: laterIso(existing.updatedAt, event.at),
        payment: nextPayment,
      };
      return upsertTrailOrdered(trails, updated);
    }

    const created: OfferFlowTrail = {
      key,
      kind: "offer",
      offerId,
      identityId: event.identityId,
      startedAt: event.at,
      updatedAt: event.at,
      refusals: [],
      payment: nextPayment,
      servedRequests: [],
    };
    return upsertTrailOrdered(trails, created);
  }

  // Request event
  const offerId = event.offerId;
  const decision = event.decision ?? "";

  if (offerId) {
    const key = `offer:${offerId}`;
    const existing = trails.find((trail): trail is OfferFlowTrail => trail.key === key);
    const attempt = attemptFromEvent(event);
    const base: OfferFlowTrail = existing ?? {
      key,
      kind: "offer",
      offerId,
      identityId: event.identityId,
      ...(event.route ? { route: event.route } : {}),
      startedAt: event.at,
      updatedAt: event.at,
      refusals: [],
      servedRequests: [],
    };

    let updated: OfferFlowTrail = {
      ...base,
      identityId: base.identityId || event.identityId,
      route: base.route ?? event.route,
      startedAt: earlierIso(base.startedAt, event.at),
      updatedAt: laterIso(base.updatedAt, event.at),
    };

    if (decision === "payment_required") {
      const keepNewInitial =
        !updated.initialRequest ||
        (attempt.requestId !== updated.initialRequest.requestId &&
          compareIso(attempt.at, updated.initialRequest.at) < 0);
      updated = {
        ...updated,
        initialRequest: keepNewInitial ? attempt : updated.initialRequest,
      };
    } else if (decision === "payment_refused") {
      const merged = insertBoundedAttempt(
        updated.refusals,
        attempt,
        updated.omittedRefusals ?? 0,
      );
      updated = {
        ...updated,
        refusals: merged.items,
        ...(merged.omitted > 0 ? { omittedRefusals: merged.omitted } : {}),
      };
    } else {
      const merged = insertBoundedAttempt(
        updated.servedRequests,
        attempt,
        updated.omittedServedRequests ?? 0,
      );
      updated = {
        ...updated,
        servedRequests: merged.items,
        ...(merged.omitted > 0 ? { omittedServedRequests: merged.omitted } : {}),
      };
    }
    return upsertTrailOrdered(trails, updated);
  }

  // Standalone request without offerId (allow_free, aggregate allow_credit,
  // standalone refunded, or refusal without a canonical offer).
  const requestId = event.requestId ?? `${event.at}-${event.identityId}`;
  const key = `request:${requestId}`;
  if (trails.some((trail) => trail.key === key)) return trails;

  const standalone: RequestFlowTrail = {
    key,
    kind: "request",
    requestId,
    identityId: event.identityId,
    ...(event.route ? { route: event.route } : {}),
    decision,
    ...(event.errorReason ? { errorReason: event.errorReason } : {}),
    ...(typeof event.credits === "number" ? { credits: event.credits } : {}),
    ...(event.originStatus !== undefined ? { originStatus: event.originStatus } : {}),
    ...(typeof event.latencyMs === "number" ? { latencyMs: event.latencyMs } : {}),
    ...(event.quotaScope ? { quotaScope: event.quotaScope } : {}),
    startedAt: event.at,
    updatedAt: event.at,
  };
  return upsertTrailOrdered(trails, standalone);
}

function latestAttempt(list: FlowAttempt[]): FlowAttempt | undefined {
  let latest: FlowAttempt | undefined;
  for (const item of list) {
    if (!latest || compareIso(item.at, latest.at) >= 0) {
      latest = item;
    }
  }
  return latest;
}

/** Derive the current lifecycle status of an offer trail solely from temporal event order. */
export function deriveOfferStatus(trail: OfferFlowTrail): OfferTrailStatus {
  const lastServed = latestAttempt(trail.servedRequests);
  if (lastServed?.decision === "refunded") return "refunded";
  if (lastServed?.decision === "allow_credit" || lastServed?.decision === "allow_free") {
    return "completed";
  }
  if (trail.payment) return "paid";
  const lastRefusal = latestAttempt(trail.refusals);
  if (lastRefusal?.errorReason === "settlement_pending") return "pending_settlement";
  if (trail.refusals.length > 0 || (trail.omittedRefusals ?? 0) > 0) return "refused";
  return "waiting_payment";
}

/** Format 7-decimal Stellar atomic integer strings using BigInt (never float). */
export function formatAtomic7(raw: string | undefined): string {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return "";
  const whole = BigInt(raw);
  const units = whole / 10_000_000n;
  const fracRaw = (whole % 10_000_000n).toString().padStart(7, "0");
  const trimmed = fracRaw.replace(/0+$/, "");
  const frac = trimmed.length >= 2 ? trimmed : fracRaw.slice(0, 2);
  return `${units.toString()}.${frac}`;
}

/** Format integer BRL centavos strings using BigInt (never float). */
export function formatBrlCents(raw: string | undefined): string {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return "";
  const cents = BigInt(raw);
  const reais = cents / 100n;
  const centavos = (cents % 100n).toString().padStart(2, "0");
  return `R$ ${reais.toString()},${centavos}`;
}

export function stellarExplorerUrl(
  transaction: string | undefined,
  network: string | undefined,
): string | undefined {
  if (typeof transaction !== "string" || !STELLAR_HASH_RE.test(transaction)) return undefined;
  if (network === "stellar:pubnet") {
    return `https://stellar.expert/explorer/public/tx/${encodeURIComponent(transaction)}`;
  }
  if (network === "stellar:testnet") {
    return `https://stellar.expert/explorer/testnet/tx/${encodeURIComponent(transaction)}`;
  }
  return undefined;
}

export type DescribedPayment = {
  railLabel: string;
  assetCode: string;
  formattedAmount: string;
  transactionLabel: string;
  transaction?: string;
  explorerUrl?: string;
};

/**
 * Format a verified payment `transaction` identifier per rail:
 * - `pix`: `pix:<validated chargeId>` (`pix_char_[A-Za-z0-9]{1,64}`), kept
 *   intact at normal lengths and preserving the `pix:pix_char_` prefix when
 *   elided.
 * - `exact`: 64-hex network transaction hash, shortened with `shortId`.
 */
export function formatTransactionLabel(rail: string, transaction: string | undefined): string {
  const validTx = validateTransactionForRail(rail, transaction);
  if (!validTx) return "";
  if (rail === "pix") {
    if (validTx.length <= 42) return validTx;
    return `${validTx.slice(0, 20)}…${validTx.slice(-8)}`;
  }
  return shortId(validTx);
}

/** Resolve rail label, observed asset code, formatted amount and Stellar explorer link. */
export function describePayment(
  payment: FlowPayment,
  directory: AssetDirectory = defaultAssetDirectory(),
  fallbackNetwork?: string,
): DescribedPayment {
  const railLabel = typeof payment.rail === "string" ? payment.rail : "";
  const validTx = validateTransactionForRail(railLabel, payment.transaction);
  if (railLabel === "pix") {
    return {
      railLabel: "pix",
      assetCode: typeof payment.asset === "string" ? payment.asset : "",
      formattedAmount: formatBrlCents(payment.amount),
      transactionLabel: formatTransactionLabel("pix", validTx),
      ...(validTx ? { transaction: validTx } : {}),
    };
  }

  const asset = typeof payment.asset === "string" ? payment.asset : undefined;
  const info = asset ? directory[asset] : undefined;
  const assetCode =
    info?.code ?? (asset === "USDC" || asset === "XLM" ? asset : asset ?? "");
  const network = info?.network ?? fallbackNetwork;
  const formattedAmount = formatAtomic7(payment.amount);
  const transactionLabel = formatTransactionLabel(railLabel, validTx);
  const explorerUrl =
    railLabel === "exact" ? stellarExplorerUrl(validTx, network) : undefined;

  return {
    railLabel,
    assetCode,
    formattedAmount,
    transactionLabel,
    ...(validTx ? { transaction: validTx } : {}),
    ...(explorerUrl ? { explorerUrl } : {}),
  };
}

export function filterFlowTrails(
  trails: FlowTrail[],
  filter: { identity: string; status: FlowStatusCategory },
): FlowTrail[] {
  const idQuery = filter.identity.trim();
  return trails.filter((trail) => {
    if (idQuery && !trail.identityId.includes(idQuery)) return false;
    if (!filter.status) return true;

    if (trail.kind === "request") {
      if (filter.status === "allow_free") return trail.decision === "allow_free";
      if (filter.status === "allow_credit") return trail.decision === "allow_credit";
      if (filter.status === "refused") return trail.decision === "payment_refused";
      if (filter.status === "refunded") return trail.decision === "refunded";
      return false;
    }

    const offerStatus = deriveOfferStatus(trail);
    if (filter.status === "waiting") return offerStatus === "waiting_payment";
    if (filter.status === "paid") return offerStatus === "paid" || offerStatus === "completed";
    if (filter.status === "refused") {
      return offerStatus === "refused" || offerStatus === "pending_settlement";
    }
    if (filter.status === "refunded") return offerStatus === "refunded";
    return false;
  });
}

export function shortId(id: string | undefined): string {
  if (typeof id !== "string" || id.length === 0) return "";
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}
