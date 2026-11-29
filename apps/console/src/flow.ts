import type { LiveEvent } from "./api";

export const MAX_TRAILS = 80;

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
  payment?: FlowPayment;
  servedRequests: FlowAttempt[];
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

function appendUniqueAttempt(list: FlowAttempt[], attempt: FlowAttempt): FlowAttempt[] {
  if (attempt.requestId && list.some((entry) => entry.requestId === attempt.requestId)) {
    return list;
  }
  return [...list, attempt];
}

function moveUpdatedFirst(trails: FlowTrail[], updated: FlowTrail): FlowTrail[] {
  const without = trails.filter((trail) => trail.key !== updated.key);
  return [updated, ...without].slice(0, MAX_TRAILS);
}

/**
 * Fold one SSE event into the active flow trails.
 *
 * - Events with `offerId` (`payment_required`, `payment_refused` on a canonical
 *   offer, `payment`, and `allow_credit`/`refunded` retries carrying
 *   `PAYMENT-SIGNATURE`) join on `offerId` while keeping every attempt's own
 *   `requestId`.
 * - `payment` is deduplicated per `offerId` / `transaction` so racing Pix
 *   webhooks and polling or replayed signatures never show two settlements.
 * - `request` events without `offerId` (including aggregate-balance
 *   `allow_credit` debits) stay independent and are never attributed to an offer.
 */
export function applyLiveEvent(trails: FlowTrail[], event: LiveEvent): FlowTrail[] {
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
      // Idempotency guard: if this offer already recorded a settlement (or same
      // transaction), keep the existing settlement instead of duplicating it.
      if (existing.payment) {
        return trails;
      }
      const updated: OfferFlowTrail = {
        ...existing,
        identityId: existing.identityId || event.identityId,
        updatedAt: event.at,
        payment: nextPayment,
      };
      return moveUpdatedFirst(trails, updated);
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
    return moveUpdatedFirst(trails, created);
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
      updatedAt: event.at,
    };

    if (decision === "payment_required") {
      updated = {
        ...updated,
        initialRequest: updated.initialRequest ?? attempt,
      };
    } else if (decision === "payment_refused") {
      updated = {
        ...updated,
        refusals: appendUniqueAttempt(updated.refusals, attempt),
      };
    } else {
      updated = {
        ...updated,
        servedRequests: appendUniqueAttempt(updated.servedRequests, attempt),
      };
    }
    return moveUpdatedFirst(trails, updated);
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
  return moveUpdatedFirst(trails, standalone);
}

/** Derive the current lifecycle status of an offer trail solely from observed events. */
export function deriveOfferStatus(trail: OfferFlowTrail): OfferTrailStatus {
  const lastServed = trail.servedRequests.at(-1);
  if (lastServed?.decision === "refunded") return "refunded";
  if (trail.servedRequests.some((req) => req.decision === "allow_credit")) return "completed";
  if (trail.payment) return "paid";
  const lastRefusal = trail.refusals.at(-1);
  if (lastRefusal?.errorReason === "settlement_pending") return "pending_settlement";
  if (trail.refusals.length > 0) return "refused";
  return "waiting_payment";
}

/** Format 7-decimal Stellar atomic integer strings using BigInt (never float). */
export function formatAtomic7(raw: string | undefined): string {
  if (!raw || !/^\d+$/.test(raw)) return "";
  const whole = BigInt(raw);
  const units = whole / 10_000_000n;
  const fracRaw = (whole % 10_000_000n).toString().padStart(7, "0");
  const trimmed = fracRaw.replace(/0+$/, "");
  const frac = trimmed.length >= 2 ? trimmed : fracRaw.slice(0, 2);
  return `${units.toString()}.${frac}`;
}

/** Format integer BRL centavos strings using BigInt (never float). */
export function formatBrlCents(raw: string | undefined): string {
  if (!raw || !/^\d+$/.test(raw)) return "";
  const cents = BigInt(raw);
  const reais = cents / 100n;
  const centavos = (cents % 100n).toString().padStart(2, "0");
  return `R$ ${reais.toString()},${centavos}`;
}

const STELLAR_HASH_RE = /^[0-9a-fA-F]{64}$/;

export function stellarExplorerUrl(
  transaction: string | undefined,
  network: string | undefined,
): string | undefined {
  if (!transaction || !STELLAR_HASH_RE.test(transaction)) return undefined;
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
  explorerUrl?: string;
};

/**
 * Format a verified payment `transaction` identifier per rail:
 * - `pix`: `pix:<validated chargeId>` (`pix_char_[A-Za-z0-9]{1,64}`), kept
 *   intact at normal lengths and preserving the `pix:pix_char_` prefix when
 *   elided.
 * - `exact`: network transaction hash, shortened with `shortId`.
 */
export function formatTransactionLabel(rail: string, transaction: string | undefined): string {
  if (!transaction) return "";
  if (rail === "pix") {
    if (transaction.length <= 42) return transaction;
    return `${transaction.slice(0, 20)}…${transaction.slice(-8)}`;
  }
  return shortId(transaction);
}

/** Resolve rail label, observed asset code, formatted amount and Stellar explorer link. */
export function describePayment(
  payment: FlowPayment,
  directory: AssetDirectory = defaultAssetDirectory(),
  fallbackNetwork?: string,
): DescribedPayment {
  const railLabel = payment.rail || "";
  if (railLabel === "pix") {
    return {
      railLabel: "pix",
      assetCode: payment.asset || "BRL",
      formattedAmount: formatBrlCents(payment.amount),
      transactionLabel: formatTransactionLabel("pix", payment.transaction),
    };
  }

  const info = payment.asset ? directory[payment.asset] : undefined;
  const assetCode =
    info?.code ??
    (payment.asset === "USDC" || payment.asset === "XLM" ? payment.asset : payment.asset ?? "");
  const network = info?.network ?? fallbackNetwork;
  const formattedAmount = formatAtomic7(payment.amount);
  const transactionLabel = formatTransactionLabel(railLabel, payment.transaction);
  const explorerUrl =
    railLabel === "exact" ? stellarExplorerUrl(payment.transaction, network) : undefined;

  return {
    railLabel,
    assetCode,
    formattedAmount,
    transactionLabel,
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
  if (!id) return "";
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}
