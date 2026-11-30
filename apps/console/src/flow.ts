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

export type EvictedAttemptFilter = readonly (Uint32Array | undefined)[];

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
  refusalFilter?: EvictedAttemptFilter;
  payment?: FlowPayment;
  servedRequests: FlowAttempt[];
  omittedServedRequests?: number;
  servedFilter?: EvictedAttemptFilter;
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

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * Parse a gateway ISO-8601 timestamp (`YYYY-MM-DDTHH:mm:ss(.sss)?(Z|±HH:MM)`)
 * while rejecting non-ISO strings like `"1"` and invalid calendar dates like
 * `"2026-02-30T12:00:00.000Z"` that `Date.parse` would silently roll over.
 */
export function parseIsoMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = ISO_TIMESTAMP_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const frac = match[7] ?? "";
  const tz = match[8]!;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetMs = 0;
  if (tz !== "Z") {
    const sign = match[9] === "-" ? -1 : 1;
    const tzHour = Number(match[10]);
    const tzMinute = Number(match[11]);
    if (tzHour > 23 || tzMinute > 59) return null;
    offsetMs = sign * (tzHour * 60 + tzMinute) * 60_000;
  }

  const ms = frac.length > 0 ? Number(frac.slice(0, 3).padEnd(3, "0")) : 0;
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  check.setUTCHours(hour, minute, second, ms);

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }

  return check.getTime() - offsetMs;
}

export function formatIsoClock(iso: string): string {
  const ms = parseIsoMs(iso);
  return ms !== null ? new Date(ms).toISOString().slice(11, 19) : "";
}

function readIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return parseIsoMs(value) !== null ? value : undefined;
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

/**
 * Identity of a streamed event for the live-scene dedupe set: two deliveries
 * of the same SSE event collapse into a single particle.
 */
export function liveEventKey(event: LiveEvent): string {
  return `${event.type}|${event.at}|${event.requestId ?? ""}|${event.offerId ?? ""}|${event.decision ?? ""}|${event.rail ?? ""}`;
}

/**
 * Events in `rows` (newest first) not yet in `seen`, returned oldest first and
 * marked as a side effect. A scene that mounts mid-stream seeds `seen` with
 * `liveEventKey` of the rows already present instead, so history restores the
 * state without replaying the entry animation — only rows arriving after the
 * mount feed particles.
 */
export function unseenLiveEvents(rows: LiveEvent[], seen: Set<string>): LiveEvent[] {
  const fresh: LiveEvent[] = [];
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (!row) continue;
    const key = liveEventKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(row);
  }
  return fresh;
}

const LANDED_CAP = 400;
const LANDED_KEEP = 200;

/**
 * The Ao vivo table holds a new arrival's row until its particle lands on the
 * wall (`landed` keys it may render). Rows already in the stream when the tab
 * mounts seed the set so the backlog renders immediately instead of waiting
 * on a beat it never had — the same history the seen-set skips.
 */
export function landedLiveRows(rows: LiveEvent[], landed: ReadonlySet<string>): LiveEvent[] {
  return rows.filter((row) => landed.has(liveEventKey(row)));
}

/**
 * Release one arrival's row at its landing beat. Landing is idempotent — a
 * replayed or twice-released key changes nothing — and the set is trimmed
 * like the seen-set: the table keeps 80 rows, so a few hundred keys of
 * runway absorb any burst still in flight.
 */
export function landLiveRow(landed: ReadonlySet<string>, key: string): ReadonlySet<string> {
  if (landed.has(key)) return landed;
  const next = new Set(landed);
  next.add(key);
  return next.size > LANDED_CAP ? new Set([...next].slice(-LANDED_KEEP)) : next;
}

const BLOOM_CHUNKS = 64;
const BLOOM_CHUNK_WORDS = 512;
const BLOOM_BIT_MASK = BLOOM_CHUNKS * BLOOM_CHUNK_WORDS * 32 - 1;
const BLOOM_HASHES = 10;

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareIso(a: string, b: string): number {
  const ta = a ? parseIsoMs(a) : null;
  const tb = b ? parseIsoMs(b) : null;
  if (ta !== null && tb !== null) return ta - tb;
  if (ta !== null && tb === null) return 1;
  if (ta === null && tb !== null) return -1;
  return 0;
}

