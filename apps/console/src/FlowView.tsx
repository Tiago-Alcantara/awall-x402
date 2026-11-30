import { Fragment, useState } from "react";
import type { Copy } from "./i18n";
import {
  deriveOfferStatus,
  describePayment,
  filterFlowTrails,
  formatIsoClock,
  shortId,
  type AssetDirectory,
  type FlowStatusCategory,
  type FlowTrail,
  type OfferFlowTrail,
  type OfferTrailStatus,
  type RequestFlowTrail,
} from "./flow";

type FlowProps = {
  trails: FlowTrail[];
  error: string;
  assets: AssetDirectory;
  onClear: () => void;
  onNavigateIdentity: (identityId: string) => void;
  t: Copy;
};

const OFFER_STATUS_TONE: Record<OfferTrailStatus, string> = {
  waiting_payment: "payment_required",
  pending_settlement: "wait",
  refused: "bad",
  paid: "paid",
  completed: "allow_free",
  refunded: "refunded",
};

function formatClock(iso: string): string {
  return formatIsoClock(iso);
}

function StepArrow() {
  return (
    <span className="flow-arrow" aria-hidden="true">
      →
    </span>
  );
}

function originStatusLabel(
  originStatus: number | null | undefined,
  isRefunded: boolean,
  unreachableLabel: string,
): string {
  if (typeof originStatus === "number") return `HTTP ${originStatus}`;
  if (originStatus === null && isRefunded) return unreachableLabel;
  return "";
}

