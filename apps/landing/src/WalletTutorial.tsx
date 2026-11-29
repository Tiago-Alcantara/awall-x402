import { CodeBlock } from "./CodeBlock.js";
import { CopyButton } from "./CopyButton.js";
import { consoleWalletUrl, type Copy } from "./i18n.js";

/** Dedicated tutorial page: connecting a Stellar testnet wallet to an x402 agent. */
export function WalletTutorial({
  copy,
  onBackToDocs,
}: {
  copy: Copy;
  onBackToDocs: () => void;
}) {
  const wt = copy.walletTutorial;

  return (
    <article className="tutorial-page">
      <section className="tutorial-hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="wrap tutorial-hero-inner">
          <div className="tutorial-crumb">
            <button type="button" className="btn sm quiet" onClick={onBackToDocs}>
              ← {wt.backToDocs}
            </button>
            <a
              className="btn sm"
              href={consoleWalletUrl()}
              target="_blank"
              rel="noreferrer"
            >
              {wt.openConsoleCta} ↗
            </a>
          </div>
          <span className="kicker">{wt.kicker}</span>
          <h1>{wt.title}</h1>
          <p className="hero-lead tutorial-lead">{wt.lead}</p>
        </div>
      </section>

      <section className="section tutorial-section">
        <div className="wrap">
          <div className="tutorial-warnings-head">
            <span className="kicker">{wt.warningsTitle}</span>
          </div>
          <div className="tutorial-warnings-grid">
            {wt.warnings.map((item) => (
              <div
                key={item.title}
                className={
                  item.tone === "warn" ? "tutorial-callout warn" : "tutorial-callout info"
                }
              >
                <strong>{item.title}</strong>
                <p>{item.body}</p>
              </div>
            ))}
          </div>

          <nav className="tutorial-toc" aria-label={wt.tocTitle}>
            <span className="tutorial-toc-title">{wt.tocTitle}</span>
            <div className="tutorial-toc-links">
              {wt.steps.map((step) => (
                <a key={step.id} href={`#${step.id}`} className="tutorial-toc-link">
                  <span className="mono">{step.num}</span>
                  <span>{step.title}</span>
                </a>
              ))}
            </div>
          </nav>

          <ol className="tutorial-steps">
            {wt.steps.map((step) => (
              <li key={step.id} id={step.id} className="tutorial-step-card">
                <div className="tutorial-step-head">
                  <span className="tutorial-step-num mono">{step.num}</span>
                  <div>
                    <h2>{step.title}</h2>
                    <p className="tutorial-step-summary">{step.summary}</p>
                  </div>
                </div>

                <div className="tutorial-step-body">
                  {step.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}

                  {step.bullets && step.bullets.length > 0 && (
                    <ul className="bullet-notes">
                      {step.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  )}

                  {step.callout && (
                    <div
                      className={
                        step.callout.tone === "warn"
                          ? "tutorial-callout warn"
                          : "tutorial-callout info"
                      }
                    >
                      <strong>{step.callout.title}</strong>
                      <p>{step.callout.body}</p>
                    </div>
                  )}

                  {step.blocks &&
                    step.blocks.map((block) => (
                      <div key={block.title} className="code-frame tutorial-code-frame">
                        <div className="code-bar">
                          <span>{block.title}</span>
                          <div className="tutorial-code-actions">
                            <span className="tutorial-code-lang">{block.lang}</span>
                            <CopyButton
                              text={block.code}
                              copyLabel={copy.quickstart.copyLabel}
                              copiedLabel={copy.quickstart.copiedLabel}
                            />
                          </div>
                        </div>
                        {block.note && <p className="tutorial-code-note">{block.note}</p>}
                        <CodeBlock code={block.code} lang={block.lang} />
                      </div>
                    ))}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </article>
  );
}
