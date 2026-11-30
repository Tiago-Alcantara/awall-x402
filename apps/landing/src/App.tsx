import { useEffect, useRef, useState, type ReactNode } from "react";
import { CodeBlock } from "./CodeBlock.js";
import { ConsolePreview } from "./ConsolePreview.js";
import { CopyButton } from "./CopyButton.js";
import { Dust } from "./Dust.js";
import { MenuButton, useSideMenu } from "./SideMenu.js";
import {
  COPY,
  REPO_URL,
  SAMPLE_402_JSON,
  SAMPLE_AWALL_YAML,
  SNIPPET_EXACT_STELLAR,
  SNIPPET_PIX,
  SNIPPET_PLAYGROUND_WALLET,
  SNIPPET_PLAYGROUND_YAML,
  initialLang,
  type Lang,
} from "./i18n.js";
import {
  computePackQuote,
  formatBrlDisplay,
  formatStellarDisplay,
  type SignalInputs,
} from "./pricing.js";
import { typeOnScroll } from "./typing.js";

type RailTab = "m2m" | "pix" | "full";
type WireMode = "awall" | "legacy";


const DOC_SECTION_IDS = [
  "rails",
  "architecture",
  "pricing",
  "quickstart",
  "console-preview",
  "playground",
] as const;

type DocSectionId = (typeof DOC_SECTION_IDS)[number];

// Small tolerance so a section resting exactly at its scroll-margin (the
// position anchor navigation lands it at) counts as active.
const SCROLLSPY_TOLERANCE = 2;


const PRESETS: Record<"clean" | "retry" | "scraper", SignalInputs> = {
  clean: { burst: 0, identical: 0, errors: 0, cache: 0 },
  retry: { burst: 0.22, identical: 0.3, errors: 0.1, cache: 0.1 },
  scraper: { burst: 1, identical: 1, errors: 1, cache: 1 },
};

