import { describe, expect, it } from "vitest";
import type { LiveEvent } from "./api";
import {
  MAX_TRAIL_ATTEMPTS,
  STELLAR_TESTNET_USDC,
  STELLAR_TESTNET_XLM,
  applyLiveEvent,
  defaultAssetDirectory,
  deriveOfferStatus,
  describePayment,
  extendAssetDirectory,
  filterFlowTrails,
  formatAtomic7,
  formatBrlCents,
  formatIsoClock,
  formatTransactionLabel,
  landedLiveRows,
  landLiveRow,
  liveEventKey,
  parseIsoMs,
  parseLiveEvent,
  shortId,
  stellarExplorerUrl,
  unseenLiveEvents,
  type FlowTrail,
  type OfferFlowTrail,
  type RequestFlowTrail,
} from "./flow";

function fold(events: LiveEvent[]): FlowTrail[] {
  return events.reduce<FlowTrail[]>(applyLiveEvent, []);
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const sub of permutations(rest)) {
      result.push([items[i]!, ...sub]);
    }
  }
  return result;
}

describe("live scene dedupe", () => {
  const row = (id: string, at: string): LiveEvent => ({
    type: "request",
    at,
    requestId: id,
    identityId: "idt_live",
    route: "GET /v1/search",
    decision: "allow_free",
    credits: 1,
    originStatus: 200,
    latencyMs: 5,
  });

  it("seeding the seen-set with mount-time rows replays none of them", () => {
    // Rows newest first, as stream.rows holds them.
    const history = [row("req_3", "2026-11-29T10:00:03.000Z"), row("req_2", "2026-11-29T10:00:02.000Z"), row("req_1", "2026-11-29T10:00:01.000Z")];
    const seen = new Set(history.map(liveEventKey));
    expect(unseenLiveEvents(history, seen)).toHaveLength(0);
  });

  it("feeds only arrivals after the mount, oldest first, exactly once", () => {
    const history = [row("req_2", "2026-11-29T10:00:02.000Z"), row("req_1", "2026-11-29T10:00:01.000Z")];
    const seen = new Set(history.map(liveEventKey));
    const next = [row("req_4", "2026-11-29T10:00:04.000Z"), row("req_3", "2026-11-29T10:00:03.000Z"), ...history];

    const fresh = unseenLiveEvents(next, seen);
    expect(fresh.map((event) => event.requestId)).toEqual(["req_3", "req_4"]);
    // A second pass over the same rows (a re-render or remount) emits nothing.
    expect(unseenLiveEvents(next, seen)).toHaveLength(0);
  });
});

describe("live table landing gate", () => {
  const row = (id: string, at: string): LiveEvent => ({
    type: "request",
    at,
    requestId: id,
    identityId: "idt_live",
    route: "GET /v1/search",
    decision: "allow_free",
    credits: 1,
    originStatus: 200,
    latencyMs: 5,
  });

  it("renders the mount-time backlog immediately, no landing needed", () => {
    const history = [row("req_2", "2026-11-29T10:00:02.000Z"), row("req_1", "2026-11-29T10:00:01.000Z")];
    const landed = new Set(history.map(liveEventKey));
    expect(landedLiveRows(history, landed).map((event) => event.requestId)).toEqual(["req_2", "req_1"]);
  });

  it("holds new arrivals until each one's own landing beat", () => {
    const history = [row("req_1", "2026-11-29T10:00:01.000Z")];
    let landed: ReadonlySet<string> = new Set(history.map(liveEventKey));
    const rows = [row("req_3", "2026-11-29T10:00:03.000Z"), row("req_2", "2026-11-29T10:00:02.000Z"), ...history];

    // Particles still in flight: only the backlog shows.
    expect(landedLiveRows(rows, landed).map((event) => event.requestId)).toEqual(["req_1"]);

    landed = landLiveRow(landed, liveEventKey(rows[1]!));
    expect(landedLiveRows(rows, landed).map((event) => event.requestId)).toEqual(["req_2", "req_1"]);

    // A faster particle landing first does not reorder the stream: rows
    // always render in SSE order, whichever beat they landed on.
    landed = landLiveRow(landed, liveEventKey(rows[0]!));
    expect(landedLiveRows(rows, landed).map((event) => event.requestId)).toEqual(["req_3", "req_2", "req_1"]);
  });

  it("drops a landed key that left the stream instead of reviving it", () => {
    const evicted = row("req_old", "2026-11-29T09:59:00.000Z");
    const rows = [row("req_1", "2026-11-29T10:00:01.000Z")];
    const landed = new Set([evicted, ...rows].map(liveEventKey));
    expect(landedLiveRows(rows, landed).map((event) => event.requestId)).toEqual(["req_1"]);
  });

  it("releases a key once even when its event is delivered twice", () => {
    const event = row("req_1", "2026-11-29T10:00:01.000Z");
    let landed: ReadonlySet<string> = new Set();
    landed = landLiveRow(landed, liveEventKey(event));
    const once = landed;
    landed = landLiveRow(landed, liveEventKey(event));
    // Idempotent: the same set instance comes back, so React re-renders nothing.
    expect(landed).toBe(once);
    expect(landedLiveRows([event, event], landed)).toHaveLength(2);
  });

  it("trims the landed set like the seen-set once a burst lands", () => {
    let landed: ReadonlySet<string> = new Set();
    for (let i = 0; i < 500; i += 1) {
      const event = row(`req_${i}`, `2026-11-29T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`);
      landed = landLiveRow(landed, liveEventKey(event));
    }
    expect(landed.size).toBeLessThanOrEqual(400);
    // The newest keys survive the trim: a row still in the stream never hides.
    const newest = row("req_499", "2026-11-29T10:08:19.000Z");
    expect(landedLiveRows([newest], landed)).toHaveLength(1);
  });
});

