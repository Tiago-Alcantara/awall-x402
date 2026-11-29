import { Fragment, useState } from "react";
import {
  deriveOfferStatus,
  describePayment,
  filterFlowTrails,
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
};

const OFFER_STATUS_META: Record<OfferTrailStatus, { label: string; tone: string }> = {
  waiting_payment: { label: "402 · aguardando", tone: "payment_required" },
  pending_settlement: { label: "settlement_pending", tone: "wait" },
  refused: { label: "payment_refused", tone: "bad" },
  paid: { label: "liquidado", tone: "paid" },
  completed: { label: "atendido", tone: "allow_free" },
  refunded: { label: "estornado", tone: "refunded" },
};

function formatClock(iso: string): string {
  return typeof iso === "string" && iso.length >= 19 ? iso.slice(11, 19) : "";
}

function StepArrow() {
  return (
    <span className="flow-arrow" aria-hidden="true">
      →
    </span>
  );
}

function originStatusLabel(originStatus: number | null | undefined, isRefunded: boolean): string {
  if (typeof originStatus === "number") return `HTTP ${originStatus}`;
  if (originStatus === null && isRefunded) return "Origin inalcançável";
  return "";
}

function RequestTrailTrack({ trail }: { trail: RequestFlowTrail }) {
  const isRefunded = trail.decision === "refunded";
  const isRefused = trail.decision === "payment_refused";
  const isCredit = trail.decision === "allow_credit";
  const originLabel = originStatusLabel(trail.originStatus, isRefunded);
  const updatedClock = formatClock(trail.updatedAt);

  return (
    <div className="flow-track">
      <div className="flow-step">
        <span className="flow-step-kicker">Tentativa</span>
        <strong className="mono" title={trail.requestId}>
          {shortId(trail.requestId)}
        </strong>
        {trail.route && <span className="flow-meta">{trail.route}</span>}
        {updatedClock && <span className="flow-meta mono">{updatedClock}</span>}
      </div>

      <StepArrow />

      {isRefused ? (
        <div className="flow-step tone-bad">
          <span className="flow-step-kicker">Pagamento recusado</span>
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
                <span className="flow-step-kicker">Origin</span>
                {originLabel && <strong>{originLabel}</strong>}
                {typeof trail.latencyMs === "number" && (
                  <span className="flow-meta mono">{trail.latencyMs}ms</span>
                )}
              </div>
              <StepArrow />
            </>
          )}
          <div className="flow-step tone-bad">
            <span className="flow-step-kicker">Estorno</span>
            <strong>refunded</strong>
            {typeof trail.credits === "number" && (
              <span className="flow-meta mono">{trail.credits} cr cobrados</span>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={`flow-step ${isCredit ? "tone-good" : "tone-free"}`}>
            <span className="flow-step-kicker">
              {isCredit ? "Saldo da identidade" : "Cota livre"}
            </span>
            <strong>{trail.decision}</strong>
            {isCredit && <span className="flow-meta">Sem offer atribuída</span>}
            {typeof trail.credits === "number" && (
              <span className="flow-meta mono">{trail.credits} cr</span>
            )}
          </div>
          {(originLabel || typeof trail.latencyMs === "number") && (
            <>
              <StepArrow />
              <div className="flow-step tone-good">
                <span className="flow-step-kicker">Origin</span>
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
}: {
  trail: OfferFlowTrail;
  assets: AssetDirectory;
}) {
  const payment = trail.payment ? describePayment(trail.payment, assets) : undefined;
  const isPix = payment?.railLabel === "pix";

  return (
    <div className="flow-track">
      <div className="flow-step tone-wait">
        <span className="flow-step-kicker">
          {trail.initialRequest ? "402 Offer criada" : "Offer referenciada"}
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
            <span className="flow-step-kicker">Histórico limitado</span>
            <strong className="mono">+{trail.omittedRefusals} anteriores</strong>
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
                {isPending ? "Liquidação pendente" : "Pagamento recusado"}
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
          <span className="flow-step-kicker">Liquidação</span>
          <div className="flow-rail-line">
            <span className={`pill ${isPix ? "pix" : "stellar"}`}>
              <span className="pill-dot" />
              {[payment.railLabel, payment.assetCode].filter(Boolean).join(" · ") || "pagamento"}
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
              +{trail.payment.creditedCredits} créditos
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
          <span className="flow-step-kicker">Liquidação</span>
          <strong className="muted">Aguardando pagamento</strong>
          <span className="flow-meta mono" title={trail.offerId}>
            {shortId(trail.offerId)}
          </span>
        </div>
      )}

      {(trail.omittedServedRequests ?? 0) > 0 && (
        <>
          <StepArrow />
          <div className="flow-step tone-good">
            <span className="flow-step-kicker">Histórico limitado</span>
            <strong className="mono">+{trail.omittedServedRequests} anteriores</strong>
          </div>
        </>
      )}

      {trail.servedRequests.map((req, index) => {
        const isRefunded = req.decision === "refunded";
        const originLabel = originStatusLabel(req.originStatus, isRefunded);
        return (
          <Fragment key={req.requestId || `served-${index}`}>
            <StepArrow />
            <div className={`flow-step ${isRefunded ? "tone-bad" : "tone-good"}`}>
              <span className="flow-step-kicker">
                {isRefunded ? "Origin 5xx → Estorno" : "Retentativa atendida"}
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
                  {isRefunded ? `${req.credits} cr cobrados` : `${req.credits} cr`}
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

export function Flow({ trails, error, assets, onClear, onNavigateIdentity }: FlowProps) {
  const [identity, setIdentity] = useState("");
  const [status, setStatus] = useState<FlowStatusCategory>("");

  const visible = filterFlowTrails(trails, { identity, status });

  return (
    <section>
      <h1>
        Fluxo
        {!error && (
          <span className="pill good">
            <span className="pill-dot" />
            STREAM SSE CONECTADO
          </span>
        )}
      </h1>
      <p className="lede">
        Ciclo de vida ao vivo de cada requisição: tentativa por{" "}
        <span className="mono">requestId</span>, oferta e liquidação unidas por{" "}
        <span className="mono">offerId</span>, e resposta final.
      </p>
      {error && <p className="banner bad">{error}</p>}

      <div className="filters">
        <input
          value={identity}
          onChange={(event) => setIdentity(event.target.value)}
          placeholder="Filtrar por identidade…"
          aria-label="Filtrar identidade"
        />
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as FlowStatusCategory)}
          aria-label="Filtrar estado do fluxo"
        >
          <option value="">Todos os fluxos</option>
          <option value="waiting">402 aguardando pagamento</option>
          <option value="paid">Liquidados / atendidos</option>
          <option value="allow_free">Cota livre</option>
          <option value="allow_credit">Saldo da identidade</option>
          <option value="refused">Recusados / pendentes</option>
          <option value="refunded">Estornados (5xx)</option>
        </select>
        <button
          type="button"
          className="ghost"
          onClick={onClear}
          disabled={trails.length === 0}
        >
          Limpar
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="panel empty">
          Nenhum fluxo observado ainda. Dispare requisições pelo gateway para acompanhar a trilha ao vivo.
        </div>
      ) : (
        <div className="flow-list">
          {visible.map((trail) => {
            const statusMeta =
              trail.kind === "offer"
                ? OFFER_STATUS_META[deriveOfferStatus(trail)]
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
                      className="pill neutral mono"
                      title={trail.kind === "offer" ? trail.offerId : trail.requestId}
                    >
                      {trail.kind === "offer"
                        ? `OFFER ${shortId(trail.offerId)}`
                        : `REQ ${shortId(trail.requestId)}`}
                    </span>
                    {trail.identityId && (
                      <button
                        type="button"
                        className="row-link"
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
                    <span className={`pill ${statusMeta.tone}`}>
                      <span className="pill-dot" />
                      {statusMeta.label}
                    </span>
                  </div>
                </header>

                {trail.kind === "offer" ? (
                  <OfferTrailTrack trail={trail} assets={assets} />
                ) : (
                  <RequestTrailTrack trail={trail} />
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