function BrandWordmark({
  onClick,
  className = "brand",
}: {
  onClick?: () => void;
  className?: string;
}) {
  return (
    <a
      className={className}
      href="#top"
      onClick={(event) => {
        if (!onClick) return;
        event.preventDefault();
        onClick();
      }}
    >
      <span className="brand-mark" aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}logo-icon.png`} alt="" width="18" height="18" />
      </span>
      <span>AWall</span>    </a>
  );
}

function ThesisIcon({ index }: { index: string }) {
  if (index === "01") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    );
  }
  if (index === "02") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}

function DocsNavIcon({ id }: { id: DocSectionId }) {
  const props = {
    className: "docs-nav-icon",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (id) {
    case "rails":
      return (
        <svg {...props}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case "architecture":
      return (
        <svg {...props}>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
      );
    case "pricing":
      return (
        <svg {...props}>
          <line x1="12" y1="2" x2="12" y2="22" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case "quickstart":
      return (
        <svg {...props}>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      );
    case "console-preview":
      return (
        <svg {...props}>
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      );
    case "playground":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="10" />
          <line x1="2" y1="12" x2="22" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
      );
  }
}

function WireTrace({ mode }: { mode: WireMode }) {
  // Both panes type once when scrolled into view; the keyed wrapper remounts
  // on tab switch, so each mode's block gets its own one-shot typing.
  const ref = useRef<HTMLPreElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return typeOnScroll(el);
  }, []);
  if (mode === "legacy") {
    return (
      <pre className="wire-pre" ref={ref}>
        <code>
          <span className="tok-cmd">$ curl -i -H &quot;x-api-key: demo&quot; /v1/search?q=camera</span>
          {"\n\n"}
          <span className="tok-429">HTTP/1.1 429 Too Many Requests</span>
          {"\n"}
          <span className="tok-hdr">Retry-After:</span> 60{"\n"}
          <span className="tok-hdr">Content-Type:</span> application/json{"\n\n"}
          {`{\n  "error": "rate_limit_exceeded",\n  "message": "Try again later."\n}`}
        </code>
      </pre>
    );
  }

  return (
    <pre className="wire-pre" ref={ref}>
      <code>
        <span className="tok-cmd">$ curl -i -H &quot;x-api-key: demo&quot; /v1/search?q=camera</span>
        {"\n\n"}
        <span className="tok-402">HTTP/1.1 402 Payment Required</span>
        {"\n"}
        <span className="tok-hdr">PAYMENT-REQUIRED:</span> eyJ4NDAyVmVyc2lvbiI6Miwi...{"\n"}
        <span className="tok-hdr">X-AWall-Identity:</span> idt_k_2a97516c354b6884{"\n"}
        <span className="tok-hdr">X-AWall-Cost-Credits:</span> 1{"\n"}
        <span className="tok-hdr">X-AWall-Price-Multiplier:</span> 1.00{"\n\n"}
        <span className="tok-dim"># Agent signs Stellar auth entries (or human pays Pix) &amp; retries</span>
        {"\n"}
        <span className="tok-cmd">$ curl -H &quot;PAYMENT-SIGNATURE: eyJ4NDAy...&quot; /v1/search?q=camera</span>
        {"\n\n"}
        <span className="tok-200">HTTP/1.1 200 OK</span>
        {"\n"}
        <span className="tok-hdr">PAYMENT-RESPONSE:</span> eyJzdWNjZXNzIjp0cnVl...{"\n"}
        <span className="tok-hdr">X-AWall-Credits-Remaining:</span> 9999
      </code>
    </pre>
  );
}

function RevealSection({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -30px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id={id}
      ref={ref}
      className={visible ? "section reveal is-visible" : "section reveal"}
    >
      {children}
    </section>
  );
}

function FlowArrow({ label }: { label: string }) {
  return (
    <div className="arch-edge" aria-hidden="true">
      <span className="arch-edge-label">{label}</span>
      <svg width="36" height="14" viewBox="0 0 36 14" fill="none">
        <line x1="0" y1="7" x2="30" y2="7" stroke="currentColor" strokeWidth="1.5" />
        <polyline points="26 2 32 7 26 12" stroke="currentColor" strokeWidth="1.5" fill="none" />
      </svg>
    </div>
  );
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const menu = useSideMenu();
  const [wireMode, setWireMode] = useState<WireMode>("awall");
  const [railTab, setRailTab] = useState<RailTab>("m2m");
  const [quickTab, setQuickTab] = useState<string>("dev");
  const [signals, setSignals] = useState<SignalInputs>(PRESETS.retry);
  const [activeStage, setActiveStage] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<string>("");
  /** Section a nav click is smooth-scrolling to; `""` means the page top.
      While set, the scroll-spy leaves `activeSection` alone. */
  const scrollTarget = useRef<string | null>(null);

  const t = COPY[lang];
  const docsSections: { id: DocSectionId; label: string }[] = [
    { id: "rails", label: t.nav.rails },
    { id: "architecture", label: t.nav.architecture },
    { id: "pricing", label: t.nav.pricing },
    { id: "quickstart", label: t.nav.quickstart },
    { id: "console-preview", label: t.nav.consolePreview },
    { id: "playground", label: t.nav.playground },
  ];
  const quote = computePackQuote(signals);
  const activeQuick = t.quickstart.tabs.find((tab) => tab.id === quickTab) ?? t.quickstart.tabs[0]!;

  // Deep links such as /#pricing land at the top because the SPA mounts after
  // the browser's fragment scroll; re-apply the anchor once sections exist.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if ((DOC_SECTION_IDS as readonly string[]).includes(id)) {
      scrollTarget.current = id;
      document.getElementById(id)?.scrollIntoView();
    }
    // Mount only: later hash changes are handled by the nav handlers.
  }, []);

  useEffect(() => {
    const update = () => {
      // The activation line follows the computed scroll-margin-top (76px on
      // desktop, 128px/172px under the mobile breakpoints) so a section
      // resting at its anchor position is the active one.
      const probe = document.getElementById(DOC_SECTION_IDS[0]);
      const margin = probe ? parseFloat(getComputedStyle(probe).scrollMarginTop) : NaN;
      const offset = (Number.isFinite(margin) ? margin : 76) + SCROLLSPY_TOLERANCE;
      const wanted = scrollTarget.current;
      if (wanted !== null) {
        // A nav click owns the highlight until its section reaches the
        // activation line; a manual scroll gesture cancels the lock.
        const targetTop = wanted === "" ? window.scrollY : document.getElementById(wanted)?.getBoundingClientRect().top ?? offset + 1;
        if (targetTop <= offset) scrollTarget.current = null;
        else return;
      }
      let next = "";
      for (const id of DOC_SECTION_IDS) {
        const node = document.getElementById(id);
        if (node && node.getBoundingClientRect().top <= offset) {
          next = id;
        }
      }
      setActiveSection(next);
    };
    let frame = 0;
    const onScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const cancelTarget = () => {
      scrollTarget.current = null;
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("wheel", cancelTarget, { passive: true });
    window.addEventListener("touchmove", cancelTarget, { passive: true });
    window.addEventListener("keydown", cancelTarget);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", cancelTarget);
      window.removeEventListener("touchmove", cancelTarget);
      window.removeEventListener("keydown", cancelTarget);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
    document.title = t.metaTitle;
    try {
      window.localStorage.setItem("awall_lang", lang);
    } catch {
      // Ignore storage errors.
    }
  }, [lang, t.metaTitle]);

  const goTop = () => {
    window.history.pushState(null, "", window.location.pathname);
    window.scrollTo({ top: 0 });
  };

  const setSignal = (key: keyof SignalInputs, value: number) => {
    setSignals((prev) => ({ ...prev, [key]: value }));
  };


  return (
    <div id="top">
      <Dust />
      <div className={`docs-shell${menu.collapsed ? " side-collapsed" : ""}${menu.open ? " side-open" : ""}`}>
        <aside className="docs-side" id="docs-side">
        <button
          type="button"
          className="side-close"
          aria-label={t.nav.menuClose}
          onClick={menu.close}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
          <BrandWordmark className="console-brand" onClick={goTop} />
          <p className="docs-side-desc">{t.nav.menuDesc}</p>
          <nav className="docs-nav" aria-label={t.nav.menuTitle}>
            <a
              href="#top"
              className="docs-nav-link"
              title={t.nav.top}
              aria-current={activeSection === "" ? "location" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setActiveSection("");
                scrollTarget.current = "";
                goTop();
                menu.close();
              }}
            >
              <svg
                className="docs-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5 9v12h14V9" />
              </svg>
              <span>{t.nav.top}</span>
            </a>
            {docsSections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="docs-nav-link"
                title={section.label}
                aria-current={activeSection === section.id ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  setActiveSection(section.id);
                  scrollTarget.current = section.id;
                  document.getElementById(section.id)?.scrollIntoView();
                  window.history.pushState(null, "", `#${section.id}`);
                  menu.close();
                }}
              >
                <DocsNavIcon id={section.id} />
                <span>{section.label}</span>
              </a>
            ))}
            <a className="btn sm primary docs-side-cta" href="/live">
              {t.nav.playgroundCta}
            </a>
          </nav>
          <div className="docs-side-links">
            <div className="lang-switch" role="group" aria-label="Language">
              <button type="button" aria-pressed={lang === "pt"} onClick={() => setLang("pt")}>
                PT
              </button>
              <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
                EN
              </button>
            </div>
            <a className="docs-nav-link" href={REPO_URL} target="_blank" rel="noreferrer">
              <svg
                className="docs-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 3h6v6" />
                <path d="m10 14 11-11" />
                <path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
              </svg>
              <span>{t.nav.github}</span>
            </a>
            <a className="docs-nav-link" href="/landing">
              <svg
                className="docs-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5 9v12h14V9" />
              </svg>
              <span>{t.nav.home}</span>
            </a>
          </div>
          <div className="docs-side-foot" aria-hidden="true">
            <div>
              <span><i className="live-dot stellar" />STELLAR TESTNET</span>
              <span>USDC / XLM</span>
            </div>
            <div>
              <span><i className="live-dot pix" />PIX RAIL</span>
              <span>ABACATEPAY</span>
            </div>
          </div>
        </aside>
        {menu.open && (
          <button type="button" className="side-backdrop" tabIndex={-1} aria-label={t.nav.menuClose} onClick={menu.close} />
        )}

        <div className="docs-main">
          <MenuButton
            expanded={menu.expanded}
            onClick={menu.toggle}
            openLabel={t.nav.menuOpen}
            closeLabel={t.nav.menuClose}
            controls="docs-side"
          />

          <main>
        <>
        <section className="hero">
          <div className="hero-glow" aria-hidden="true" />
          <div className="wrap hero-grid">
            <div className="hero-stagger">
              <h1>
                <span className="hero-code-402">402 Payment Required</span>
                {lang === "pt" ? " no lugar do " : " instead of "}
                <span className="hero-code-429">429</span>.
              </h1>
              <p className="hero-lead">{t.hero.subtitle}</p>
              <div className="hero-ctas">
                <a className="btn primary" href="#rails">
                  {t.hero.ctaPrimary}
                </a>
                <a className="btn quiet" href="#quickstart">
                  {t.hero.ctaSecondary}
                </a>
              </div>
              <div className="meta-grid">
                {t.hero.meta.map((item) => (
                  <div className="meta-cell" key={item.label}>
                    <span>{item.label}</span>
                    <strong>{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="wire-box hero-stagger">
              <div className="wire-header">
                <div className="wire-chrome">
                  <span className="win-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <div className="wire-tabs" role="tablist" aria-label="HTTP flow">
                    <button
                      type="button"
                      role="tab"
                      className="wire-tab"
                      aria-selected={wireMode === "awall"}
                      onClick={() => setWireMode("awall")}
                    >
                      {t.hero.terminal.tabAwall}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="wire-tab"
                      aria-selected={wireMode === "legacy"}
                      onClick={() => setWireMode("legacy")}
                    >
                      {t.hero.terminal.tabLegacy}
                    </button>
                  </div>
                </div>
                <span className={wireMode === "awall" ? "wire-badge ok" : "wire-badge err"}>
                  {wireMode === "awall" ? "402 → 200 OK" : "429 BLOCKED"}
                </span>
              </div>
              <div key={wireMode} className="panel-animate">
                <WireTrace mode={wireMode} />
              </div>
              <div className="wire-foot">
                {wireMode === "awall" ? t.hero.terminal.captionAwall : t.hero.terminal.captionLegacy}
              </div>
            </div>
          </div>
        </section>

        <RevealSection>
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.thesis.kicker}</span>
              <h2>{t.thesis.title}</h2>
              <p>{t.thesis.subtitle}</p>
            </div>
            <div className="matrix-3">
              {t.thesis.items.map((item) => (
                <article className="matrix-cell" key={item.index}>
                  <div className="matrix-top">
                    <span className="matrix-icon">
                      <ThesisIcon index={item.index} />
                    </span>
                    <span className="matrix-index">{item.index}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </RevealSection>

        <RevealSection id="rails">
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.rails.kicker}</span>
              <h2>{t.rails.title}</h2>
              <p>{t.rails.subtitle}</p>
            </div>

            <div className="seg-tabs" role="tablist" aria-label={t.rails.title}>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "m2m"}
                onClick={() => setRailTab("m2m")}
              >
                {t.rails.tabM2m}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "pix"}
                onClick={() => setRailTab("pix")}
              >
                {t.rails.tabPix}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "full"}
                onClick={() => setRailTab("full")}
              >
                {t.rails.tabFull}
              </button>
            </div>

            {railTab !== "full" && (
              <div className="rail-wire-strip" aria-hidden="true">
                <span className="wire-node">
                  {railTab === "m2m" ? "Agent (@x402/fetch)" : "Assisted Agent + Browser"}
                </span>
                <span className="wire-arrow">── 402 PAYMENT-REQUIRED ──▶</span>
                <span className="wire-node accent">
                  {railTab === "m2m" ? "Stellar Soroban (/settle)" : "AbacatePay + /pay/:offerId"}
                </span>
                <span className="wire-arrow">── credit_ledger ──▶</span>
                <span className="wire-node ok">200 OK · Origin API</span>
              </div>
            )}

            {railTab === "full" ? (
              <div key="full" className="rail-split panel-animate" role="tabpanel">
                <div className="rail-intro">
                  <h3>{t.rails.full.title}</h3>
                  <p>{t.rails.full.summary}</p>
                  <ul className="bullet-notes">
                    {t.rails.full.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
                <div className="code-frame">
                  <div className="code-bar">
                    <span>{t.rails.full.snippetTitle}</span>
                    <span>x402</span>
                  </div>
                  <CodeBlock code={SAMPLE_402_JSON} lang="json" />
                </div>
              </div>
            ) : (
              (() => {
                const active = railTab === "m2m" ? t.rails.m2m : t.rails.pix;
                const snippet = railTab === "m2m" ? SNIPPET_EXACT_STELLAR : SNIPPET_PIX;
                return (
                  <div key={railTab} className="rail-split panel-animate" role="tabpanel">
                    <div>
                      <div className="rail-intro">
                        <h3>{active.title}</h3>
                        <p>{active.summary}</p>
                      </div>
                      <ol className="timeline">
                        {active.steps.map((item) => (
                          <li key={item.step}>
                            <span className="timeline-step" aria-hidden="true" />
                            <span className="timeline-label">STEP {item.step}</span>
                            <h4>{item.title}</h4>
                            <p>{item.detail}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                    <div>
                      <div className="code-frame">
                        <div className="code-bar">
                          <span>{active.snippetTitle}</span>
                          <span className="syn-str">
                            {railTab === "m2m" ? "stellar:testnet" : "pix:bcb"}
                          </span>
                        </div>
                        <CodeBlock code={snippet} lang="json" />
                      </div>
                      <div className="spec-grid">
                        {active.specs.map((spec) => (
                          <div className="spec-cell" key={spec.label}>
                            <span>{spec.label}</span>
                            <strong>{spec.value}</strong>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </RevealSection>

        <RevealSection id="architecture">
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.architecture.kicker}</span>
              <h2>{t.architecture.title}</h2>
              <p>{t.architecture.subtitle}</p>
            </div>

            <div className="arch-diagram-v2">
              <div className="arch-col">
                <div className="arch-col-title">{t.architecture.diagram.clientsTitle}</div>
                {t.architecture.diagram.clients.map((node) => (
                  <div className="arch-node" key={node}>
                    {node}
                  </div>
                ))}
              </div>
              <FlowArrow label="HTTP / ForwardAuth" />
              <div className="arch-col core">
                <div className="arch-col-title">{t.architecture.diagram.gatewayTitle}</div>
                {t.architecture.diagram.gatewaySteps.map((step, idx) => (
                  <button
                    key={step}
                    type="button"
                    className={activeStage === idx ? "arch-node btn-node active" : "arch-node btn-node"}
                    onClick={() => setActiveStage(idx)}
                  >
                    {step}
                  </button>
                ))}
              </div>
              <FlowArrow label="Proxy / Settle" />
              <div className="arch-col">
                <div className="arch-col-title">{t.architecture.diagram.backendsTitle}</div>
                {t.architecture.diagram.backends.map((node) => (
                  <div className="arch-node" key={node}>
                    {node}
                  </div>
                ))}
              </div>
            </div>

            <div className="stages-grid">
              {t.architecture.stages.map((stage, idx) => (
                <article
                  className={activeStage === idx ? "stage-cell active" : "stage-cell"}
                  key={stage.num}
                  onMouseEnter={() => setActiveStage(idx)}
                >
                  <div className="stage-meta">
                    <span>{stage.num}</span>
                    <span>{stage.pkg}</span>
                  </div>
                  <h3>{stage.name}</h3>
                  <p>{stage.desc}</p>
                </article>
              ))}
            </div>

            <div className="arch-bottom">
              <div className="code-frame">
                <div className="code-bar">
                  <span>awall.yaml</span>
                  <span>{t.architecture.yamlDesc}</span>
                </div>
                <CodeBlock code={SAMPLE_AWALL_YAML} lang="yaml" />
              </div>
              <div className="invariants-box">
                <div className="invariants-head">{t.architecture.guaranteesTitle}</div>
                {t.architecture.guarantees.map((item) => (
                  <div className="invariant-row" key={item.rule}>
                    <strong>{item.rule}</strong>
                    <p>{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </RevealSection>

        <RevealSection id="pricing">
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.abusePricing.kicker}</span>
              <h2>{t.abusePricing.title}</h2>
              <p>{t.abusePricing.subtitle}</p>
            </div>

            <div className="sim-layout">
              <div>
                <div className="preset-bar">
                  <span>{t.abusePricing.presetsLabel}</span>
                  {t.abusePricing.presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="preset-btn"
                      onClick={() => setSignals(PRESETS[preset.id])}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="sliders">
                  {(["burst", "identical", "errors", "cache"] as const).map((key) => {
                    const meta = t.abusePricing.signals[key];
                    const value = signals[key];
                    const id = `signal-${key}`;
                    return (
                      <div className="slider-item" key={key}>
                        <div className="slider-head">
                          <label htmlFor={id}>{meta.label}</label>
                          <span>{value.toFixed(2)}</span>
                        </div>
                        <p>{meta.desc}</p>
                        <input
                          id={id}
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={value}
                          onChange={(event) => setSignal(key, Number(event.target.value))}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="quote-box">
                <div className="quote-summary">
                  <div className="quote-stat">
                    <span>{t.abusePricing.labels.score}</span>
                    <strong style={{ color: "var(--accent)" }}>{quote.score.toFixed(2)}</strong>
                  </div>
                  <div className="quote-stat">
                    <span>{t.abusePricing.labels.multiplier}</span>
                    <strong style={{ color: quote.multiplier > 1.2 ? "var(--warn)" : "var(--ok)" }}>
                      {quote.multiplier.toFixed(2)}×
                    </strong>
                  </div>
                  <div className="quote-stat">
                    <span>{t.abusePricing.labels.pack}</span>
                    <strong>
                      {quote.packCredits.toLocaleString()} {t.abusePricing.labels.creditsUnit}
                    </strong>
                  </div>
                </div>

                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t.abusePricing.cols.rail}</th>
                      <th>{t.abusePricing.cols.asset}</th>
                      <th>{t.abusePricing.cols.display}</th>
                      <th>{t.abusePricing.cols.wire}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="mono">exact (Stellar)</td>
                      <td className="mono">USDC</td>
                      <td className="mono">{formatStellarDisplay(quote.usdcAtomic)} USDC</td>
                      <td className="mono syn-str">&quot;{quote.usdcAtomic}&quot;</td>
                    </tr>
                    <tr>
                      <td className="mono">exact (Stellar)</td>
                      <td className="mono">XLM</td>
                      <td className="mono">{formatStellarDisplay(quote.xlmAtomic)} XLM</td>
                      <td className="mono syn-str">&quot;{quote.xlmAtomic}&quot;</td>
                    </tr>
                    <tr>
                      <td className="mono">pix (AbacatePay)</td>
                      <td className="mono">BRL</td>
                      <td className="mono">
                        {formatBrlDisplay(quote.brlCents, lang === "pt" ? "," : ".")}
                      </td>
                      <td className="mono syn-str">&quot;{quote.brlCents}&quot;</td>
                    </tr>
                  </tbody>
                </table>

                <div className="quote-notes">
                  <span>{t.abusePricing.formulaNote}</span>
                  <span>{t.abusePricing.warmupNote}</span>
                </div>
              </div>
            </div>
          </div>
        </RevealSection>

        <RevealSection id="quickstart">
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.quickstart.kicker}</span>
              <h2>{t.quickstart.title}</h2>
              <p>{t.quickstart.subtitle}</p>
            </div>

            <div className="quick-box">
              <div className="quick-head">
                <div className="wire-tabs" role="tablist" aria-label={t.quickstart.title}>
                  {t.quickstart.tabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      className="wire-tab"
                      aria-selected={activeQuick.id === tab.id}
                      onClick={() => setQuickTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <CopyButton
                  text={activeQuick.cmd}
                  copyLabel={t.quickstart.copyLabel}
                  copiedLabel={t.quickstart.copiedLabel}
                />
              </div>
              <div key={activeQuick.id} className="panel-animate">
                <p className="quick-desc">{activeQuick.desc}</p>
                <CodeBlock code={activeQuick.cmd} lang="bash" type />
              </div>
            </div>
          </div>
        </RevealSection>

        <ConsolePreview lang={lang} onLang={setLang} />

        <RevealSection id="playground">
          <div className="wrap">
            <div className="section-head">
              <span className="kicker">{t.playground.kicker}</span>
              <h2>{t.playground.title}</h2>
              <p>{t.playground.subtitle}</p>
            </div>

            <div className="rail-split">
              <div className="rail-intro">
                <h3>{t.playground.what.title}</h3>
                <p>{t.playground.what.body}</p>
                <ul className="bullet-notes">
                  {t.playground.what.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
              <div className="code-frame">
                <div className="code-bar">
                  <span>awall.playground.yaml</span>
                  <span>{t.playground.what.snippetTag}</span>
                </div>
                <CodeBlock code={SNIPPET_PLAYGROUND_YAML} lang="yaml" />
              </div>
            </div>

            <div className="pg-group">
              <h3>{t.playground.routesTitle}</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t.playground.routeCols.route}</th>
                      <th>{t.playground.routeCols.cost}</th>
                      <th>{t.playground.routeCols.role}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.playground.routes.map((row) => (
                      <tr key={row.route}>
                        <td className="mono">{row.route}</td>
                        <td className="mono">{row.cost}</td>
                        <td>{row.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rail-split pg-group">
              <div className="rail-intro">
                <h3>{t.playground.wallet.title}</h3>
                <p>{t.playground.wallet.body}</p>
                <ul className="bullet-notes">
                  {t.playground.wallet.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
              <div className="code-frame">
                <div className="code-bar">
                  <span>POST /awall/playground/wallet</span>
                  <span className="syn-str">{t.playground.wallet.snippetTag}</span>
                </div>
                <CodeBlock code={SNIPPET_PLAYGROUND_WALLET} lang="json" />
              </div>
            </div>

            <div className="rail-split pg-group">
              <div>
                <div className="rail-intro">
                  <h3>{t.playground.agent.title}</h3>
                  <p>{t.playground.agent.summary}</p>
                </div>
                <ol className="timeline">
                  {t.playground.agent.steps.map((item) => (
                    <li key={item.step}>
                      <span className="timeline-step" aria-hidden="true" />
                      <span className="timeline-label">STEP {item.step}</span>
                      <h4>{item.title}</h4>
                      <p>{item.detail}</p>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="code-frame">
                <div className="code-bar">
                  <span>{t.playground.agent.snippetTitle}</span>
                  <span>bash</span>
                </div>
                <CodeBlock code={t.playground.agent.snippet} lang="bash" type />
              </div>
            </div>

            <div className="rail-split pg-group">
              <div className="rail-intro">
                <h3>{t.playground.agentPrompt.title}</h3>
                <p>{t.playground.agentPrompt.body}</p>
                <a className="btn sm primary docs-side-cta" href="/live">
                  {t.nav.playgroundCta}
                </a>
              </div>
              <div className="code-frame scrollable">
                <div className="code-bar">
                  <span>{t.playground.agentPrompt.snippetTitle}</span>
                  <span className="code-bar-side">
                    <span>prompt</span>
                    <CopyButton
                      text={t.playground.agentPrompt.snippet}
                      copyLabel={t.quickstart.copyLabel}
                      copiedLabel={t.quickstart.copiedLabel}
                    />
                  </span>
                </div>
                <CodeBlock code={t.playground.agentPrompt.snippet} lang="text" />
              </div>
            </div>

            <div className="matrix-3 pg-group">
              {t.playground.panels.map((item) => (
                <article className="matrix-cell" key={item.index}>
                  <div className="matrix-top">
                    <span className="matrix-icon">
                      <ThesisIcon index={item.index} />
                    </span>
                    <span className="matrix-index">{item.index}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>

            <div className="tutorial-callout warn pg-group">
              <strong>{t.playground.callout.title}</strong>
              <p>{t.playground.callout.body}</p>
            </div>
          </div>
        </RevealSection>
          </>
          </main>

          <footer className="footer">
        <div className="wrap footer-grid">
          <div>
            <BrandWordmark onClick={goTop} />
            <p className="footer-summary">{t.footer.summary}</p>
            <p className="footer-meta">{t.footer.meta}</p>
          </div>
          <div>
            <h4>{t.footer.appsTitle}</h4>
            <ul>
              {t.footer.apps.map((item) => (
                <li key={item.label}>
                  <a href={item.href} target="_blank" rel="noreferrer">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4>{t.footer.docsTitle}</h4>
            <ul>
              {t.footer.docs.map((doc) => (
                <li key={doc.label}>
                  <a className="mono" style={{ fontSize: 12.5 }} href={doc.href} target="_blank" rel="noreferrer">
                    {doc.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