function earlierIso(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const cmp = compareIso(a, b);
  if (cmp !== 0) return cmp < 0 ? a : b;
  return compareText(a, b) <= 0 ? a : b;
}

function laterIso(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const cmp = compareIso(a, b);
  if (cmp !== 0) return cmp > 0 ? a : b;
  return compareText(a, b) >= 0 ? a : b;
}

/**
 * Deterministic precedence rank for attempts that tie on timestamp (including
 * same instant across timezones, invalid timestamps, or missing timestamps).
 *
 * Gateway semantics:
 * - On served requests (`allow_free`, `allow_credit`, `refunded`): `refunded`
 *   outranks `allow_credit` and `allow_free` because an origin 5xx or
 *   unreachable error triggers an automatic credit/quota refund (AGENTS.md rule 8)
 *   and must never be hidden behind a same-instant completion badge.
 *   `allow_credit` outranks `allow_free` as paid consumption over free quota.
 * - On refused payment attempts (`payment_refused`): a definitive/terminal
 *   refusal outranks `settlement_pending` (the sole non-terminal code in
 *   `@awall/settlement`) so a terminal rejection at the same instant is never
 *   masked as merely pending while client action is required.
 */
function attemptPrecedence(attempt: FlowAttempt): number {
  if (attempt.decision === "payment_refused") {
    return attempt.errorReason === "settlement_pending" ? 0 : 1;
  }
  if (attempt.decision === "allow_free") return 2;
  if (attempt.decision === "allow_credit") return 3;
  if (attempt.decision === "refunded") return 4;
  return 1;
}

function compareAttempts(a: FlowAttempt, b: FlowAttempt): number {
  const timeCmp = compareIso(a.at, b.at);
  if (timeCmp !== 0) return timeCmp;

  const rankCmp = attemptPrecedence(a) - attemptPrecedence(b);
  if (rankCmp !== 0) return rankCmp;

  const idCmp = compareText(a.requestId, b.requestId);
  if (idCmp !== 0) return idCmp;

  const decisionCmp = compareText(a.decision, b.decision);
  if (decisionCmp !== 0) return decisionCmp;

  const reasonCmp = compareText(a.errorReason ?? "", b.errorReason ?? "");
  if (reasonCmp !== 0) return reasonCmp;

  const routeCmp = compareText(a.route ?? "", b.route ?? "");
  if (routeCmp !== 0) return routeCmp;

  const atCmp = compareText(a.at, b.at);
  if (atCmp !== 0) return atCmp;

  const statusCmp = (a.originStatus ?? -1) - (b.originStatus ?? -1);
  if (statusCmp !== 0) return statusCmp;

  const creditsCmp = (a.credits ?? -1) - (b.credits ?? -1);
  if (creditsCmp !== 0) return creditsCmp;

  return (a.latencyMs ?? -1) - (b.latencyMs ?? -1);
}

function comparePayments(a: FlowPayment, b: FlowPayment): number {
  const timeCmp = compareIso(a.at, b.at);
  if (timeCmp !== 0) return timeCmp;

  const txCmp = compareText(a.transaction ?? "", b.transaction ?? "");
  if (txCmp !== 0) return txCmp;

  const idCmp = compareText(a.requestId ?? "", b.requestId ?? "");
  if (idCmp !== 0) return idCmp;

  const railCmp = compareText(a.rail, b.rail);
  if (railCmp !== 0) return railCmp;

  const assetCmp = compareText(a.asset ?? "", b.asset ?? "");
  if (assetCmp !== 0) return assetCmp;

  const amountCmp = compareText(a.amount ?? "", b.amount ?? "");
  if (amountCmp !== 0) return amountCmp;

  const creditsCmp = (a.creditedCredits ?? -1) - (b.creditedCredits ?? -1);
  if (creditsCmp !== 0) return creditsCmp;

  return compareText(a.at, b.at);
}

