import { describe, expect, it } from "vitest";
import type { LiveEvent } from "./api";
import {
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
  formatTransactionLabel,
  stellarExplorerUrl,
  type FlowTrail,
  type OfferFlowTrail,
  type RequestFlowTrail,
} from "./flow";

function fold(events: LiveEvent[]): FlowTrail[] {
  return events.reduce<FlowTrail[]>(applyLiveEvent, []);
}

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
});