function RequestTrailTrack({ trail, t }: { trail: RequestFlowTrail; t: Copy }) {
  const isRefunded = trail.decision === "refunded";
  const isRefused = trail.decision === "payment_refused";
  const isCredit = trail.decision === "allow_credit";
  const originLabel = originStatusLabel(
    trail.originStatus,
    isRefunded,
    t.flow.originUnreachable,
  );
  const updatedClock = formatClock(trail.updatedAt);

  return (
    <div className="flow-track">
      <div className="flow-step">
        <span className="flow-step-kicker">{t.flow.stepAttempt}</span>
        <strong className="mono" title={trail.requestId}>
          {shortId(trail.requestId)}
        </strong>
        {trail.route && <span className="flow-meta">{trail.route}</span>}
        {updatedClock && <span className="flow-meta mono">{updatedClock}</span>}
      </div>

      <StepArrow />

      {isRefused ? (
        <div className="flow-step tone-bad">
          <span className="flow-step-kicker">{t.flow.stepRefused}</span>
          <strong>{trail.decision}</strong>
          {trail.errorReason && <span className="flow-meta mono">{trail.errorReason}</span>}
          {typeof trail.latencyMs === "number" && (
            <span className="flow-meta mono">{trail.latencyMs}ms</span>
          )}
        </div>
      ) : isRefunded ? (
        <>
          {(originLabel || typeof trail.latencyMs === "number") && (
            <>
              <div className="flow-step tone-bad">
                <span className="flow-step-kicker">{t.flow.stepOrigin}</span>
                {originLabel && <strong>{originLabel}</strong>}
                {typeof trail.latencyMs === "number" && (
                  <span className="flow-meta mono">{trail.latencyMs}ms</span>
                )}
              </div>
              <StepArrow />
            </>
          )}
          <div className="flow-step tone-bad">
            <span className="flow-step-kicker">{t.flow.stepRefund}</span>
            <strong>refunded</strong>
            {typeof trail.credits === "number" && (
              <span className="flow-meta mono">{t.flow.creditsCharged(trail.credits)}</span>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={`flow-step ${isCredit ? "tone-good" : "tone-free"}`}>
            <span className="flow-step-kicker">
              {isCredit ? t.flow.stepBalance : t.flow.stepFree}
            </span>
            <strong>{trail.decision}</strong>
            {isCredit && <span className="flow-meta">{t.flow.noOffer}</span>}
            {typeof trail.credits === "number" && (
              <span className="flow-meta mono">{t.flow.creditsShort(trail.credits)}</span>
            )}
          </div>
          {(originLabel || typeof trail.latencyMs === "number") && (
            <>
              <StepArrow />
              <div className="flow-step tone-good">
                <span className="flow-step-kicker">{t.flow.stepOrigin}</span>
                {originLabel && <strong className="mono">{originLabel}</strong>}
                {typeof trail.latencyMs === "number" && (
                  <span className="flow-meta mono">{trail.latencyMs}ms</span>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function OfferTrailTrack({
  trail,
  assets,
  t,
}: {
  trail: OfferFlowTrail;
  assets: AssetDirectory;
  t: Copy;
}) {
  const payment = trail.payment ? describePayment(trail.payment, assets) : undefined;
  const isPix = payment?.railLabel === "pix";

  return (
    <div className="flow-track">
      <div className="flow-step tone-wait">
        <span className="flow-step-kicker">
          {trail.initialRequest ? t.flow.offerCreated : t.flow.offerReferenced}
        </span>
        <strong className="mono" title={trail.offerId}>
          {shortId(trail.offerId)}
        </strong>
        {trail.initialRequest?.requestId && (
          <span className="flow-meta mono" title={trail.initialRequest.requestId}>
            {shortId(trail.initialRequest.requestId)}
          </span>
        )}
        {trail.initialRequest?.decision && (
          <span className="flow-meta">{trail.initialRequest.decision}</span>
        )}
        {typeof trail.initialRequest?.latencyMs === "number" && (
          <span className="flow-meta mono">{trail.initialRequest.latencyMs}ms</span>
        )}
      </div>

      {(trail.omittedRefusals ?? 0) > 0 && (
        <>
          <StepArrow />
          <div className="flow-step tone-bad">
            <span className="flow-step-kicker">{t.flow.historyLimited}</span>
            <strong className="mono">{t.flow.omittedBefore(trail.omittedRefusals ?? 0)}</strong>
          </div>
        </>
      )}

      {trail.refusals.map((refusal, index) => {
        const isPending = refusal.errorReason === "settlement_pending";
        return (
          <Fragment key={refusal.requestId || `refusal-${index}`}>
            <StepArrow />
            <div className={`flow-step ${isPending ? "tone-wait" : "tone-bad"}`}>
              <span className="flow-step-kicker">
                {isPending ? t.flow.settlementPending : t.flow.stepRefused}
              </span>
              <strong className="mono">{refusal.errorReason ?? refusal.decision}</strong>
              {refusal.requestId && (
                <span className="flow-meta mono" title={refusal.requestId}>
                  {shortId(refusal.requestId)}
                </span>
              )}
              {refusal.route && <span className="flow-meta">{refusal.route}</span>}
              {typeof refusal.latencyMs === "number" && (
                <span className="flow-meta mono">{refusal.latencyMs}ms</span>
              )}
            </div>
          </Fragment>
        );
      })}

      <StepArrow />

      {trail.payment && payment ? (
        <div className={`flow-step ${isPix ? "tone-pix" : "tone-stellar"}`}>
          <span className="flow-step-kicker">{t.flow.settlement}</span>
          <div className="flow-rail-line">
            <span className={`cp-pill ${isPix ? "pix" : "stellar"}`}>
              <span className="pill-dot" />
              {[payment.railLabel, payment.assetCode].filter(Boolean).join(" · ") ||
                t.flow.paymentFallback}
            </span>
          </div>
          {payment.formattedAmount && (
            <strong className="mono">
              {isPix
                ? payment.formattedAmount
                : `${payment.formattedAmount}${payment.assetCode ? ` ${payment.assetCode}` : ""}`}
            </strong>
          )}
          {typeof trail.payment.creditedCredits === "number" && (
            <span className="flow-meta mono" style={{ color: "var(--good)" }}>
              {t.flow.creditsAdded(trail.payment.creditedCredits)}
            </span>
          )}
          {trail.payment.requestId && (
            <span className="flow-meta mono" title={trail.payment.requestId}>
              {shortId(trail.payment.requestId)}
            </span>
          )}
          {payment.explorerUrl ? (
            <a
              className="flow-link mono"
              href={payment.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={payment.transaction}
            >
              {payment.transactionLabel} · stellar.expert ↗
            </a>
          ) : (
            payment.transactionLabel && (
              <span className="flow-meta mono" title={payment.transaction}>
                {payment.transactionLabel}
              </span>
            )
          )}
        </div>
      ) : (
        <div className="flow-step tone-dashed">
          <span className="flow-step-kicker">{t.flow.settlement}</span>
          <strong className="muted">{t.flow.waitingPayment}</strong>
          <span className="flow-meta mono" title={trail.offerId}>
            {shortId(trail.offerId)}
          </span>
        </div>
      )}

      {(trail.omittedServedRequests ?? 0) > 0 && (
        <>
          <StepArrow />
          <div className="flow-step tone-good">
            <span className="flow-step-kicker">{t.flow.historyLimited}</span>
            <strong className="mono">{t.flow.omittedBefore(trail.omittedServedRequests ?? 0)}</strong>
          </div>
        </>
      )}

      {trail.servedRequests.map((req, index) => {
        const isRefunded = req.decision === "refunded";
        const originLabel = originStatusLabel(
          req.originStatus,
          isRefunded,
          t.flow.originUnreachable,
        );
        return (
          <Fragment key={req.requestId || `served-${index}`}>
            <StepArrow />
            <div className={`flow-step ${isRefunded ? "tone-bad" : "tone-good"}`}>
              <span className="flow-step-kicker">
                {isRefunded ? t.flow.refundStep : t.flow.retryServed}
              </span>
              <strong>{req.decision}</strong>
              {req.requestId && (
                <span className="flow-meta mono" title={req.requestId}>
                  {shortId(req.requestId)}
                </span>
              )}
              {originLabel && <span className="flow-meta mono">{originLabel}</span>}
              {typeof req.credits === "number" && (
                <span className="flow-meta mono">
                  {isRefunded
                    ? t.flow.creditsCharged(req.credits)
                    : t.flow.creditsShort(req.credits)}
                </span>
              )}
              {typeof req.latencyMs === "number" && (
                <span className="flow-meta mono">{req.latencyMs}ms</span>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

export function Flow({ trails, error, assets, onClear, onNavigateIdentity, t }: FlowProps) {
  const [identity, setIdentity] = useState("");
  const [status, setStatus] = useState<FlowStatusCategory>("");

  const visible = filterFlowTrails(trails, { identity, status });

  return (
    <section>
      <h1>{t.flow.title}</h1>
      <p className="lede">
        {t.flow.ledePre}
        <span className="mono">requestId</span>
        {t.flow.ledeMid}
        <span className="mono">offerId</span>
        {t.flow.ledePost}
      </p>
      {error && <p className="banner bad">{error}</p>}

      <div className="console-filters">
        <input
          value={identity}
          onChange={(event) => setIdentity(event.target.value)}
          placeholder={t.common.filterIdentityPlaceholder}
          aria-label={t.common.filterIdentityAria}
        />
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as FlowStatusCategory)}
          aria-label={t.flow.filterStatusAria}
        >
          <option value="">{t.flow.statusAll}</option>
          <option value="waiting">{t.flow.statusWaiting}</option>
          <option value="paid">{t.flow.statusPaid}</option>
          <option value="allow_free">{t.flow.statusFree}</option>
          <option value="allow_credit">{t.flow.statusCredit}</option>
          <option value="refused">{t.flow.statusRefused}</option>
          <option value="refunded">{t.flow.statusRefunded}</option>
        </select>
        <button
          type="button"
          className="btn sm quiet"
          onClick={onClear}
          disabled={trails.length === 0}
        >
          {t.flow.clear}
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="panel empty">
          {t.flow.empty}
        </div>
      ) : (
        <div className="flow-list">
          {visible.map((trail) => {
            const statusMeta =
              trail.kind === "offer"
                ? {
                    label: t.flow.statusLabels[deriveOfferStatus(trail)],
                    tone: OFFER_STATUS_TONE[deriveOfferStatus(trail)],
                  }
                : {
                    label: trail.decision || "request",
                    tone: trail.decision ? trail.decision.toLowerCase() : "neutral",
                  };
            const updatedClock = formatClock(trail.updatedAt);

            return (
              <article key={trail.key} className="panel flow-trail">
                <header className="flow-head">
                  <div className="flow-head-id">
                    <span
                      className="cp-pill neutral mono"
                      title={trail.kind === "offer" ? trail.offerId : trail.requestId}
                    >
                      {trail.kind === "offer"
                        ? `OFFER ${shortId(trail.offerId)}`
                        : `REQ ${shortId(trail.requestId)}`}
                    </span>
                    {trail.identityId && (
                      <button
                        type="button"
                        className="cp-link"
                        onClick={() => onNavigateIdentity(trail.identityId)}
                      >
                        {trail.identityId}
                      </button>
                    )}
                    {trail.route && <span className="flow-route mono">{trail.route}</span>}
                  </div>
                  <div className="flow-head-meta">
                    {updatedClock && (
                      <span className="mono" style={{ color: "var(--text-3)" }}>
                        {updatedClock}
                      </span>
                    )}
                    <span className={`cp-pill ${statusMeta.tone}`}>
                      <span className="pill-dot" />
                      {statusMeta.label}
                    </span>
                  </div>
                </header>

                {trail.kind === "offer" ? (
                  <OfferTrailTrack trail={trail} assets={assets} t={t} />
                ) : (
                  <RequestTrailTrack trail={trail} t={t} />
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