function compareTrailsDesc(a: FlowTrail, b: FlowTrail): number {
  const timeCmp = compareIso(b.updatedAt, a.updatedAt);
  if (timeCmp !== 0) return timeCmp;
  return compareText(a.key, b.key);
}

function hashPair(value: string): [number, number] {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 16777619);
    h2 ^= code + ((h2 << 5) - h2);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;
  h1 = Math.imul(h1, 0xc2b2ae35);
  h1 ^= h1 >>> 16;

  h2 ^= h2 >>> 15;
  h2 = Math.imul(h2, 0x27d4eb2f);
  h2 ^= h2 >>> 16;
  return [h1 >>> 0, (h2 | 1) >>> 0];
}

function filterHas(filter: EvictedAttemptFilter | undefined, id: string): boolean {
  if (!filter) return false;
  const [h1, h2] = hashPair(id);
  for (let i = 0; i < BLOOM_HASHES; i += 1) {
    const bit = (h1 + Math.imul(i, h2)) & BLOOM_BIT_MASK;
    const wordIndex = bit >>> 5;
    const chunk = filter[wordIndex >>> 9];
    if (!chunk) return false;
    if ((chunk[wordIndex & 511]! & (1 << (bit & 31))) === 0) return false;
  }
  return true;
}

function filterAdd(filter: EvictedAttemptFilter | undefined, id: string): EvictedAttemptFilter {
  const [h1, h2] = hashPair(id);
  let next: (Uint32Array | undefined)[] | null = null;
  const copiedChunks = new Set<number>();

  for (let i = 0; i < BLOOM_HASHES; i += 1) {
    const bit = (h1 + Math.imul(i, h2)) & BLOOM_BIT_MASK;
    const wordIndex = bit >>> 5;
    const chunkIndex = wordIndex >>> 9;
    const localWord = wordIndex & 511;
    const mask = 1 << (bit & 31);

    const source = next ?? filter;
    const existingChunk = source?.[chunkIndex];
    if (existingChunk && (existingChunk[localWord]! & mask) !== 0) continue;

    if (!next) {
      next = filter ? [...filter] : new Array<Uint32Array | undefined>(BLOOM_CHUNKS);
    }
    let chunk = next[chunkIndex];
    if (!chunk) {
      chunk = new Uint32Array(BLOOM_CHUNK_WORDS);
      next[chunkIndex] = chunk;
      copiedChunks.add(chunkIndex);
    } else if (!copiedChunks.has(chunkIndex)) {
      chunk = new Uint32Array(chunk);
      next[chunkIndex] = chunk;
      copiedChunks.add(chunkIndex);
    }
    chunk[localWord] = (chunk[localWord] ?? 0) | mask;
  }

  return next ?? filter ?? new Array<Uint32Array | undefined>(BLOOM_CHUNKS);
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
  evictedFilter: EvictedAttemptFilter | undefined,
): { items: FlowAttempt[]; omitted: number; filter: EvictedAttemptFilter | undefined } {
  if (attempt.requestId && list.some((entry) => entry.requestId === attempt.requestId)) {
    return { items: list, omitted: omittedCount, filter: evictedFilter };
  }

  let insertAt = list.length;
  while (insertAt > 0 && compareAttempts(attempt, list[insertAt - 1]!) < 0) {
    insertAt -= 1;
  }

  if (insertAt === 0 && list.length >= MAX_TRAIL_ATTEMPTS) {
    if (attempt.requestId && filterHas(evictedFilter, attempt.requestId)) {
      return { items: list, omitted: omittedCount, filter: evictedFilter };
    }
    const nextFilter = attempt.requestId ? filterAdd(evictedFilter, attempt.requestId) : evictedFilter;
    return {
      items: list,
      omitted: omittedCount + 1,
      filter: nextFilter,
    };
  }

  const next = [...list.slice(0, insertAt), attempt, ...list.slice(insertAt)];
  if (next.length <= MAX_TRAIL_ATTEMPTS) {
    return { items: next, omitted: omittedCount, filter: evictedFilter };
  }

  const drop = next.length - MAX_TRAIL_ATTEMPTS;
  let nextOmitted = omittedCount;
  let nextFilter = evictedFilter;
  for (let i = 0; i < drop; i += 1) {
    const evicted = next[i]!;
    if (!evicted.requestId) {
      nextOmitted += 1;
    } else if (!filterHas(nextFilter, evicted.requestId)) {
      nextFilter = filterAdd(nextFilter, evicted.requestId);
      nextOmitted += 1;
    }
  }

  return {
    items: next.slice(drop),
    omitted: nextOmitted,
    filter: nextFilter,
  };
}