describe("flow correlation engine", () => {
  it("renders allow_free as a short standalone trail without payment", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:00.000Z",
        requestId: "req_free_1",
        identityId: "idt_alpha",
        route: "GET /v1/search",
        decision: "allow_free",
        credits: 1,
        originStatus: 200,
        latencyMs: 12,
        quotaScope: "shared",
      },
    ]);

    expect(trails).toHaveLength(1);
    const trail = trails[0] as RequestFlowTrail;
    expect(trail.kind).toBe("request");
    expect(trail.requestId).toBe("req_free_1");
    expect(trail.decision).toBe("allow_free");
    expect(trail.originStatus).toBe(200);
  });

  it("joins 402 offer creation, exact XLM payment and 200 retry by offerId and requestId", () => {
    const txHash = "a1".repeat(32);
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_402",
        offerId: "ofr_xlm_1",
        identityId: "idt_agent",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 1,
        originStatus: null,
        latencyMs: 3,
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:04.000Z",
        requestId: "req_retry_paid",
        offerId: "ofr_xlm_1",
        identityId: "idt_agent",
        rail: "exact",
        amount: "50000000",
        asset: STELLAR_TESTNET_XLM,
        creditedCredits: 10000,
        transaction: txHash,
      },
      {
        type: "request",
        at: "2026-11-28T10:00:04.100Z",
        requestId: "req_retry_paid",
        offerId: "ofr_xlm_1",
        identityId: "idt_agent",
        route: "GET /v1/search",
        decision: "allow_credit",
        credits: 1,
        originStatus: 200,
        latencyMs: 18,
      },
    ]);

    expect(trails).toHaveLength(1);
    const trail = trails[0] as OfferFlowTrail;
    expect(trail.kind).toBe("offer");
    expect(trail.offerId).toBe("ofr_xlm_1");
    expect(trail.initialRequest?.requestId).toBe("req_402");
    expect(trail.payment?.requestId).toBe("req_retry_paid");
    expect(trail.servedRequests).toHaveLength(1);
    expect(trail.servedRequests[0]?.requestId).toBe("req_retry_paid");
    expect(trail.servedRequests[0]?.originStatus).toBe(200);
    expect(deriveOfferStatus(trail)).toBe("completed");

    const described = describePayment(trail.payment!, defaultAssetDirectory());
    expect(described.railLabel).toBe("exact");
    expect(described.assetCode).toBe("XLM");
    expect(described.formattedAmount).toBe("5.00");
    expect(described.transactionLabel).toBe("a1a1a1a1…a1a1a1");
    expect(described.explorerUrl).toBe(`https://stellar.expert/explorer/testnet/tx/${txHash}`);
  });

  it("keeps aggregate-balance allow_credit separate without attributing it to an offer", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_402",
        offerId: "ofr_1",
        identityId: "idt_agent",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 1,
        originStatus: null,
        latencyMs: 2,
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:02.000Z",
        requestId: "req_pay",
        offerId: "ofr_1",
        identityId: "idt_agent",
        rail: "exact",
        amount: "5000000",
        asset: STELLAR_TESTNET_USDC,
        creditedCredits: 10000,
        transaction: "bb".repeat(32),
      },
      {
        type: "request",
        at: "2026-11-28T10:00:05.000Z",
        requestId: "req_balance_debit",
        identityId: "idt_agent",
        route: "GET /v1/search",
        decision: "allow_credit",
        credits: 1,
        originStatus: 200,
        latencyMs: 9,
      },
    ]);

    expect(trails).toHaveLength(2);
    const debit = trails[0] as RequestFlowTrail;
    expect(debit.kind).toBe("request");
    expect(debit.requestId).toBe("req_balance_debit");
    expect(debit.decision).toBe("allow_credit");

    const offer = trails[1] as OfferFlowTrail;
    expect(offer.offerId).toBe("ofr_1");
    expect(offer.servedRequests).toHaveLength(0);
    expect(deriveOfferStatus(offer)).toBe("paid");
  });

  it("settles only the paid offer when an identity holds two offers", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_a",
        offerId: "ofr_A",
        identityId: "idt_two",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 2,
      },
      {
        type: "request",
        at: "2026-11-28T10:00:02.000Z",
        requestId: "req_b",
        offerId: "ofr_B",
        identityId: "idt_two",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 2,
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:03.000Z",
        requestId: "req_pay_a",
        offerId: "ofr_A",
        identityId: "idt_two",
        rail: "exact",
        amount: "5000000",
        asset: STELLAR_TESTNET_USDC,
        creditedCredits: 10000,
        transaction: "cc".repeat(32),
      },
    ]);

    expect(trails).toHaveLength(2);
    const offerA = trails.find((t) => t.kind === "offer" && t.offerId === "ofr_A") as OfferFlowTrail;
    const offerB = trails.find((t) => t.kind === "offer" && t.offerId === "ofr_B") as OfferFlowTrail;
    expect(deriveOfferStatus(offerA)).toBe("paid");
    expect(offerA.payment).toBeDefined();
    expect(deriveOfferStatus(offerB)).toBe("waiting_payment");
    expect(offerB.payment).toBeUndefined();
  });

  it("deduplicates Pix payment when webhook and poll race and omits stellar.expert link", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_402_pix",
        offerId: "ofr_pix",
        identityId: "idt_pix",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 4,
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:05.000Z",
        requestId: "req_webhook",
        offerId: "ofr_pix",
        identityId: "idt_pix",
        rail: "pix",
        amount: "290",
        asset: "BRL",
        creditedCredits: 10000,
        transaction: "pix:pix_char_race123",
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:05.050Z",
        requestId: "req_poll",
        offerId: "ofr_pix",
        identityId: "idt_pix",
        rail: "pix",
        amount: "290",
        asset: "BRL",
        creditedCredits: 10000,
        transaction: "pix:pix_char_race123",
      },
    ]);

    expect(trails).toHaveLength(1);
    const trail = trails[0] as OfferFlowTrail;
    expect(trail.payment?.requestId).toBe("req_webhook");
    expect(deriveOfferStatus(trail)).toBe("paid");

    const described = describePayment(trail.payment!);
    expect(described.railLabel).toBe("pix");
    expect(described.assetCode).toBe("BRL");
    expect(described.formattedAmount).toBe("R$ 2,90");
    expect(described.transactionLabel).toBe("pix:pix_char_race123");
    expect(described.explorerUrl).toBeUndefined();
  });

  it("tracks settlement_pending and payment_refused attempts before final settlement", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_402",
        offerId: "ofr_pend",
        identityId: "idt_pend",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 2,
      },
      {
        type: "request",
        at: "2026-11-28T10:00:02.000Z",
        requestId: "req_ref_1",
        offerId: "ofr_pend",
        identityId: "idt_pend",
        route: "GET /v1/search",
        decision: "payment_refused",
        errorReason: "settlement_pending",
        credits: 2,
        originStatus: null,
        latencyMs: 110,
      },
    ]);

    let trail = trails[0] as OfferFlowTrail;
    expect(deriveOfferStatus(trail)).toBe("pending_settlement");
    expect(trail.refusals).toHaveLength(1);
    expect(trail.refusals[0]?.errorReason).toBe("settlement_pending");

    const afterSettle = applyLiveEvent(trails, {
      type: "payment",
      at: "2026-11-28T10:00:06.000Z",
      requestId: "req_ok",
      offerId: "ofr_pend",
      identityId: "idt_pend",
      rail: "exact",
      amount: "50000000",
      asset: STELLAR_TESTNET_XLM,
      creditedCredits: 10000,
      transaction: "dd".repeat(32),
    });
    trail = afterSettle[0] as OfferFlowTrail;
    expect(trail.refusals).toHaveLength(1);
    expect(deriveOfferStatus(trail)).toBe("paid");
  });

  it("tracks origin 5xx refunds both standalone and on paid offer retries", () => {
    const standalone = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_500",
        identityId: "idt_err",
        route: "GET /v1/search",
        decision: "refunded",
        credits: 0,
        originStatus: 500,
        latencyMs: 42,
      },
    ]);
    expect(standalone).toHaveLength(1);
    const reqTrail = standalone[0] as RequestFlowTrail;
    expect(reqTrail.decision).toBe("refunded");
    expect(reqTrail.originStatus).toBe(500);

    const onOffer = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_402",
        offerId: "ofr_5xx",
        identityId: "idt_err",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 2,
      },
      {
        type: "payment",
        at: "2026-11-28T10:00:03.000Z",
        requestId: "req_paid_502",
        offerId: "ofr_5xx",
        identityId: "idt_err",
        rail: "exact",
        amount: "5000000",
        asset: STELLAR_TESTNET_USDC,
        creditedCredits: 10000,
        transaction: "ee".repeat(32),
      },
      {
        type: "request",
        at: "2026-11-28T10:00:03.200Z",
        requestId: "req_paid_502",
        offerId: "ofr_5xx",
        identityId: "idt_err",
        route: "GET /v1/search",
        decision: "refunded",
        credits: 0,
        originStatus: 502,
        latencyMs: 200,
      },
    ]);
    const offerTrail = onOffer[0] as OfferFlowTrail;
    expect(deriveOfferStatus(offerTrail)).toBe("refunded");
    expect(offerTrail.servedRequests[0]?.originStatus).toBe(502);
  });

  it("leaves missing amounts empty instead of zeroing and resolves pubnet contracts from offers", () => {
    expect(formatAtomic7(undefined)).toBe("");
    expect(formatAtomic7("")).toBe("");
    expect(formatAtomic7("5000000")).toBe("0.50");
    expect(formatAtomic7("50000000")).toBe("5.00");
    expect(formatAtomic7("1234567")).toBe("0.1234567");
    expect(formatBrlCents(undefined)).toBe("");
    expect(formatBrlCents("290")).toBe("R$ 2,90");

    const dir = extendAssetDirectory(defaultAssetDirectory(), [
      {
        network: "stellar:pubnet",
        asset: "CCUSTOMPUBNETUSDC",
        xlmAsset: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
      },
    ]);
    const described = describePayment(
      {
        at: "2026-11-28T10:00:00.000Z",
        rail: "exact",
        asset: "CCUSTOMPUBNETUSDC",
        transaction: "ff".repeat(32),
      },
      dir,
    );
    expect(described.assetCode).toBe("USDC");
    expect(described.formattedAmount).toBe("");
    expect(described.explorerUrl).toBe(
      `https://stellar.expert/explorer/public/tx/${"ff".repeat(32)}`,
    );
  });

  it("filters trails by identity and status category", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:00:01.000Z",
        requestId: "req_1",
        identityId: "idt_one",
        route: "GET /v1/search",
        decision: "allow_free",
        credits: 1,
        originStatus: 200,
        latencyMs: 5,
      },
      {
        type: "request",
        at: "2026-11-28T10:00:02.000Z",
        requestId: "req_2",
        offerId: "ofr_2",
        identityId: "idt_two",
        route: "GET /v1/search",
        decision: "payment_required",
        credits: 2,
        originStatus: null,
        latencyMs: 3,
      },
    ]);

    expect(filterFlowTrails(trails, { identity: "idt_one", status: "" })).toHaveLength(1);
    expect(filterFlowTrails(trails, { identity: "", status: "waiting" })).toHaveLength(1);
    expect(filterFlowTrails(trails, { identity: "", status: "allow_free" })).toHaveLength(1);
  });

  it("preserves the generic (unmatched) route label and keeps malformed settle receipts refused without payment", () => {
    const trails = fold([
      {
        type: "request",
        at: "2026-11-28T10:01:00.000Z",
        requestId: "req_unmatched_free",
        identityId: "idt_u",
        route: "(unmatched)",
        decision: "allow_free",
        credits: 1,
        originStatus: 200,
        latencyMs: 7,
      },
      {
        type: "request",
        at: "2026-11-28T10:01:01.000Z",
        requestId: "req_unmatched_402",
        offerId: "ofr_unmatched",
        identityId: "idt_u",
        route: "(unmatched)",
        decision: "payment_required",
        credits: 1,
        originStatus: null,
        latencyMs: 3,
      },
      {
        type: "request",
        at: "2026-11-28T10:01:02.000Z",
        requestId: "req_unmatched_bad_tx",
        offerId: "ofr_unmatched",
        identityId: "idt_u",
        route: "(unmatched)",
        decision: "payment_refused",
        errorReason: "unexpected_settle_error",
        credits: 1,
        originStatus: null,
        latencyMs: 25,
      },
    ]);

    expect(trails).toHaveLength(2);
    const offerTrail = trails[0] as OfferFlowTrail;
    const freeTrail = trails[1] as RequestFlowTrail;
    expect(freeTrail.route).toBe("(unmatched)");
    expect(offerTrail.route).toBe("(unmatched)");
    expect(offerTrail.payment).toBeUndefined();
    expect(deriveOfferStatus(offerTrail)).toBe("refused");
    expect(offerTrail.refusals[0]?.errorReason).toBe("unexpected_settle_error");
    expect(filterFlowTrails(trails, { identity: "", status: "refused" })).toHaveLength(1);

    expect(stellarExplorerUrl("not-a-64-hex-hash", "stellar:testnet")).toBeUndefined();
    expect(stellarExplorerUrl("0x" + "cd".repeat(32), "stellar:testnet")).toBeUndefined();
    expect(stellarExplorerUrl("pix:pix_char_abc123", "stellar:testnet")).toBeUndefined();
    expect(stellarExplorerUrl("aa".repeat(32), "eip155:1")).toBeUndefined();
    expect(stellarExplorerUrl("aa".repeat(32), "stellar:testnet")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${"aa".repeat(32)}`,
    );

    // Even if a non-exact rail ever carried a 64-hex string, stellar.expert is exact-only.
    const pixWithHex = describePayment(
      {
        at: "2026-11-28T10:01:03.000Z",
        rail: "pix",
        asset: "BRL",
        amount: "290",
        transaction: "aa".repeat(32),
      },
      defaultAssetDirectory(),
      "stellar:testnet",
    );
    expect(pixWithHex.explorerUrl).toBeUndefined();

    const longPixId = `pix:pix_char_${"A9".repeat(32)}`;
    expect(formatTransactionLabel("pix", longPixId)).toBe("pix:pix_char_A9A9A9A…A9A9A9A9");
  });

  it("derives status and timestamps from temporal order across all permutations", () => {
    const req402: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:01.000Z",
      requestId: "req_402",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      route: "GET /v1/search",
      decision: "payment_required",
      credits: 2,
      originStatus: null,
      latencyMs: 3,
    };
    const paid: LiveEvent = {
      type: "payment",
      at: "2026-11-29T15:00:20.000Z",
      requestId: "req_pay",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      rail: "exact",
      amount: "50000000",
      asset: STELLAR_TESTNET_XLM,
      creditedCredits: 10000,
      transaction: "a1".repeat(32),
    };
    const allowAt30: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:30.000Z",
      requestId: "req_allow_30",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      route: "GET /v1/search",
      decision: "allow_credit",
      credits: 2,
      originStatus: 200,
      latencyMs: 12,
    };
    const refundAt40: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:40.000Z",
      requestId: "req_refund_40",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      route: "GET /v1/search",
      decision: "refunded",
      credits: 0,
      originStatus: 500,
      latencyMs: 15,
    };

    for (const order of permutations([req402, paid, allowAt30, refundAt40])) {
      const trails = fold(order);
      expect(trails).toHaveLength(1);
      const trail = trails[0] as OfferFlowTrail;
      expect(deriveOfferStatus(trail)).toBe("refunded");
      expect(trail.startedAt).toBe("2026-11-29T15:00:01.000Z");
      expect(trail.updatedAt).toBe("2026-11-29T15:00:40.000Z");
      expect(trail.servedRequests.map((r) => r.requestId)).toEqual([
        "req_allow_30",
        "req_refund_40",
      ]);
      expect(trail.payment?.requestId).toBe("req_pay");
    }

    // Reverse temporal order: refunded at 15:00:30 followed by allow_credit at 15:00:40 -> completed.
    const refundAt30: LiveEvent = { ...refundAt40, at: "2026-11-29T15:00:30.000Z", requestId: "req_refund_30" };
    const allowAt40: LiveEvent = { ...allowAt30, at: "2026-11-29T15:00:40.000Z", requestId: "req_allow_40" };
    for (const order of permutations([req402, paid, refundAt30, allowAt40])) {
      const trail = fold(order)[0] as OfferFlowTrail;
      expect(deriveOfferStatus(trail)).toBe("completed");
      expect(trail.startedAt).toBe("2026-11-29T15:00:01.000Z");
      expect(trail.updatedAt).toBe("2026-11-29T15:00:40.000Z");
      expect(trail.servedRequests.map((r) => r.requestId)).toEqual([
        "req_refund_30",
        "req_allow_40",
      ]);
    }

    // Newer payment_refused + older settlement_pending -> never regresses status or clock.
    const pendingOlder: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:10.000Z",
      requestId: "req_pend_10",
      offerId: "ofr_ref_perm",
      identityId: "idt_perm",
      decision: "payment_refused",
      errorReason: "settlement_pending",
    };
    const refusedNewer: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:20.000Z",
      requestId: "req_ref_20",
      offerId: "ofr_ref_perm",
      identityId: "idt_perm",
      decision: "payment_refused",
      errorReason: "insufficient_funds",
    };
    for (const order of permutations([pendingOlder, refusedNewer])) {
      const trail = fold(order)[0] as OfferFlowTrail;
      expect(deriveOfferStatus(trail)).toBe("refused");
      expect(trail.startedAt).toBe("2026-11-29T15:00:10.000Z");
      expect(trail.updatedAt).toBe("2026-11-29T15:00:20.000Z");
      expect(trail.refusals.map((r) => r.requestId)).toEqual(["req_pend_10", "req_ref_20"]);
    }

    // Confirmed settlement never regresses when refusal or settlement_pending arrives later or with newer timestamp.
    const lateRefusal: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:25.000Z",
      requestId: "req_late_ref",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      decision: "payment_refused",
      errorReason: "settlement_pending",
    };
    for (const order of permutations([req402, paid, lateRefusal])) {
      const trail = fold(order)[0] as OfferFlowTrail;
      expect(deriveOfferStatus(trail)).toBe("paid");
      expect(trail.payment?.transaction).toBe("a1".repeat(32));
    }

    // 402 -> payment -> allow_free (refilled quota with same offerId) marks trail as completed.
    const allowFreeOnOffer: LiveEvent = {
      type: "request",
      at: "2026-11-29T15:00:35.000Z",
      requestId: "req_free_retry",
      offerId: "ofr_perm_1",
      identityId: "idt_perm",
      route: "GET /v1/search",
      decision: "allow_free",
      credits: 2,
      originStatus: 200,
      latencyMs: 9,
    };
    for (const order of permutations([req402, paid, allowFreeOnOffer])) {
      const trail = fold(order)[0] as OfferFlowTrail;
      expect(deriveOfferStatus(trail)).toBe("completed");
    }
  });

  it("caps per-offer attempts while keeping settlement, final state, and deduplication", () => {
    let trails: FlowTrail[] = [];
    for (let i = 0; i < 15_000; i += 1) {
      trails = applyLiveEvent(trails, {
        type: "request",
        at: `2026-11-29T15:00:${String(Math.floor(i / 1000)).padStart(2, "0")}.${String(i % 1000).padStart(3, "0")}Z`,
        requestId: `req_spam_${i}`,
        offerId: "ofr_flood",
        identityId: "idt_flood",
        decision: "payment_refused",
        errorReason: i === 14_999 ? "settlement_pending" : "insufficient_funds",
      });
    }

    expect(trails).toHaveLength(1);
    let offer = trails[0] as OfferFlowTrail;
    expect(offer.refusals).toHaveLength(MAX_TRAIL_ATTEMPTS);
    expect(offer.omittedRefusals).toBe(15_000 - MAX_TRAIL_ATTEMPTS);
    expect(offer.refusals.at(-1)?.requestId).toBe("req_spam_14999");
    expect(deriveOfferStatus(offer)).toBe("pending_settlement");

    // Duplicate of the FIRST (already evicted) refusal must NOT inflate omitted count.
    trails = applyLiveEvent(trails, {
      type: "request",
      at: "2026-11-29T15:00:00.000Z",
      requestId: "req_spam_0",
      offerId: "ofr_flood",
      identityId: "idt_flood",
      decision: "payment_refused",
      errorReason: "insufficient_funds",
    });
    // Duplicate of a middle evicted refusal must also NOT inflate omitted count.
    trails = applyLiveEvent(trails, {
      type: "request",
      at: "2026-11-29T15:00:07.500Z",
      requestId: "req_spam_7500",
      offerId: "ofr_flood",
      identityId: "idt_flood",
      decision: "payment_refused",
      errorReason: "insufficient_funds",
    });
    offer = trails[0] as OfferFlowTrail;
    expect(offer.refusals).toHaveLength(MAX_TRAIL_ATTEMPTS);
    expect(offer.omittedRefusals).toBe(15_000 - MAX_TRAIL_ATTEMPTS);

    // Duplicate of a retained refusal must be ignored without inflating omitted count.
    trails = applyLiveEvent(trails, {
      type: "request",
      at: "2026-11-29T15:00:14.999Z",
      requestId: "req_spam_14999",
      offerId: "ofr_flood",
      identityId: "idt_flood",
      decision: "payment_refused",
      errorReason: "settlement_pending",
    });
    offer = trails[0] as OfferFlowTrail;
    expect(offer.refusals).toHaveLength(MAX_TRAIL_ATTEMPTS);
    expect(offer.omittedRefusals).toBe(15_000 - MAX_TRAIL_ATTEMPTS);

    // Settlement and served retry still attach and drive final state cleanly.
    trails = applyLiveEvent(trails, {
      type: "payment",
      at: "2026-11-29T15:00:20.000Z",
      requestId: "req_paid",
      offerId: "ofr_flood",
      identityId: "idt_flood",
      rail: "exact",
      amount: "5000000",
      asset: STELLAR_TESTNET_USDC,
      creditedCredits: 10000,
      transaction: "ab".repeat(32),
    });
    expect(deriveOfferStatus(trails[0] as OfferFlowTrail)).toBe("paid");

    for (let i = 0; i < MAX_TRAIL_ATTEMPTS + 5; i += 1) {
      trails = applyLiveEvent(trails, {
        type: "request",
        at: `2026-11-29T15:01:${String(i).padStart(2, "0")}.000Z`,
        requestId: `req_srv_${i}`,
        offerId: "ofr_flood",
        identityId: "idt_flood",
        decision: i === MAX_TRAIL_ATTEMPTS + 4 ? "refunded" : "allow_credit",
        originStatus: i === MAX_TRAIL_ATTEMPTS + 4 ? 502 : 200,
      });
    }
    offer = trails[0] as OfferFlowTrail;
    expect(offer.servedRequests).toHaveLength(MAX_TRAIL_ATTEMPTS);
    expect(offer.omittedServedRequests).toBe(5);
    expect(deriveOfferStatus(offer)).toBe("refunded");
    expect(offer.payment?.transaction).toBe("ab".repeat(32));

    // Repeating the FIRST (evicted) served attempt must keep omittedServedRequests at 5.
    trails = applyLiveEvent(trails, {
      type: "request",
      at: "2026-11-29T15:01:00.000Z",
      requestId: "req_srv_0",
      offerId: "ofr_flood",
      identityId: "idt_flood",
      decision: "allow_credit",
      originStatus: 200,
    });
    offer = trails[0] as OfferFlowTrail;
    expect(offer.servedRequests).toHaveLength(MAX_TRAIL_ATTEMPTS);
    expect(offer.omittedServedRequests).toBe(5);

    // Reverse arrival order (newest first -> oldest last) also retains newest 20 and survives replay of first.
    let reverseTrails: FlowTrail[] = [];
    for (let i = 14_999; i >= 0; i -= 1) {
      reverseTrails = applyLiveEvent(reverseTrails, {
        type: "request",
        at: `2026-11-29T15:00:${String(Math.floor(i / 1000)).padStart(2, "0")}.${String(i % 1000).padStart(3, "0")}Z`,
        requestId: `req_spam_${i}`,
        offerId: "ofr_flood_rev",
        identityId: "idt_flood",
        decision: "payment_refused",
        errorReason: i === 14_999 ? "settlement_pending" : "insufficient_funds",
      });
    }
    reverseTrails = applyLiveEvent(reverseTrails, {
      type: "request",
      at: "2026-11-29T15:00:00.000Z",
      requestId: "req_spam_0",
      offerId: "ofr_flood_rev",
      identityId: "idt_flood",
      decision: "payment_refused",
      errorReason: "insufficient_funds",
    });
    const revOffer = reverseTrails[0] as OfferFlowTrail;
    expect(revOffer.refusals.map((r) => r.requestId)).toEqual(offer.refusals.map((r) => r.requestId));
    expect(revOffer.omittedRefusals).toBe(15_000 - MAX_TRAIL_ATTEMPTS);
    expect(revOffer.refusalFilter?.length).toBe(64);
  });

  it("breaks timestamp ties deterministically across all permutations and invalid/missing cases", () => {
    const tieCases: Array<{ label: string; aAt: unknown; bAt: unknown }> = [
      { label: "identical ISO", aAt: "2026-11-29T15:00:00.000Z", bAt: "2026-11-29T15:00:00.000Z" },
      { label: "same instant different tz", aAt: "2026-11-29T15:00:00.000Z", bAt: "2026-11-29T12:00:00.000-03:00" },
      { label: "two invalid", aAt: "1", bAt: "2026-02-30T12:00:00.000Z" },
      { label: "two missing", aAt: undefined, bAt: undefined },
      { label: "invalid and missing", aAt: "2026-02-30T12:00:00.000Z", bAt: undefined },
      { label: "missing and invalid", aAt: undefined, bAt: "1" },
    ];

    for (const tc of tieCases) {
      // 1) Served tie: refunded beats allow_credit (and allow_free) even when allow_credit has a larger requestId.
      const allowCredit: LiveEvent = {
        type: "request",
        at: tc.aAt as string,
        requestId: "req_z_allow",
        offerId: "ofr_tie_srv",
        identityId: "idt_tie",
        decision: "allow_credit",
        originStatus: 200,
      };
      const refunded: LiveEvent = {
        type: "request",
        at: tc.bAt as string,
        requestId: "req_a_refund",
        offerId: "ofr_tie_srv",
        identityId: "idt_tie",
        decision: "refunded",
        originStatus: 502,
      };
      for (const order of permutations([allowCredit, refunded])) {
        const trail = fold(order)[0] as OfferFlowTrail;
        expect(deriveOfferStatus(trail), tc.label).toBe("refunded");
        expect(trail.servedRequests.map((r) => r.requestId)).toEqual(["req_z_allow", "req_a_refund"]);
      }

      // Direct deriveOfferStatus on manually ordered arrays must also agree.
      const [forwardTrail, reverseTrail] = permutations([allowCredit, refunded]).map(
        (order) => fold(order)[0] as OfferFlowTrail,
      );
      expect(deriveOfferStatus({ ...forwardTrail!, servedRequests: [...forwardTrail!.servedRequests].reverse() })).toBe(
        "refunded",
      );
      expect(reverseTrail!.servedRequests).toEqual(forwardTrail!.servedRequests);

      // 1b) Served tie: refunded also beats allow_free when allow_free has a larger requestId.
      const allowFree: LiveEvent = {
        type: "request",
        at: tc.aAt as string,
        requestId: "req_z_free",
        offerId: "ofr_tie_free",
        identityId: "idt_tie",
        decision: "allow_free",
        originStatus: 200,
      };
      const refundedFree: LiveEvent = {
        ...refunded,
        offerId: "ofr_tie_free",
        requestId: "req_a_refund_free",
      };
      for (const order of permutations([allowFree, refundedFree])) {
        const trail = fold(order)[0] as OfferFlowTrail;
        expect(deriveOfferStatus(trail), `${tc.label} (free)`).toBe("refunded");
      }

      // 1c) Payment tie: racing payments with tied timestamps converge deterministically.
      const payA: LiveEvent = {
        type: "payment",
        at: tc.aAt as string,
        requestId: "req_pay_z",
        offerId: "ofr_tie_pay",
        identityId: "idt_tie",
        rail: "pix",
        amount: "290",
        asset: "BRL",
        creditedCredits: 10000,
        transaction: "pix:pix_char_alpha",
      };
      const payB: LiveEvent = {
        ...payA,
        at: tc.bAt as string,
        requestId: "req_pay_a",
        transaction: "pix:pix_char_beta",
      };
      const [payPerm1, payPerm2] = permutations([payA, payB]).map((order) => fold(order)[0] as OfferFlowTrail);
      expect(payPerm1!.payment?.transaction).toBe("pix:pix_char_alpha");
      expect(payPerm2!.payment?.transaction).toBe("pix:pix_char_alpha");
      expect(payPerm1!.startedAt).toBe(payPerm2!.startedAt);
      expect(payPerm1!.updatedAt).toBe(payPerm2!.updatedAt);

      // 2) Refusal tie: definitive refusal beats settlement_pending even when pending has a larger requestId.
      const pending: LiveEvent = {
        type: "request",
        at: tc.aAt as string,
        requestId: "req_z_pending",
        offerId: "ofr_tie_ref",
        identityId: "idt_tie",
        decision: "payment_refused",
        errorReason: "settlement_pending",
      };
      const refused: LiveEvent = {
        type: "request",
        at: tc.bAt as string,
        requestId: "req_a_refused",
        offerId: "ofr_tie_ref",
        identityId: "idt_tie",
        decision: "payment_refused",
        errorReason: "insufficient_funds",
      };
      for (const order of permutations([pending, refused])) {
        const trail = fold(order)[0] as OfferFlowTrail;
        expect(deriveOfferStatus(trail), tc.label).toBe("refused");
        expect(trail.refusals.map((r) => r.requestId)).toEqual(["req_z_pending", "req_a_refused"]);
      }

      // 3) Same-precedence tie breaks deterministically by requestId and keeps startedAt/updatedAt invariant.
      const allowA: LiveEvent = {
        type: "request",
        at: tc.aAt as string,
        requestId: "req_same_a",
        offerId: "ofr_tie_id",
        identityId: "idt_tie",
        decision: "allow_credit",
        originStatus: 200,
      };
      const allowB: LiveEvent = {
        type: "request",
        at: tc.bAt as string,
        requestId: "req_same_b",
        offerId: "ofr_tie_id",
        identityId: "idt_tie",
        decision: "allow_credit",
        originStatus: 200,
      };
      const [perm1, perm2] = permutations([allowA, allowB]).map((order) => fold(order)[0] as OfferFlowTrail);
      expect(perm1!.servedRequests.map((r) => r.requestId)).toEqual(["req_same_a", "req_same_b"]);
      expect(perm2!.servedRequests.map((r) => r.requestId)).toEqual(["req_same_a", "req_same_b"]);
      expect(perm1!.startedAt).toBe(perm2!.startedAt);
      expect(perm1!.updatedAt).toBe(perm2!.updatedAt);
    }
  });

  it("validates SSE frames strictly, discards invalid fields, and keeps missing values empty", () => {
    expect(parseLiveEvent(null)).toBeNull();
    expect(parseLiveEvent([])).toBeNull();
    expect(parseLiveEvent({ type: "unknown" })).toBeNull();

    // Non-string transaction (`5`), array-wrapped amount (`["50000000"]`), and HTML marker hash.
    const badTxFrame = parseLiveEvent({
      type: "payment",
      at: "2026-11-29T15:10:00.000Z",
      offerId: "ofr_bad_tx",
      identityId: "idt_safe",
      rail: "exact",
      asset: STELLAR_TESTNET_XLM,
      amount: ["50000000"],
      transaction: 5,
      creditedCredits: "10000",
    });
    expect(badTxFrame).not.toBeNull();
    expect(badTxFrame?.transaction).toBeUndefined();
    expect(badTxFrame?.amount).toBeUndefined();
    expect(badTxFrame?.creditedCredits).toBeUndefined();
    expect(badTxFrame?.asset).toBe(STELLAR_TESTNET_XLM);

    const htmlTxFrame = parseLiveEvent({
      type: "payment",
      at: "2026-11-29T15:10:01.000Z",
      offerId: "ofr_html_tx",
      identityId: "idt_safe",
      rail: "exact",
      asset: STELLAR_TESTNET_XLM,
      amount: 50000000,
      transaction: "MARKER<script>alert(1)</script>",
    });
    expect(htmlTxFrame?.transaction).toBeUndefined();
    expect(htmlTxFrame?.amount).toBe("50000000");

    const trails = fold([badTxFrame!, htmlTxFrame!]);
    expect(trails).toHaveLength(2);
    const badTrail = trails.find((t) => t.kind === "offer" && t.offerId === "ofr_bad_tx") as OfferFlowTrail;
    const htmlTrail = trails.find((t) => t.kind === "offer" && t.offerId === "ofr_html_tx") as OfferFlowTrail;
    const badDescribed = describePayment(badTrail.payment!);
    expect(badDescribed.assetCode).toBe("XLM");
    expect(badDescribed.formattedAmount).toBe("");
    expect(badDescribed.transactionLabel).toBe("");
    expect(badDescribed.transaction).toBeUndefined();
    expect(badDescribed.explorerUrl).toBeUndefined();

    const htmlDescribed = describePayment(htmlTrail.payment!);
    expect(htmlDescribed.formattedAmount).toBe("5.00");
    expect(htmlDescribed.transactionLabel).toBe("");
    expect(htmlDescribed.transaction).toBeUndefined();

    // Direct formatting guards against coerced arrays/numbers and non-rail hashes.
    expect(formatAtomic7(["50000000"] as unknown as string)).toBe("");
    expect(formatBrlCents(["290"] as unknown as string)).toBe("");
    expect(shortId(5 as unknown as string)).toBe("");
    expect(formatTransactionLabel("exact", "not-hex")).toBe("");
    expect(formatTransactionLabel("pix", "aa".repeat(32))).toBe("");
    expect(formatTransactionLabel("pix", "pix:pix_char_valid123")).toBe("pix:pix_char_valid123");

    // Pix without asset must not infer "BRL".
    const pixNoAsset = describePayment({
      at: "2026-11-29T15:10:02.000Z",
      rail: "pix",
      amount: "290",
    });
    expect(pixNoAsset.assetCode).toBe("");
    expect(pixNoAsset.formattedAmount).toBe("R$ 2,90");

    // Omitted originStatus stays undefined (never becomes null).
    const omittedOrigin = parseLiveEvent({
      type: "request",
      at: "2026-11-29T15:10:03.000Z",
      requestId: "req_omitted",
      identityId: "idt_safe",
      decision: "refunded",
    });
    expect(omittedOrigin?.originStatus).toBeUndefined();

    const explicitNullOrigin = parseLiveEvent({
      type: "request",
      at: "2026-11-29T15:10:04.000Z",
      requestId: "req_null",
      identityId: "idt_safe",
      decision: "refunded",
      originStatus: null,
    });
    expect(explicitNullOrigin?.originStatus).toBeNull();

    // Strict ISO-8601 timestamp validation: rejects `"1"` and invalid calendar dates like Feb 30.
    const invalidTimes = [
      "1",
      "2026-02-30T12:00:00.000Z",
      "2026-02-29T12:00:00.000Z",
      "2026-04-31T12:00:00.000Z",
      "2026-13-01T12:00:00.000Z",
      "2026-11-29",
      "2026-11-29T12:00:00",
      "2026-11-29 12:00:00.000Z",
      "2026-11-29T24:00:00.000Z",
      " 2026-11-29T12:00:00.000Z ",
    ];
    for (const badAt of invalidTimes) {
      expect(parseIsoMs(badAt), badAt).toBeNull();
      const parsed = parseLiveEvent({
        type: "request",
        at: badAt,
        requestId: "req_bad_at",
        identityId: "idt_safe",
        decision: "allow_free",
      });
      expect(parsed?.at, badAt).toBe("");
    }

    expect(parseIsoMs("2024-02-29T12:00:00.000Z")).not.toBeNull();
    expect(parseIsoMs("2026-11-29T12:00:00.000-03:00")).toBe(
      parseIsoMs("2026-11-29T15:00:00.000Z"),
    );
    expect(formatIsoClock("2026-11-29T12:00:00.000-03:00")).toBe("15:00:00");
    expect(formatIsoClock("2026-02-30T12:00:00.000Z")).toBe("");
  });
});