function upsertTrailOrdered(trails: FlowTrail[], updated: FlowTrail): FlowTrail[] {
  const without = trails.filter((trail) => trail.key !== updated.key);
  let insertAt = 0;
  while (insertAt < without.length && compareTrailsDesc(without[insertAt]!, updated) < 0) {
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
 * - Per-offer attempt lists are sorted with a total deterministic order
 *   (timestamp, then gateway-semantic type precedence, then stable IDs) and
 *   bounded to `MAX_TRAIL_ATTEMPTS` with bounded-memory eviction deduplication
 *   that never inflates omitted counts on replay.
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
      const nextIdentity = existing.identityId || event.identityId;
      const nextStarted = earlierIso(existing.startedAt, event.at);
      const nextUpdated = laterIso(existing.updatedAt, event.at);
      // Idempotency guard: if this offer already recorded a settlement, keep
      // the earliest settlement by total deterministic order instead of duplicating it.
      if (existing.payment) {
        const keepNew = comparePayments(nextPayment, existing.payment) < 0;
        if (
          !keepNew &&
          nextIdentity === existing.identityId &&
          nextStarted === existing.startedAt &&
          nextUpdated === existing.updatedAt
        ) {
          return trails;
        }
        const updated: OfferFlowTrail = {
          ...existing,
          identityId: nextIdentity,
          startedAt: nextStarted,
          updatedAt: nextUpdated,
          payment: keepNew ? nextPayment : existing.payment,
        };
        return upsertTrailOrdered(trails, updated);
      }
      const updated: OfferFlowTrail = {
        ...existing,
        identityId: nextIdentity,
        startedAt: nextStarted,
        updatedAt: nextUpdated,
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
      const sameId =
        attempt.requestId !== "" &&
        updated.initialRequest !== undefined &&
        attempt.requestId === updated.initialRequest.requestId;
      const keepNewInitial =
        !updated.initialRequest ||
        (!sameId && compareAttempts(attempt, updated.initialRequest) < 0);
      updated = {
        ...updated,
        initialRequest: keepNewInitial ? attempt : updated.initialRequest,
      };
    } else if (decision === "payment_refused") {
      const merged = insertBoundedAttempt(
        updated.refusals,
        attempt,
        updated.omittedRefusals ?? 0,
        updated.refusalFilter,
      );
      updated = {
        ...updated,
        refusals: merged.items,
        ...(merged.omitted > 0 ? { omittedRefusals: merged.omitted } : {}),
        ...(merged.filter ? { refusalFilter: merged.filter } : {}),
      };
    } else {
      const merged = insertBoundedAttempt(
        updated.servedRequests,
        attempt,
        updated.omittedServedRequests ?? 0,
        updated.servedFilter,
      );
      updated = {
        ...updated,
        servedRequests: merged.items,
        ...(merged.omitted > 0 ? { omittedServedRequests: merged.omitted } : {}),
        ...(merged.filter ? { servedFilter: merged.filter } : {}),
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
    if (!latest || compareAttempts(item, latest) > 0) {
      latest = item;
    }
  }
  return latest;
}

/** Derive the current lifecycle status of an offer trail from deterministic event order. */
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
