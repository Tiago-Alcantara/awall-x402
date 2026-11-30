import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  admin,
  createPlaygroundWallet,
  demoCredentials,
  gatewayUrl,
  login as signIn,
  logout as signOut,
  payOffer,
  publicGet,
  streamTicket,
  streamUrl,
  whoami,
  type ConsoleUser,
  type LiveEvent,
  type PageInfo,
} from "./api";
import {
  balanceLookupErrorMessage,
  browserLocalStorage,
  clearPublicWallet,
  fetchTestnetXlmBalance,
  loadPublicWallet,
  savePublicWallet,
  stellarExpertAccountUrl,
  walletGenerationErrorMessage,
  type StoredPublicWallet,
} from "./wallet";
import { Flow } from "./FlowView";
import { LiveFlow, type LiveFlowHandle } from "./LiveFlow";
import { MenuButton, useSideMenu } from "./SideMenu";
import { COPY, STORAGE_KEY, initialLang, type Copy, type Lang } from "./i18n";
import { AGENT_PROMPT_EN, AGENT_PROMPT_PT } from "./agentPrompt";
import {
  applyLiveEvent,
  defaultAssetDirectory,
  extendAssetDirectory,
  landedLiveRows,
  landLiveRow,
  liveEventKey,
  parseLiveEvent,
  unseenLiveEvents,
  type AssetDirectory,
  type FlowTrail,
} from "./flow";

const TABS = [
  "live",
  "flow",
  "requests",
  "revenue",
  "identities",
  "payments",
  "policy",
  "wallet",
  "health",
  "tutorial",
] as const;

type TabId = (typeof TABS)[number];

type Tab = TabId | "identity" | "pay" | "login";

type Location = { tab: Tab; offerId?: string; identityId?: string };

/** Prefix the console is served under: `/console` in development, empty at the root. */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function readLocation(): Location {
  let pathname = window.location.pathname;
  if (BASE && (pathname === BASE || pathname.startsWith(`${BASE}/`))) {
    pathname = pathname.slice(BASE.length);
  }
  const path = pathname.replace(/\/$/, "") || "/";
  const pay = /^\/pay\/([^/]+)$/.exec(path);
  if (pay?.[1]) return { tab: "pay", offerId: decodeURIComponent(pay[1]) };
  if (path === "/login") return { tab: "login" };
  const identity = /^\/identities\/([^/]+)$/.exec(path);
  if (identity?.[1]) return { tab: "identity", identityId: decodeURIComponent(identity[1]) };
  const name = path.slice(1);
  const known = TABS.some((id) => id === name);
  return { tab: known ? (name as Tab) : "live" };
}

function go(path: string): void {
  window.history.pushState(null, "", `${BASE}${path}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [location, setLocation] = useState<Location>(readLocation);
  const menu = useSideMenu();
  /** `undefined` while the session is still being checked. */
  const [user, setUser] = useState<ConsoleUser | null | undefined>(undefined);
  /** `AWALL_READONLY_CONTROL` on the gateway: admin writes answer 403. `undefined` until `/auth/me` responds. */
  const [readOnlyControl, setReadOnlyControl] = useState<boolean | undefined>(undefined);
  /** Remember a `409 not_testnet` probe for the session so tab switches keep the notice. */
  const [walletNotTestnet, setWalletNotTestnet] = useState(false);
  /** The login-time tutorial prompt. Set by `handleSignedIn`, so it shows once per login. */
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    const sync = () => setLocation(readLocation());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const t = COPY[lang];
  const checkout = location.tab === "pay" && location.offerId !== undefined;
  const stream = useLiveStream(
    !checkout && user !== null && user !== undefined && location.tab !== "login",
    t,
  );

  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors.
    }
  }, [lang]);

  useEffect(() => {
    // The checkout is public and has no session to ask about.
    if (checkout) return;
    let cancelled = false;
    void whoami()
      .then((me) => {
        if (cancelled) return;
        setUser(me?.user ?? null);
        setReadOnlyControl(me?.readOnlyControl);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setReadOnlyControl(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [checkout]);

  useEffect(() => {
    if (checkout || !user || readOnlyControl !== undefined) return;
    let cancelled = false;
    void whoami()
      .then((me) => {
        if (cancelled || !me) return;
        setReadOnlyControl(me.readOnlyControl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [checkout, user, readOnlyControl]);

  const handleSignedIn = useCallback(async (signedInUser: ConsoleUser): Promise<void> => {
    // Fetch `/auth/me` before leaving the login screen so `readOnlyControl` is
    // known on first render of the Policy tab without exposing write controls.
    const me = await whoami().catch(() => null);
    setReadOnlyControl(me?.readOnlyControl);
    setWalletNotTestnet(false);
    setUser(me?.user ?? signedInUser);
    // Once per login: only this handler opens the onboarding, so a reload on a
    // live session (the `whoami` path above) never reopens it.
    setShowOnboarding(true);
  }, []);

  // The URL follows the session: no session means `/login`, and a session
  // means anything but. Navigation is a side effect, so it is not done while
  // rendering.
  useEffect(() => {
    if (checkout || user === undefined) return;
    if (user === null && location.tab !== "login") go("/login");
    if (user !== null && location.tab === "login") go("/live");
  }, [checkout, user, location.tab]);

  if (location.tab === "pay" && location.offerId) {
    return <Checkout offerId={location.offerId} t={t} lang={lang} onLangChange={setLang} />;
  }

  if (user === undefined) {
    return <p className="empty">{t.common.loading}</p>;
  }

  // No session: the login screen, whatever the URL still says.
  if (user === null) {
    return <Login onSignedIn={handleSignedIn} t={t} lang={lang} onLangChange={setLang} />;
  }

  // Signed in and on `/login`: the effect above is already moving away.
  if (location.tab === "login") {
    return <p className="empty">{t.common.loading}</p>;
  }

  return (
    <div className={`console-frame${menu.collapsed ? " side-collapsed" : ""}${menu.open ? " side-open" : ""}`}>
      <aside className="console-side" id="console-side">
        <button
          type="button"
          className="side-close"
          aria-label={t.shell.menuClose}
          onClick={menu.close}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
        <button
          type="button"
          className="console-brand"
          onClick={() => {
            menu.close();
            go("/live");
          }}
          aria-label={t.shell.brandAria}
        >
          <BrandMark />
          <span>AWall</span>        </button>

        <nav className="console-nav" aria-label={t.shell.navAria}>
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              title={t.tabs[id]}
              aria-current={location.tab === id || (id === "identities" && location.tab === "identity") ? "page" : undefined}
              onClick={() => {
                menu.close();
                go(`/${id}`);
              }}
            >
              <NavIcon name={id} />
              <span>{t.tabs[id]}</span>
            </button>
          ))}
        </nav>

        <div className="console-side-links">
          {stream.error ? (
            <span className="cp-pill err"><i className="live-dot err" />{t.shell.sseReconnecting}</span>
          ) : (
            <span className="cp-pill ok"><i className="live-dot ok" />{t.shell.sseLive}</span>
          )}
          {readOnlyControl === true && <span className="cp-pill warn">{t.shell.readOnly}</span>}
          <LangSwitch lang={lang} onChange={setLang} ariaLabel={t.common.langAria} />
        </div>

        <div className="console-side-foot" aria-label={t.shell.railsAria}>
          <div>
            <span><i className="live-dot stellar" aria-hidden="true" />{t.shell.stellarRail}</span>
            <span>TESTNET</span>
          </div>
          <div>
            <span><i className="live-dot pix" aria-hidden="true" />{t.shell.pixRail}</span>
            <span>ABACATEPAY</span>
          </div>
          <SessionBar user={user} t={t} />
        </div>
      </aside>
      {menu.open && (
        <button type="button" className="side-backdrop" tabIndex={-1} aria-label={t.shell.menuClose} onClick={menu.close} />
      )}

      <div className="console-main">
        <MenuButton
          expanded={menu.expanded}
          onClick={menu.toggle}
          openLabel={t.shell.menuOpen}
          closeLabel={t.shell.menuClose}
          controls="console-side"
        />

        <div key={`${location.tab}:${location.identityId ?? ""}`} className="panel-animate">
          {location.tab === "live" && (
            <Live rows={stream.rows} error={stream.error} onOpenTutorial={() => go("/tutorial")} t={t} />
          )}
          {location.tab === "flow" && (
            <Flow
              trails={stream.trails}
              error={stream.error}
              assets={stream.assets}
              onClear={stream.clearTrails}
              onNavigateIdentity={(identityId) => go(`/identities/${encodeURIComponent(identityId)}`)}
              t={t}
            />
          )}
          {location.tab === "requests" && <Requests t={t} />}
          {location.tab === "revenue" && <Revenue t={t} />}
          {location.tab === "identities" && <Identities t={t} />}
          {location.tab === "identity" && location.identityId && <IdentityDetail id={location.identityId} t={t} />}
          {location.tab === "payments" && <Payments t={t} />}
          {location.tab === "policy" && <Policy readOnly={readOnlyControl} t={t} />}
          {location.tab === "wallet" && (
            <Wallet notTestnet={walletNotTestnet} onNotTestnet={() => setWalletNotTestnet(true)} t={t} />
          )}
          {location.tab === "health" && <Health t={t} />}
          {location.tab === "tutorial" && <Tutorial t={t} onBackToLive={() => go("/live")} />}
        </div>
      </div>

      {showOnboarding && (
        <OnboardingModal
          t={t}
          onGo={() => {
            setShowOnboarding(false);
            go("/tutorial");
          }}
          onDismiss={() => setShowOnboarding(false)}
        />
      )}
    </div>
  );
}

function LangSwitch({
  lang,
  onChange,
  ariaLabel,
}: {
  lang: Lang;
  onChange: (lang: Lang) => void;
  ariaLabel: string;
}) {
  return (
    <div className="lang-switch" role="group" aria-label={ariaLabel}>
      <button type="button" aria-pressed={lang === "pt"} onClick={() => onChange("pt")}>
        PT
      </button>
      <button type="button" aria-pressed={lang === "en"} onClick={() => onChange("en")}>
        EN
      </button>
    </div>
  );
}

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <img src={`${BASE}/logo-icon.png`} alt="" width="18" height="18" />
    </span>
  );
}

function NavIcon({ name }: { name: TabId }) {
  switch (name) {
    case "live":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="2" />
          <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14" />
        </svg>
      );
    case "flow":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="19" r="3" />
          <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
          <circle cx="18" cy="5" r="3" />
        </svg>
      );
    case "requests":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case "revenue":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M12 8v8m-4-5h8" />
        </svg>
      );
    case "identities":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        </svg>
      );
    case "payments":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    case "policy":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case "wallet":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4" />
          <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
          <path d="M18 12a2 2 0 0 0-2 2c0 1.1.9 2 2 2h4v-4h-4z" />
        </svg>
      );
    case "health":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      );
    case "tutorial":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
  }
}

function Login({
  onSignedIn,
  t,
  lang,
  onLangChange,
}: {
  onSignedIn: (user: ConsoleUser) => Promise<void>;
  t: Copy;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
}) {
  const demo = demoCredentials();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signInWith(user: string, pass: string): Promise<void> {
    setBusy(true);
    setError("");
    try {
      const result = await signIn(user, pass);
      // The typed password is dropped either way: nothing keeps it after the
      // call.
      setPassword("");
      if (!result.ok) {
        // The gateway answers the same for an unknown user and a wrong password,
        // and so does this screen.
        setError(result.status === 401 ? t.login.badCredentials : t.common.gatewayDown);
        return;
      }
      await onSignedIn(result.user);
    } catch {
      setPassword("");
      setError(t.common.gatewayDown);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    await signInWith(username, password);
  }

  const langSwitch = (
    <div className="lang-float">
      <LangSwitch lang={lang} onChange={onLangChange} ariaLabel={t.common.langAria} />
    </div>
  );

  // A demo build knows the credentials, so a form would only decorate the
  // screen: brand, one line and one button.
  if (demo) {
    return (
      <div className="login">
        {langSwitch}
        <div className="panel">
          <div className="console-brand">
            <BrandMark />
            <span>AWall</span>          </div>
          <p className="lede">{t.login.demoLede}</p>
          {error && <p className="banner bad">{error}</p>}
          <button
            type="button"
            className="btn primary login-demo"
            disabled={busy}
            onClick={() => void signInWith(demo.username, demo.password)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
            {busy ? t.login.busy : t.login.demoButton}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login">
      {langSwitch}
      <form className="panel" onSubmit={(event) => void submit(event)}>
        <div className="console-brand">
          <BrandMark />
          <span>AWall</span>        </div>
        <p className="lede">{t.login.operatorLede}</p>
        <label htmlFor="username">{t.login.username}</label>
        <input
          id="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          autoFocus
        />
        <label htmlFor="password">{t.login.password}</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
        />
        {error && <p className="banner bad">{error}</p>}
        <button className="btn primary" type="submit" disabled={busy || !username || !password}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          {busy ? t.login.busy : t.login.submit}
        </button>
      </form>
    </div>
  );
}

function SessionBar({ user, t }: { user: ConsoleUser; t: Copy }) {
  return (
    <div className="console-foot-session">
      <span className="console-foot-user" title={user.username}>
        {user.username}
      </span>
      <button
        type="button"
        className="btn sm quiet"
        onClick={() => {
          // Signing out leaves the console for `/documentacao/`, a different
          // app (apps/landing), so this is a full navigation, not `go()`. No
          // state is cleared first: the SPA unloads, and skipping `setUser`
          // keeps the `/login` effect from ever flashing that screen.
          void signOut().then(() => window.location.assign("/documentacao/"));
        }}
      >
        {t.shell.signOut}
      </button>
    </div>
  );
}

function useAdmin<T>(path: string, fallback: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    admin(path)
      .then(async (response) => {
        if (!response.ok) throw new Error(`${response.status}`);
        return response.json() as Promise<T>;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : fallback);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, fallback]);

  return { data, error, loading };
}

function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  return (
    <span className={`cp-pill ${normalized}`}>
      <span className="pill-dot" />
      {value}
    </span>
  );
}

function useLiveStream(enabled: boolean, t: Copy) {
  const [rows, setRows] = useState<LiveEvent[]>([]);
  const [trails, setTrails] = useState<FlowTrail[]>([]);
  const [assets, setAssets] = useState<AssetDirectory>(defaultAssetDirectory);
  const [error, setError] = useState("");
  const assetsRef = useRef(assets);
  const fetchingAssetsRef = useRef(false);
  assetsRef.current = assets;

  useEffect(() => {
    if (!enabled) {
      setRows([]);
      setTrails([]);
      setError("");
      return;
    }

    let stopped = false;
    let source: EventSource | null = null;
    let retry = 0;

    const resolveCustomAsset = (asset: string) => {
      if (assetsRef.current[asset]?.network || fetchingAssetsRef.current) return;
      fetchingAssetsRef.current = true;
      void admin("/awall/payments")
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { offers?: Record<string, unknown>[] } | null) => {
          if (!stopped && body?.offers) {
            setAssets((current) => extendAssetDirectory(current, body.offers ?? []));
          }
        })
        .catch(() => {})
        .finally(() => {
          fetchingAssetsRef.current = false;
        });
    };

    const onEvent = (event: MessageEvent) => {
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = parseLiveEvent(raw, event.type);
      if (!parsed) return;
      setRows((current) => [parsed, ...current].slice(0, 80));
      setTrails((current) => applyLiveEvent(current, parsed));
      if (parsed.type === "payment" && parsed.rail === "exact" && parsed.asset) {
        resolveCustomAsset(parsed.asset);
      }
    };

    /**
     * A ticket is single use, so a dropped stream needs a new one. The browser
     * would reconnect with the spent ticket and be refused, so the retry closes
     * the source and mints again.
     */
    const open = async () => {
      try {
        const ticket = await streamTicket();
        if (stopped) return;
        const opened = new EventSource(streamUrl(ticket));
        source = opened;
        opened.addEventListener("request", onEvent);
        opened.addEventListener("payment", onEvent);
        opened.addEventListener("open", () => setError(""));
        opened.onerror = () => {
          opened.close();
          if (stopped) return;
          setError(t.live.streamDropped);
          retry = window.setTimeout(() => void open(), 2000);
        };
      } catch {
        if (stopped) return;
        setError(t.live.streamOpenFailed);
        retry = window.setTimeout(() => void open(), 5000);
      }
    };

    void open();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      source?.close();
    };
  }, [enabled, t]);

  const clearTrails = useCallback(() => setTrails([]), []);

  return { rows, trails, assets, error, clearTrails };
}

const LIVE_PAGE_SIZE = 10;

/** Page size of the client-paginated data tables (matches the live table). */
const TABLE_PAGE_SIZE = 20;

/**
 * Client-side pagination for the data tables, same behavior as the live
 * table: a fresh dataset returns to page 1, and a dataset that shrank under
 * the current page clamps it instead of leaving an empty screen.
 */
function useTablePage<T>(rows: readonly T[]) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / TABLE_PAGE_SIZE));
  useEffect(() => setPage(1), [rows]);
  useEffect(() => {
    setPage((current) => (current > totalPages ? totalPages : current));
  }, [totalPages]);
  const currentPage = Math.min(page, totalPages);
  return {
    pageRows: rows.slice((currentPage - 1) * TABLE_PAGE_SIZE, currentPage * TABLE_PAGE_SIZE),
    currentPage,
    totalPages,
    setPage,
  };
}

function TablePager({
  currentPage,
  totalPages,
  setPage,
  t,
}: {
  currentPage: number;
  totalPages: number;
  setPage: (page: number) => void;
  t: Copy;
}) {
  return (
    <div className="pager">
      <button
        className="pager-arrow"
        type="button"
        aria-label={t.common.previous}
        disabled={currentPage <= 1}
        onClick={() => setPage(currentPage - 1)}
      >
        ‹
      </button>
      <span className="mono pager-status">
        {t.common.pageOf(currentPage, totalPages)}
      </span>
      <button
        className="pager-arrow"
        type="button"
        aria-label={t.common.next}
        disabled={currentPage >= totalPages}
        onClick={() => setPage(currentPage + 1)}
      >
        ›
      </button>
    </div>
  );
}

function Live({
  rows,
  error,
  onOpenTutorial,
  t,
}: {
  rows: LiveEvent[];
  error: string;
  onOpenTutorial: () => void;
  t: Copy;
}) {
  const [decision, setDecision] = useState("");
  const [identity, setIdentity] = useState("");
  const [page, setPage] = useState(1);
  const flowRef = useRef<LiveFlowHandle>(null);
  // Rows already in the stream when the tab mounts are history, not arrivals:
  // they seed the dedupe set instead of the scene, so a tab remount restores
  // the state without replaying the entry animation.
  const seenRef = useRef<Set<string> | null>(null);
  if (seenRef.current === null) {
    seenRef.current = new Set(rows.map(liveEventKey));
  }
  // The same backlog also seeds the landed set: history renders at once, and
  // only arrivals after the mount wait for their particle to reach the wall.
  const [landed, setLanded] = useState<ReadonlySet<string>>(
    () => new Set(seenRef.current ?? []),
  );

  // Every SSE event becomes a particle, oldest first, paced by the scene's own
  // queue. Keys deduplicate the same event across renders; the mount-time seed
  // above keeps remounts from replaying rows the stream already holds. Each
  // new row joins the table when its packet lands on the wall, so the reader
  // sees the decision with the animation, not before it. A scene that cannot
  // play the event — unmounted canvas, reduced motion, a decision the scene
  // draws no packet for, a queue saturated by a burst — releases the row at
  // once: the animation never gates the data.
  useEffect(() => {
    const seen = seenRef.current;
    if (!seen) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const row of unseenLiveEvents(rows, seen)) {
      const key = liveEventKey(row);
      const release = () => setLanded((current) => landLiveRow(current, key));
      if (reduced || !flowRef.current?.push(row, release)) release();
    }
    if (seen.size > 400) seenRef.current = new Set([...seen].slice(-200));
  }, [rows]);

  const visible = landedLiveRows(rows, landed).filter((row) => {
    if (decision && row.decision !== decision) return false;
    if (identity && !row.identityId.includes(identity)) return false;
    return true;
  });

  // New events are prepended, so page 1 always tracks the newest rows; later
  // pages keep their index and let the data shift under them. The stored page
  // only needs clamping when the filtered list shrinks — old rows sliding past
  // the 80-row cap under an active filter — never while the stream only grows.
  const totalPages = Math.max(1, Math.ceil(visible.length / LIVE_PAGE_SIZE));

  useEffect(() => {
    setPage(1);
  }, [decision, identity]);

  // Functional update, not a stale `page` read: when a filter change shrinks
  // totalPages in the same commit, the reset's queued setPage(1) feeds this
  // updater and page 1 still wins. With no filter change it just clamps.
  useEffect(() => {
    setPage((current) => (current > totalPages ? totalPages : current));
  }, [totalPages]);

  const currentPage = Math.min(page, totalPages);
  const pageRows = visible.slice((currentPage - 1) * LIVE_PAGE_SIZE, currentPage * LIVE_PAGE_SIZE);

  return (
    <section>
      <h1>
        {t.live.title}
        <button type="button" className="btn sm quiet live-howto" onClick={onOpenTutorial}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          {t.live.howTo}
        </button>
      </h1>
      <p className="lede">{t.live.lede}</p>
      {error && <p className="banner bad">{error}</p>}
      <LiveFlow ref={flowRef} labels={t.scene} />
      <div className="console-filters">
        <input
          value={identity}
          onChange={(event) => setIdentity(event.target.value)}
          placeholder={t.common.filterIdentityPlaceholder}
          aria-label={t.common.filterIdentityAria}
        />
        <select
          value={decision}
          onChange={(event) => setDecision(event.target.value)}
          aria-label={t.live.filterDecisionAria}
        >
          <option value="">{t.live.allDecisions}</option>
          <option value="allow_free">allow_free</option>
          <option value="allow_credit">allow_credit</option>
          <option value="payment_required">payment_required</option>
          <option value="refunded">refunded</option>
        </select>
      </div>
      {visible.length === 0 ? (
        <div className="panel empty">
          {t.live.empty}
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t.live.colWhen}</th>
                  <th>{t.live.colIdentity}</th>
                  <th>{t.live.colRoute}</th>
                  <th>{t.live.colDecision}</th>
                  <th>{t.live.colCredits}</th>
                  <th>{t.live.colStatus}</th>
                  <th>{t.live.colLatency}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, index) => (
                  <tr key={`${row.at}-${index}`}>
                    <td className="mono">{row.at.length >= 19 ? row.at.slice(11, 19) : "—"}</td>
                    <td className="mono" style={{ color: "var(--accent)" }}>{row.identityId || "—"}</td>
                    <td>{row.type === "payment" ? <span className="cp-pill allow_credit">{t.live.paymentPill(row.rail ?? "")}</span> : (row.route ?? "—")}</td>
                    <td>
                      {row.decision ? <StatusPill value={row.decision} /> : <StatusPill value={row.rail ?? "payment"} />}
                    </td>
                    <td className="mono">{row.credits ?? row.creditedCredits ?? "—"}</td>
                    <td className="mono">{row.originStatus ?? "—"}</td>
                    <td className="mono">{row.latencyMs !== undefined ? `${row.latencyMs}ms` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
        </>
      )}
    </section>
  );
}

function OnboardingModal({
  t,
  onGo,
  onDismiss,
}: {
  t: Copy;
  onGo: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onDismiss}>
      <div
        className="modal panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="onboarding-title">{t.onboarding.title}</h2>
        <p>{t.onboarding.body}</p>
        <div className="modal-actions">
          <button type="button" className="btn primary" onClick={onGo} autoFocus>
            {t.onboarding.go}
          </button>
          <button type="button" className="btn quiet" onClick={onDismiss}>
            {t.onboarding.dismiss}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shot kinds zip with `t.tutorial.screens`, kept in the nav order after `live`. */
const TUTORIAL_SHOTS = [
  "flow",
  "requests",
  "revenue",
  "identities",
  "payments",
  "policy",
  "wallet",
  "health",
] as const;

type ShotKind = "live" | (typeof TUTORIAL_SHOTS)[number];

function Tutorial({ t, onBackToLive }: { t: Copy; onBackToLive: () => void }) {
  const prompt = t.lang === "pt" ? AGENT_PROMPT_PT : AGENT_PROMPT_EN;
  return (
    <section>
      <h1>{t.tutorial.title}</h1>
      <p className="lede">{t.tutorial.lede}</p>

      <article className="tut-feature panel">
        <div className="tut-feature-copy">
          <h2>{t.tutorial.featuredTitle}</h2>
          <p>{t.tutorial.featuredBody}</p>
          <ul>
            {t.tutorial.featuredPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <button type="button" className="btn sm" onClick={onBackToLive}>
            {t.tutorial.featuredCta}
          </button>
        </div>
        <TutorialShot kind="live" label={t.tabs.live} />
      </article>

      <h2 className="tut-screens-title">{t.tutorial.screensTitle}</h2>
      <div className="tut-grid">
        {t.tutorial.screens.map((screen, index) => (
          <article key={screen.title} className="tut-card panel">
            <TutorialShot kind={TUTORIAL_SHOTS[index] ?? "requests"} label={screen.title} />
            <h3>{screen.title}</h3>
            <p>{screen.body}</p>
          </article>
        ))}
      </div>

      <div className="tut-prompt">
        <h2>{t.tutorial.promptTitle}</h2>
        <p className="lede">{t.tutorial.promptBody}</p>
        <div className="code-frame">
          <div className="code-bar">
            <span>{t.tutorial.promptSnippetTitle}</span>
            <span>{t.lang === "pt" ? "pt-BR" : "en"}</span>
          </div>
          <pre className="code-pre">{prompt}</pre>
        </div>
        <CopyButton text={prompt} label={t.tutorial.copyPrompt} t={t} />
      </div>
    </section>
  );
}

/**
 * Stylized miniature of a console screen — a decoration, not data: bars, dots
 * and pills suggest the layout so the explanation next to it lands on the
 * right screen. The whole block is `aria-hidden`; the copy carries the info.
 */
function TutorialShot({ kind, label }: { kind: ShotKind; label: string }) {
  return (
    <div className="tut-shot" aria-hidden="true">
      <div className="tut-shot-bar">
        <i />
        <i />
        <i />
        <span className="tut-shot-label">{label}</span>
      </div>
      <div className="tut-shot-body">
        <ShotBody kind={kind} />
      </div>
    </div>
  );
}

function ShotBody({ kind }: { kind: ShotKind }) {
  switch (kind) {
    case "live":
      return (
        <>
          <div className="shot-scene">
            <span className="shot-node" />
            <span className="shot-wire"><i className="shot-packet" /></span>
            <span className="shot-node accent" />
            <span className="shot-wire"><i className="shot-packet ok" /></span>
            <span className="shot-node" />
          </div>
          <div className="shot-table">
            <div className="shot-tr head"><i className="w18" /><i className="w26" /><i className="w20" /><i className="w24" /></div>
            <div className="shot-tr"><span className="shot-pill ok" /><i className="w34" /><i className="w22" /><i className="w14" /></div>
            <div className="shot-tr"><span className="shot-pill warn" /><i className="w28" /><i className="w18" /><i className="w14" /></div>
            <div className="shot-tr"><span className="shot-pill stellar" /><i className="w30" /><i className="w24" /><i className="w14" /></div>
            <div className="shot-tr"><span className="shot-pill ok" /><i className="w26" /><i className="w20" /><i className="w14" /></div>
          </div>
        </>
      );
    case "flow":
      return (
        <>
          <div className="shot-steps">
            <span className="shot-step"><i className="w50" /><i className="w34" /></span>
            <span className="shot-arrow">→</span>
            <span className="shot-step warn"><i className="w50" /><i className="w34" /></span>
            <span className="shot-arrow">→</span>
            <span className="shot-step stellar"><i className="w50" /><i className="w34" /></span>
            <span className="shot-arrow">→</span>
            <span className="shot-step ok"><i className="w50" /><i className="w34" /></span>
          </div>
          <div className="shot-table">
            <div className="shot-tr"><span className="shot-pill warn" /><i className="w30" /><i className="w20" /></div>
            <div className="shot-tr"><span className="shot-pill stellar" /><i className="w36" /><i className="w20" /></div>
            <div className="shot-tr"><span className="shot-pill ok" /><i className="w26" /><i className="w20" /></div>
          </div>
        </>
      );
    case "requests":
      return (
        <div className="shot-table">
          <div className="shot-tr head"><i className="w16" /><i className="w28" /><i className="w22" /><i className="w18" /></div>
          <div className="shot-tr"><i className="w14" /><i className="w34" /><i className="w24" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w14" /><i className="w30" /><i className="w28" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w14" /><i className="w36" /><i className="w20" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w14" /><i className="w26" /><i className="w24" /><i className="w16" /></div>
        </div>
      );
    case "revenue":
      return (
        <>
          <div className="shot-cards">
            <span className="shot-card"><i className="w70" /><i className="w50 big" /></span>
            <span className="shot-card"><i className="w60" /><i className="w40 big" /></span>
            <span className="shot-card"><i className="w70" /><i className="w45 big" /></span>
            <span className="shot-card"><i className="w55" /><i className="w40 big" /></span>
          </div>
          <div className="shot-cards compact">
            <span className="shot-card"><i className="w70" /><i className="w45 big" /></span>
            <span className="shot-card"><i className="w60" /><i className="w50 big" /></span>
            <span className="shot-card"><i className="w70" /><i className="w40 big" /></span>
          </div>
        </>
      );
    case "identities":
      return (
        <div className="shot-table">
          <div className="shot-tr head"><i className="w24" /><i className="w14" /><i className="w22" /><i className="w18" /></div>
          <div className="shot-tr"><i className="w36" /><span className="shot-pill accent" /><i className="w22" /><i className="w14" /></div>
          <div className="shot-tr"><i className="w32" /><span className="shot-pill ok" /><i className="w18" /><i className="w14" /></div>
          <div className="shot-tr"><i className="w38" /><span className="shot-pill warn" /><i className="w24" /><i className="w14" /></div>
          <div className="shot-tr"><i className="w30" /><span className="shot-pill accent" /><i className="w20" /><i className="w14" /></div>
        </div>
      );
    case "payments":
      return (
        <div className="shot-table">
          <div className="shot-tr head"><i className="w26" /><i className="w16" /><i className="w20" /><i className="w18" /></div>
          <div className="shot-tr"><i className="w34" /><span className="shot-pill stellar" /><i className="w20" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w30" /><span className="shot-pill pix" /><i className="w24" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w36" /><span className="shot-pill warn" /><i className="w18" /><i className="w16" /></div>
          <div className="shot-tr"><i className="w28" /><span className="shot-pill stellar" /><i className="w22" /><i className="w16" /></div>
        </div>
      );
    case "policy":
      return (
        <>
          <div className="shot-cards compact">
            <span className="shot-card"><i className="w70" /><i className="w45 big" /></span>
            <span className="shot-card"><i className="w60" /><i className="w50 big" /></span>
            <span className="shot-card"><i className="w70" /><i className="w40 big" /></span>
          </div>
          <div className="shot-code"><i className="w70" /><i className="w45" /><i className="w60" /><i className="w30" /><i className="w55" /></div>
        </>
      );
    case "wallet":
      return (
        <>
          <div className="shot-field"><i className="w70" /></div>
          <div className="shot-row-between"><span className="shot-btn" /><span className="shot-pill ok" /></div>
          <div className="shot-cards compact">
            <span className="shot-card"><i className="w60" /><i className="w45 big" /></span>
            <span className="shot-card"><i className="w70" /><i className="w40 big" /></span>
            <span className="shot-card"><i className="w55" /><i className="w50 big" /></span>
          </div>
        </>
      );
    case "health":
      return (
        <div className="shot-checks">
          <div className="shot-check"><span className="shot-dot" /><i className="w40" /><span className="shot-pill ok" /></div>
          <div className="shot-check"><span className="shot-dot" /><i className="w34" /><span className="shot-pill ok" /></div>
          <div className="shot-check"><span className="shot-dot" /><i className="w45" /><span className="shot-pill ok" /></div>
        </div>
      );
  }
}

function Requests({ t }: { t: Copy }) {
  const { data, error, loading } = useAdmin<{ rollups: Record<string, unknown>[] }>(
    "/awall/usage/rollups",
    t.common.requestFailed,
  );
  const rollups = data?.rollups ?? [];
  const { pageRows, currentPage, totalPages, setPage } = useTablePage(rollups);
  return (
    <section>
      <h1>{t.requests.title}</h1>
      <p className="lede">{t.requests.lede}</p>
      {loading && <p className="empty">{t.requests.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && rollups.length === 0 && <p className="empty">{t.requests.empty}</p>}
      {rollups.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.requests.colHour}</th>
                <th>{t.requests.colIdentity}</th>
                <th>{t.requests.colRoute}</th>
                <th>{t.requests.colRequests}</th>
                <th>{t.requests.colCredits}</th>
                <th>{t.requests.colPaid}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row, index) => (
                <tr key={index}>
                  <td className="mono">{String(row["hour"] ?? "")}</td>
                  <td className="mono" style={{ color: "var(--accent)" }}>{String(row["identityId"] ?? "")}</td>
                  <td>{String(row["route"] ?? "")}</td>
                  <td className="mono">{String(row["requests"] ?? "")}</td>
                  <td className="mono">{String(row["credits"] ?? "")}</td>
                  <td className="mono" style={{ color: "var(--good)" }}>{String(row["paidCredits"] ?? "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
        </div>
      )}
    </section>
  );
}

function Revenue({ t }: { t: Copy }) {
  const { data, error, loading } = useAdmin<Summary>(
    "/awall/stats/summary?window=24h",
    t.common.requestFailed,
  );
  return (
    <section>
      <h1>{t.revenue.title}</h1>
      <p className="lede">{t.revenue.lede}</p>
      {loading && <p className="empty">{t.revenue.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <div className="cp-cards">
          <article className="cp-card">
            <span>{t.revenue.cardRecovered}</span>
            <strong style={{ color: "var(--accent)" }}>{data.recoveredRequests}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardVolume}</span>
            <strong>{data.requests}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardCredits}</span>
            <strong>{data.credits}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardUsdc}</span>
            <strong style={{ color: "var(--stellar)" }}>{atomic(codeAmount(data.revenue, "USDC"))}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardNative}</span>
            <strong style={{ color: "var(--stellar)" }}>{atomic(codeAmount(data.revenue, "XLM"))}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardPix}</span>
            <strong style={{ color: "var(--pix)" }}>R$ {(Number(codeAmount(data.revenue, "BRL")) / 100).toFixed(2)}</strong>
          </article>
          <article className="cp-card">
            <span>{t.revenue.cardInfra}</span>
            <strong>${data.infra.estimatedUsd.toFixed(4)}</strong>
          </article>
        </div>
      )}
      {data && (
        <div className="panel" style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ color: "var(--text-2)", fontSize: 13 }}>{t.revenue.abuseAvg}</span>
          <span className="cp-pill wait"><span className="pill-dot" />{data.abuse.avgMultiplier.toFixed(2)}×</span>
        </div>
      )}
    </section>
  );
}

type Summary = {
  requests: number;
  recoveredRequests: number;
  credits: number;
  revenue: { rail: string; asset: string; code: string; count: number; amount: string }[];
  infra: { estimatedUsd: number };
  abuse: { avgMultiplier: number };
};

function codeAmount(rows: Summary["revenue"], code: string): string {
  const total = rows
    .filter((row) => row.code === code)
    .reduce((sum, row) => sum + BigInt(row.amount || "0"), 0n);
  return total.toString();
}

function atomic(value: string): string {
  try {
    const whole = BigInt(value || "0");
    const units = whole / 10_000_000n;
    const frac = (whole % 10_000_000n).toString().padStart(7, "0").slice(0, 2);
    return `${units}.${frac}`;
  } catch {
    return value;
  }
}

const PAGE_LIMIT = 20;

function Identities({ t }: { t: Copy }) {
  const [offset, setOffset] = useState(0);
  const { data, error, loading } = useAdmin<{ identities: Identity[]; page: PageInfo }>(
    `/awall/identities?limit=${PAGE_LIMIT}&offset=${offset}`,
    t.common.requestFailed,
  );
  const rows = data?.identities ?? [];
  const page = data?.page;
  return (
    <section>
      <h1>{t.identities.title}</h1>
      <p className="lede">{t.identities.lede}</p>
      {loading && <p className="empty">{t.identities.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && rows.length === 0 && offset === 0 && <p className="empty">{t.identities.empty}</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.identities.colId}</th>
                <th>{t.identities.colKind}</th>
                <th>{t.identities.colBalance}</th>
                <th>{t.identities.colAbuse}</th>
                <th>{t.identities.colMultiplier}</th>
                <th>{t.identities.colSeen}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <button className="cp-link" onClick={() => go(`/identities/${row.id}`)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                      </svg>
                      {row.id}
                    </button>
                  </td>
                  <td><span className="cp-pill neutral">{row.kind}</span></td>
                  <td className="mono" style={{ fontWeight: 600, color: "var(--good)" }}>{row.creditBalance}</td>
                  <td className="mono">{row.abuseScore.toFixed(2)}</td>
                  <td>
                    <span className={`cp-pill ${row.multiplier > 1.2 ? "wait" : "good"}`}>
                      {row.multiplier.toFixed(2)}×
                    </span>
                  </td>
                  <td className="mono">{row.lastSeenAt.slice(0, 16).replace("T", " ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page && (offset > 0 || page.hasMore) && (
        <div className="panel" style={{ marginTop: 14, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <button className="pager-arrow" type="button" aria-label={t.common.previous} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
            ‹
          </button>
          <span className="mono" style={{ color: "var(--text-2)", fontSize: 13 }}>
            {t.identities.rowsRange(offset + 1, offset + rows.length)}
          </span>
          <button className="pager-arrow" type="button" aria-label={t.common.next} disabled={page.nextOffset === null} onClick={() => setOffset(page.nextOffset ?? offset)}>
            ›
          </button>
        </div>
      )}
    </section>
  );
}

type Identity = {
  id: string;
  kind: string;
  abuseScore: number;
  multiplier: number;
  creditBalance: string;
  lastSeenAt: string;
};

function IdentityDetail({ id, t }: { id: string; t: Copy }) {
  const [offset, setOffset] = useState(0);
  const { data, error, loading } = useAdmin<{
    identity: Identity;
    ledger: Record<string, unknown>[];
    ledgerPage: PageInfo;
    payments: Record<string, unknown>[];
  }>(`/awall/identities/${id}?limit=${PAGE_LIMIT}&offset=${offset}`, t.common.requestFailed);
  const ledgerPage = data?.ledgerPage;
  return (
    <section>
      <button className="cp-link" style={{ marginBottom: 16 }} onClick={() => go("/identities")}>
        {t.identityDetail.back}
      </button>
      <h1>{t.identityDetail.titlePrefix} <span className="mono" style={{ color: "var(--accent)" }}>{id}</span></h1>
      {loading && <p className="empty">{t.identityDetail.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <div className="cp-cards" style={{ margin: "20px 0" }}>
          <div className="cp-card">
            <span>{t.identityDetail.cardBalance}</span>
            <strong style={{ color: "var(--good)" }}>{data.identity.creditBalance} {t.identityDetail.creditsUnit}</strong>
          </div>
          <div className="cp-card">
            <span>{t.identityDetail.cardMultiplier}</span>
            <strong>{data.identity.multiplier.toFixed(2)}×</strong>
          </div>
          <div className="cp-card">
            <span>{t.identityDetail.cardKind}</span>
            <strong>{data.identity.kind}</strong>
          </div>
        </div>
      )}
      {data && data.ledger.length === 0 && offset === 0 && <p className="empty">{t.identityDetail.ledgerEmpty}</p>}
      {data && data.ledger.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.identityDetail.colWhen}</th>
                <th>{t.identityDetail.colReason}</th>
                <th>{t.identityDetail.colDelta}</th>
              </tr>
            </thead>
            <tbody>
              {data.ledger.map((row, index) => {
                const delta = Number(row["deltaCredits"] ?? 0);
                return (
                  <tr key={index}>
                    <td className="mono">{String(row["createdAt"] ?? "")}</td>
                    <td>{String(row["reason"] ?? "")}</td>
                    <td className="mono" style={{ color: delta > 0 ? "var(--good)" : delta < 0 ? "var(--bad)" : "inherit", fontWeight: 600 }}>
                      {delta > 0 ? `+${delta}` : delta}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {ledgerPage && (offset > 0 || ledgerPage.hasMore) && (
        <div className="panel" style={{ marginTop: 14, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <button className="pager-arrow" type="button" aria-label={t.common.previous} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
            ‹
          </button>
          <span className="mono" style={{ color: "var(--text-2)", fontSize: 13 }}>
            {t.identityDetail.entriesRange(offset + 1, offset + (data?.ledger.length ?? 0))}
          </span>
          <button className="pager-arrow" type="button" aria-label={t.identityDetail.next} disabled={ledgerPage.nextOffset === null} onClick={() => setOffset(ledgerPage.nextOffset ?? offset)}>
            ›
          </button>
        </div>
      )}
    </section>
  );
}

function Payments({ t }: { t: Copy }) {
  const { data, error, loading } = useAdmin<{ payments: Record<string, unknown>[]; offers: Record<string, unknown>[] }>(
    "/awall/payments",
    t.common.requestFailed,
  );
  const payments = data?.payments ?? [];
  const offers = data?.offers ?? [];
  const { pageRows, currentPage, totalPages, setPage } = useTablePage(offers);
  return (
    <section>
      <h1>{t.payments.title}</h1>
      <p className="lede">{t.payments.lede}</p>
      {loading && <p className="empty">{t.payments.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && payments.length === 0 && offers.length === 0 && <p className="empty">{t.payments.empty}</p>}
      {offers.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.payments.colOfferId}</th>
                <th>{t.payments.colStatus}</th>
                <th>{t.payments.colUsdc}</th>
                <th>{t.payments.colNative}</th>
                <th>{t.payments.colPix}</th>
                <th>{t.payments.colPack}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={String(row["id"])}>
                  <td className="mono" style={{ color: "var(--accent)" }}>{String(row["id"])}</td>
                  <td><StatusPill value={String(row["status"])} /></td>
                  <td className="mono" style={{ color: "var(--stellar)" }}>{formatStellarAmount(String(row["priceUsdcAtomic"] ?? ""))}</td>
                  <td className="mono" style={{ color: "var(--stellar)" }}>{formatStellarAmount(String(row["priceXlmAtomic"] ?? ""))}</td>
                  <td className="mono" style={{ color: "var(--pix)" }}>R$ {(Number(row["priceBrlCents"] ?? 0) / 100).toFixed(2)}</td>
                  <td className="mono" style={{ color: "var(--good)", fontWeight: 600 }}>{String(row["packCredits"])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
        </div>
      )}
    </section>
  );
}

function Policy({ readOnly, t }: { readOnly: boolean | undefined; t: Copy }) {
  const { data, error, loading } = useAdmin<{ source: string; policy: PolicyDoc; versions: { id: string; appliedBy: string; createdAt: string }[] }>(
    "/awall/policy",
    t.common.requestFailed,
  );
  const original = useMemo(() => (data ? JSON.stringify(data.policy, null, 2) : ""), [data]);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const canEdit = readOnly === false;
  const versions = data?.versions ?? [];
  const { pageRows, currentPage, totalPages, setPage } = useTablePage(versions);

  useEffect(() => setDraft(original), [original]);

  async function apply() {
    setMessage("");
    // No actor header: the gateway records the signed-in user from the session.
    const response = await admin("/awall/policy", {
      method: "PUT",
      body: draft,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(t.policy.rejected(response.status));
      return;
    }
    setConfirming(false);
    setMessage(t.policy.applied(String((body as { version?: { id?: string } }).version?.id ?? "")));
  }

  return (
    <section>
      <h1>{t.policy.title}</h1>
      <p className="lede">{t.policy.ledePre}<span className="mono" style={{ color: "var(--accent)" }}>{data?.source ?? "…"}</span>{t.policy.ledePost}</p>
      {loading && <p className="empty">{t.policy.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <>
          <PolicySummary policy={data.policy} t={t} />
          {readOnly === true && (
            <p className="banner" style={{ marginTop: 16 }}>
              {t.policy.readOnlyBanner}
            </p>
          )}
          {canEdit && (
            <>
              <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{t.policy.editTitle}</h2>
              <textarea
                className="cp-textarea"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                aria-label={t.policy.editorAria}
                spellCheck={false}
              />
            </>
          )}
          {canEdit && (
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" type="button" onClick={() => setConfirming(true)} disabled={draft === original}>
                {t.policy.review}
              </button>
            </div>
          )}
          {canEdit && confirming && (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3 style={{ margin: "0 0 10px", fontSize: 16 }}>{t.policy.diffTitle}</h3>
              <p style={{ color: "var(--text-2)", fontSize: 13, margin: "0 0 12px" }}>{t.policy.diffHint}</p>
              <div className="cp-diff">
                <div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>{t.policy.diffCurrent}</span>
                  <pre>{original}</pre>
                </div>
                <div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--accent)" }}>{t.policy.diffNew}</span>
                  <pre>{draft}</pre>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn primary" type="button" onClick={() => void apply()}>
                  {t.policy.confirm}
                </button>
                <button className="cp-link" type="button" onClick={() => setConfirming(false)}>
                  {t.policy.cancel}
                </button>
              </div>
            </div>
          )}
          {message && <p className="banner" style={{ marginTop: 16 }}>{message}</p>}
          <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{t.policy.historyTitle}</h2>
          {versions.length === 0 ? (
            <p className="empty">{t.policy.historyEmpty}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t.policy.colVersion}</th>
                    <th>{t.policy.colAppliedBy}</th>
                    <th>{t.policy.colDate}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((version) => (
                    <tr key={version.id}>
                      <td className="mono" style={{ color: "var(--accent)" }}>{version.id}</td>
                      <td>{version.appliedBy}</td>
                      <td className="mono">{version.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

type FreeTierDoc = { window_seconds: number; credits: number; burst?: number };

/** What `GET /awall/policy` returns as `policy`: the parsed `@awall/policy` document. */
type PolicyDoc = {
  origin: string;
  payment?: { exact_assets?: string[] };
  free_tier: FreeTierDoc;
  defaults?: { unmatched?: "deny" | "free" | "charge"; credits?: number };
  pricing: {
    pack_credits: number;
    price_usdc: string;
    price_xlm: string;
    price_brl_cents: number;
    max_multiplier: number;
  };
  routes: { match: string; credits?: number; free?: boolean; metered?: boolean; free_tier?: FreeTierDoc }[];
};

/** Cents to `R$ 2,90`, in integer arithmetic: money is never a float. */
function formatBrl(cents: number, t: Copy): string {
  const sep = t.lang === "pt" ? "," : ".";
  return `R$ ${Math.trunc(cents / 100)}${sep}${String(cents % 100).padStart(2, "0")}`;
}

function PolicySummary({ policy, t }: { policy: PolicyDoc; t: Copy }) {
  const { pageRows, currentPage, totalPages, setPage } = useTablePage(policy.routes);
  const unmatched = policy.defaults?.unmatched ?? "deny";
  const unmatchedLabel =
    unmatched === "charge" ? t.policy.unmatched.charge(policy.defaults?.credits ?? 1) : t.policy.unmatched[unmatched];
  return (
    <>
      <div className="cp-cards">
        <article className="cp-card">
          <span>{t.policy.cardFreeTier}</span>
          <strong style={{ color: "var(--free)" }}>
            {t.policy.freeTierValue(policy.free_tier.credits, policy.free_tier.window_seconds)}
          </strong>
          <small>{t.policy.burst(policy.free_tier.burst ?? 0)}</small>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardPack}</span>
          <strong>{policy.pricing.pack_credits}</strong>
          <small>{t.policy.creditsUnit}</small>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardUsdc}</span>
          <strong style={{ color: "var(--stellar)" }}>{policy.pricing.price_usdc} USDC</strong>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardXlm}</span>
          <strong style={{ color: "var(--stellar)" }}>{policy.pricing.price_xlm} XLM</strong>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardPix}</span>
          <strong style={{ color: "var(--pix)" }}>{formatBrl(policy.pricing.price_brl_cents, t)}</strong>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardMultiplier}</span>
          <strong>{policy.pricing.max_multiplier}×</strong>
          <small>{t.policy.multiplierHint}</small>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardUnmatched}</span>
          <strong>{unmatched}</strong>
          <small>{unmatchedLabel}</small>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardAssets}</span>
          <strong style={{ color: "var(--stellar)" }}>
            {(policy.payment?.exact_assets ?? []).map((asset) => asset.toUpperCase()).join(" · ")}
          </strong>
        </article>
        <article className="cp-card">
          <span>{t.policy.cardOrigin}</span>
          <strong className="mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{policy.origin}</strong>
        </article>
      </div>
      <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{t.policy.routesTitle}</h2>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t.policy.colRoute}</th>
              <th>{t.policy.colCost}</th>
              <th>{t.policy.colKind}</th>
              <th>{t.policy.colQuota}</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((route) => (
              <tr key={route.match}>
                <td className="mono" style={{ color: "var(--accent)" }}>{route.match}</td>
                <td className="mono">{route.free ? "—" : route.credits}</td>
                <td>
                  {route.free ? (
                    <span className="cp-pill ok"><span className="pill-dot" />{t.policy.kindFree}</span>
                  ) : route.metered ? (
                    <span className="cp-pill accent"><span className="pill-dot" />{t.policy.kindMetered}</span>
                  ) : (
                    <span className="cp-pill"><span className="pill-dot" />{t.policy.kindCharged}</span>
                  )}
                </td>
                <td className="mono">
                  {route.free ? (
                    "—"
                  ) : route.free_tier ? (
                    t.policy.freeTierValue(route.free_tier.credits, route.free_tier.window_seconds)
                  ) : (
                    <span className="muted">{t.policy.quotaShared}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
      </div>
    </>
  );
}

function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function Wallet({
  notTestnet,
  onNotTestnet,
  t,
}: {
  notTestnet: boolean;
  onNotTestnet: () => void;
  t: Copy;
}) {
  const [wallet, setWallet] = useState<StoredPublicWallet | null>(() =>
    loadPublicWallet(browserLocalStorage()),
  );
  // Kept strictly in component memory so reload or tab switch wipes it.
  const [secret, setSecret] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [balanceStatus, setBalanceStatus] = useState<"idle" | "loading" | "confirmed" | "error">(
    "idle",
  );
  const [confirmedXlm, setConfirmedXlm] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>("");
  const [balanceError, setBalanceError] = useState("");
  const activeAddressRef = useRef<string | null>(wallet?.address ?? null);

  const applyBalanceLookup = useCallback(
    (target: StoredPublicWallet, result: Awaited<ReturnType<typeof fetchTestnetXlmBalance>>): void => {
      if (!result.ok) {
        setBalanceStatus("error");
        setBalanceError(balanceLookupErrorMessage(result, t.lang));
        return;
      }
      const updated: StoredPublicWallet = {
        ...target,
        lastKnownXlm: result.xlm,
        lastCheckedAt: result.checkedAt,
      };
      savePublicWallet(browserLocalStorage(), updated);
      setWallet(updated);
      setConfirmedXlm(result.xlm);
      setLastCheckedAt(result.checkedAt);
      setBalanceStatus("confirmed");
    },
    [t.lang],
  );

  const refreshBalance = useCallback(
    async (target: StoredPublicWallet): Promise<void> => {
      activeAddressRef.current = target.address;
      setBalanceStatus("loading");
      setBalanceError("");
      const result = await fetchTestnetXlmBalance(target.address);
      if (activeAddressRef.current !== target.address) return;
      applyBalanceLookup(target, result);
    },
    [applyBalanceLookup],
  );

  // On mount with a recovered public wallet (without re-showing any secret),
  // ask Horizon for the live XLM balance while keeping the saved reading labeled.
  useEffect(() => {
    const recovered = loadPublicWallet(browserLocalStorage());
    if (!recovered) return;
    let cancelled = false;
    activeAddressRef.current = recovered.address;
    setBalanceStatus("loading");
    setBalanceError("");
    void fetchTestnetXlmBalance(recovered.address).then((result) => {
      if (cancelled || activeAddressRef.current !== recovered.address) return;
      applyBalanceLookup(recovered, result);
    });
    return () => {
      cancelled = true;
    };
  }, [applyBalanceLookup]);

  async function generateWallet(): Promise<void> {
    setCreating(true);
    setCreateError("");
    const result = await createPlaygroundWallet();
    setCreating(false);

    if (!result.ok) {
      if (result.kind === "not_testnet") onNotTestnet();
      setCreateError(walletGenerationErrorMessage(result, t.lang));
      return;
    }

    const now = new Date().toISOString();
    const publicRecord: StoredPublicWallet = {
      network: result.wallet.network,
      address: result.wallet.address,
      lastKnownXlm: result.wallet.xlm,
      lastCheckedAt: now,
      createdAt: now,
    };
    activeAddressRef.current = publicRecord.address;
    savePublicWallet(browserLocalStorage(), publicRecord);
    setWallet(publicRecord);
    setSecret(result.wallet.secret);
    setConfirmedXlm(result.wallet.xlm);
    setLastCheckedAt(now);
    setBalanceStatus("confirmed");
    setBalanceError("");
  }

  function forgetWallet(): void {
    activeAddressRef.current = null;
    clearPublicWallet(browserLocalStorage());
    setWallet(null);
    setSecret(null);
    setConfirmedXlm(null);
    setLastCheckedAt("");
    setBalanceStatus("idle");
    setBalanceError("");
  }

  const visibleCreateError = notTestnet
    ? walletGenerationErrorMessage({ ok: false, kind: "not_testnet" }, t.lang)
    : createError;

  return (
    <section>
      <h1>
        {t.wallet.title}
        {notTestnet ? (
          <span className="cp-pill bad">
            <span className="pill-dot" />
            {t.wallet.pillOffTestnet}
          </span>
        ) : (
          <span className="cp-pill stellar">
            <span className="pill-dot" />
            {t.wallet.pillTestnet}
          </span>
        )}
      </h1>
      <p className="lede">
        {t.wallet.lede}
      </p>

      {!notTestnet && (
        <div className="wallet-toolbar">
          <button
            type="button"
            className="btn primary"
            disabled={creating}
            onClick={() => void generateWallet()}
          >
            {creating
              ? t.wallet.generating
              : wallet
                ? t.wallet.generateNew
                : t.wallet.generate}
          </button>
        </div>
      )}

      {visibleCreateError && (
        <div className="banner bad" role="alert" style={{ marginTop: 16 }}>
          <div>
            <strong>{t.wallet.createFailed}</strong>
            <div style={{ marginTop: 4 }}>{visibleCreateError}</div>
          </div>
        </div>
      )}

      {secret !== null && (
        <div
          className="panel wallet-secret-panel"
          role="region"
          aria-label={t.wallet.secretAria}
        >
          <div className="wallet-secret-header">
            <span className="cp-pill wait">
              <span className="pill-dot" />
              {t.wallet.secretPill}
            </span>
            <button type="button" className="cp-link" onClick={() => setSecret(null)}>
              {t.wallet.hideSecret}
            </button>
          </div>
          <p className="wallet-secret-warning">
            {t.wallet.warnPre}<strong>{t.wallet.warnStrong1}</strong>
            {t.wallet.warnMid}<strong>{t.wallet.warnStrong2}</strong>
            {t.wallet.warnPost}
          </p>
          <div className="wallet-code-box mono">{secret}</div>
          <div className="wallet-secret-actions">
            <CopyButton text={secret} label={t.wallet.copySecret} t={t} />
          </div>
          <p className="hint" style={{ marginTop: 12 }}>
            {t.wallet.hintPre}<span className="mono">STELLAR_SECRET</span>{t.wallet.hintMid}
            <span className="mono">@awall/agent-m2m</span>{t.wallet.hintPost}
          </p>
        </div>
      )}

      {wallet && secret === null && (
        <p className="banner" style={{ marginTop: 18 }}>
          {t.wallet.recovered}
        </p>
      )}

      {wallet && (
        <>
          <div className="cp-cards">
            <article className="cp-card">
              {balanceStatus === "confirmed" && confirmedXlm !== null ? (
                <>
                  <span>{t.wallet.balanceConfirmed}</span>
                  <strong style={{ color: "var(--good)" }}>{confirmedXlm} XLM</strong>
                  <p className="hint">
                    {t.wallet.confirmedAt(formatDateTime(lastCheckedAt || wallet.lastCheckedAt, t.locale))}
                  </p>
                </>
              ) : (
                <>
                  <span>{t.wallet.balanceLastRead}</span>
                  <strong>{wallet.lastKnownXlm} XLM</strong>
                  <p className="hint">
                    {balanceStatus === "loading"
                      ? t.wallet.balanceLoading
                      : t.wallet.balanceSavedAt(formatDateTime(wallet.lastCheckedAt, t.locale))}
                  </p>
                </>
              )}
            </article>
            <article className="cp-card">
              <span>{t.wallet.networkCard}</span>
              <strong style={{ color: "var(--stellar)", fontSize: 24 }}>{wallet.network}</strong>
              <p className="hint">{t.wallet.networkHint}</p>
            </article>
          </div>

          {balanceStatus === "error" && balanceError && (
            <div className="banner bad" role="alert">
              <div style={{ flex: 1 }}>
                <strong>{t.wallet.balanceErrorTitle}</strong>
                <div style={{ marginTop: 4 }}>{balanceError}</div>
              </div>
              <button
                type="button"
                className="btn sm quiet"
                onClick={() => void refreshBalance(wallet)}
              >
                {t.wallet.checkAgain}
              </button>
            </div>
          )}

          <div className="panel">
            <div className="wallet-field-label">{t.wallet.addressLabel}</div>
            <div className="wallet-code-box mono">{wallet.address}</div>
            <div className="wallet-actions">
              <CopyButton text={wallet.address} label={t.wallet.copyAddress} t={t} />
              <button
                type="button"
                className="btn sm quiet"
                disabled={balanceStatus === "loading"}
                onClick={() => void refreshBalance(wallet)}
              >
                {balanceStatus === "loading" ? t.wallet.checking : t.wallet.checkAgain}
              </button>
              <a
                className="btn sm quiet wallet-link"
                href={stellarExpertAccountUrl(wallet.network, wallet.address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.wallet.expertLink}
              </a>
              <button type="button" className="cp-link" onClick={forgetWallet}>
                {t.wallet.forget}
              </button>
            </div>
          </div>
        </>
      )}

      {!wallet && !notTestnet && !visibleCreateError && (
        <div className="panel empty" style={{ marginTop: 18 }}>
          {t.wallet.emptyPre}
          <strong>{t.wallet.emptyStrong}</strong>
          {t.wallet.emptyPost}
        </div>
      )}
    </section>
  );
}

function Health({ t }: { t: Copy }) {
  const { data, error, loading } = useAdmin<HealthChecks>("/awall/health/checks", t.common.requestFailed);
  const checks = data
    ? [
        {
          name: t.health.checkFacilitator,
          status: data.facilitator.status,
          detail:
            data.facilitator.status === "ok"
              ? `${data.facilitator.scheme ?? "exact"} · ${data.facilitator.network ?? ""}`
              : (data.facilitator.reason ?? data.facilitator.kind ?? "—"),
        },
        {
          name: t.health.checkDatabase,
          status: data.database.status,
          detail: data.database.code ? t.health.errorCode(data.database.code) : t.health.latency(data.database.latencyMs),
        },
        { name: t.health.checkPix, status: data.pix.status, detail: "AbacatePay" },
        { name: t.health.checkPayTo, status: data.payTo, detail: "—" },
      ]
    : [];
  const { pageRows, currentPage, totalPages, setPage } = useTablePage(checks);
  return (
    <section>
      <h1>{t.health.title}</h1>
      <p className="lede">{t.health.lede}</p>
      {loading && <p className="empty">{t.health.loading}</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <>
          <div className="cp-cards">
            <article className="cp-card">
              <span>{t.health.cardDecision}</span>
              <strong style={{ color: "var(--accent)" }}>{t.health.latency(data.decisionMs)}</strong>
              <small className="mono">{t.health.decisionHint(data.decision.probe, data.decision.kind)}</small>
            </article>
            <article className="cp-card">
              <span>{t.health.cardDatabase}</span>
              <strong style={{ color: data.database.status === "ok" ? "var(--ok)" : "var(--err)" }}>
                {t.health.latency(data.database.latencyMs)}
              </strong>
              <small>{t.health.status[data.database.status] ?? data.database.status}</small>
            </article>
            <article className="cp-card">
              <span>{t.health.cardRoutes}</span>
              <strong>{data.routes}</strong>
              <small>{t.health.routesHint}</small>
            </article>
          </div>
          <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{t.health.checksTitle}</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t.health.colCheck}</th>
                  <th>{t.health.colStatus}</th>
                  <th>{t.health.colDetail}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((check) => (
                  <HealthRow key={check.name} name={check.name} status={check.status} detail={check.detail} t={t} />
                ))}
              </tbody>
            </table>
            <TablePager currentPage={currentPage} totalPages={totalPages} setPage={setPage} t={t} />
          </div>
        </>
      )}
    </section>
  );
}

/** What `GET /awall/health/checks` returns (`apps/gateway/src/control.ts`). */
type HealthChecks = {
  decisionMs: number;
  decision: { probe: string; kind: string };
  routes: number;
  facilitator: { status: string; scheme?: string; network?: string; reason?: string; kind?: string };
  pix: { status: string };
  payTo: string;
  database: { status: string; latencyMs: number; code?: string };
};

function healthTone(status: string): "ok" | "warn" | "err" {
  if (status === "ok" || status === "configured") return "ok";
  return status === "not_configured" ? "warn" : "err";
}

function HealthRow({ name, status, detail, t }: { name: string; status: string; detail: string; t: Copy }) {
  return (
    <tr>
      <td>{name}</td>
      <td>
        <span className={`cp-pill ${healthTone(status)}`}>
          <span className="pill-dot" />
          {t.health.status[status] ?? status}
        </span>
      </td>
      <td className="mono" style={{ color: "var(--text-2)" }}>{detail}</td>
    </tr>
  );
}

function stellarRow(value: unknown, t: Copy) {
  if (!value || typeof value !== "object") {
    return <p className="muted">{t.checkout.stellarPending}</p>;
  }
  const stellar = value as {
    network?: string;
    payTo?: string;
    usdc?: { amount?: string; asset?: string; code?: string };
    xlm?: { amount?: string; asset?: string; code?: string };
  };
  return (
    <div style={{ marginTop: 12 }}>
      <p className="mono" style={{ fontSize: 12, color: "var(--text-2)", marginBottom: 10 }}>
        <span style={{ color: "var(--accent)" }}>{stellar.network}</span> → {stellar.payTo}
      </p>
      <div className="table-wrap" style={{ margin: 0 }}>
        <table className="data-table">
          <thead>
            <tr><th>{t.checkout.colAsset}</th><th>{t.checkout.colAmount}</th><th>{t.checkout.colContract}</th></tr>
          </thead>
          <tbody>
            {[stellar.usdc, stellar.xlm].filter(Boolean).map((row) => (
              <tr key={row?.code}>
                <td style={{ fontWeight: 600 }}>{row?.code}</td>
                <td className="mono" style={{ color: "var(--good)" }}>{formatStellarAmount(row?.amount)}</td>
                <td className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>{row?.asset}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatStellarAmount(atomic: string | undefined): string {
  if (!atomic) return "—";
  try {
    const whole = BigInt(atomic);
    const units = whole / 10_000_000n;
    const frac = (whole % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
    return frac ? `${units}.${frac}` : `${units}`;
  } catch {
    return atomic;
  }
}

function CopyButton({ text, label, t }: { text: string; label: string; t: Copy }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  const copy = useCallback(async () => {
    const done = await copyText(text);
    setState(done ? "done" : "failed");
    window.setTimeout(() => setState("idle"), 2000);
  }, [text]);

  return (
    <button type="button" className="copy" onClick={() => void copy()}>
      {state === "done" ? (
        <>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: "var(--good)" }}>
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {t.common.copied}
        </>
      ) : state === "failed" ? (
        t.common.copyManually
      ) : (
        <>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
          {label}
        </>
      )}
    </button>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Falls through to the textarea below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

function PixQr({ brCode, t }: { brCode: string; t: Copy }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    QRCode.toDataURL(brCode, { errorCorrectionLevel: "M", margin: 1, width: 280 })
      .then((url) => {
        if (!stopped) setSrc(url);
      })
      .catch(() => {
        if (!stopped) setFailed(true);
      });
    return () => {
      stopped = true;
    };
  }, [brCode]);

  if (failed) return <p className="muted">{t.checkout.qrFailed}</p>;
  if (!src) return <p className="muted">{t.checkout.qrGenerating}</p>;
  return (
    <div className="qr-container">
      <div className="qr-frame">
        <img src={src} alt={t.checkout.qrAlt} width={280} height={280} />
      </div>
    </div>
  );
}

function walletTerms(offerId: string, stellar: unknown): string {
  return JSON.stringify({ offerId, stellar }, null, 2);
}

function WalletPayment({ offerId, t }: { offerId: string; t: Copy }) {
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  const send = async () => {
    setState("sending");
    setError("");
    try {
      const answer = await payOffer(offerId, payment.trim());
      if (answer.status === 200) {
        setState("done");
        return;
      }
      setError(String(answer.body["error"] ?? t.checkout.genericError(answer.status)));
      setState("idle");
    } catch {
      setError(t.checkout.payError);
      setState("idle");
    }
  };

  if (state === "done") {
    return <p className="status-paid" style={{ marginTop: 12 }}>{t.checkout.accepted}</p>;
  }

  if (!open) {
    return (
      <button type="button" className="copy" onClick={() => setOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4" />
          <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
          <path d="M18 12a2 2 0 0 0-2 2c0 1.1.9 2 2 2h4v-4h-4z" />
        </svg>
        {t.checkout.payWithWallet}
      </button>
    );
  }

  return (
    <div className="wallet">
      <p className="muted" style={{ fontSize: 13, margin: "0 0 8px" }}>
        {t.checkout.signaturePre}
        <span className="mono" style={{ color: "var(--accent)" }}> PAYMENT-SIGNATURE</span>
        {t.checkout.signaturePost}
      </p>
      <textarea
        className="mono"
        rows={4}
        value={payment}
        onChange={(event) => setPayment(event.target.value)}
        placeholder="eyJ4NDAyVmVyc2lvbiI6Mi..."
      />
      {error && <p className="banner bad">{error}</p>}
      <button
        type="button"
        className="copy"
        disabled={state === "sending" || payment.trim().length === 0}
        onClick={() => void send()}
      >
        {state === "sending" ? t.checkout.sending : t.checkout.sendSigned}
      </button>
    </div>
  );
}

function Checkout({
  offerId,
  t,
  lang,
  onLangChange,
}: {
  offerId: string;
  t: Copy;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
}) {
  const [body, setBody] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      try {
        const response = await publicGet(`/awall/offers/${offerId}`);
        const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!stopped) {
          setStatus(response.status);
          setBody(json);
          setError("");
          if (response.status === 202) timer = window.setTimeout(() => void tick(), 2000);
        }
      } catch {
        if (!stopped) setError(t.checkout.commFailed);
      }
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [offerId, t]);

  const paid = status === 200;
  const brCode = typeof body?.["brCode"] === "string" ? body["brCode"] : "";
  const expired = status === 410;
  // The offer status lists only the assets this offer accepts: the labels are
  // derived from it, never hardcoded.
  const stellar = body?.["stellar"] as { usdc?: { code?: string }; xlm?: { code?: string } } | undefined;
  const assetCodes = [stellar?.usdc?.code, stellar?.xlm?.code].filter(
    (code): code is string => typeof code === "string",
  );
  const assetLabel = assetCodes.join(" / ");
  const assetHint =
    assetCodes.length > 1
      ? t.checkout.hintOneOf(assetCodes.length)
      : assetCodes.length === 1
        ? t.checkout.hintIn(assetCodes[0] ?? "")
        : t.checkout.hintWallet;

  return (
    <div className="pay-layout">
      <div className="pay-card">
        <div className="pay-header">
          <div className="console-brand">
            <BrandMark />
            <span>AWall</span>
            <span className="brand-tag">CHECKOUT</span>
          </div>
          <div className="nav-actions">
            <div className="offer-chip">
              <span>OFFER</span>
              <span style={{ color: "var(--accent)" }}>{offerId}</span>
            </div>
            <LangSwitch lang={lang} onChange={onLangChange} ariaLabel={t.common.langAria} />
          </div>
        </div>

        {error && <p className="banner bad">{error}</p>}
        {!body && !error && <p className="empty">{t.checkout.loading}</p>}
        {paid && (
          <div className="banner" style={{ background: "rgba(74, 222, 128, 0.1)", borderColor: "var(--good-border)", color: "var(--good)" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div>
              <strong>{t.checkout.paidTitle}</strong>
              <div style={{ fontSize: 13, marginTop: 2 }}>
                {t.checkout.paidDetail(String(body?.["creditedCredits"] ?? ""))}
              </div>
            </div>
          </div>
        )}
        {expired && (
          <div className="banner bad">
            {t.checkout.expired}
          </div>
        )}

        {status === 202 && (
          <div className="checkout-grid">
            <section className="checkout-panel rail-stellar">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span className="status-wait">
                  <span className="pulse-beacon" />
                  {t.checkout.stellarRail(assetLabel)}
                </span>
                <span className="cp-pill stellar">{t.checkout.autonomous}</span>
              </div>
              <p style={{ color: "var(--text-2)", fontSize: 13, margin: "0 0 12px" }}>
                {t.checkout.packPrefix}<strong style={{ color: "var(--text-pure)" }}>{String(body?.["packCredits"] ?? "—")} {t.checkout.creditsWord}</strong>{t.checkout.payPrefix}{assetHint}.
              </p>
              {stellarRow(body?.["stellar"], t)}
              {body?.["stellar"] ? (
                <div style={{ marginTop: 14 }}>
                  <CopyButton
                    text={walletTerms(offerId, body["stellar"])}
                    label={t.checkout.copyTerms}
                    t={t}
                  />
                  <WalletPayment offerId={offerId} t={t} />
                </div>
              ) : null}
            </section>

            <section className="checkout-panel rail-pix">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span className="status-wait">
                  <span className="pulse-beacon" />
                  {t.checkout.pixRail}
                </span>
                <span className="cp-pill pix">{t.checkout.humanInLoop}</span>
              </div>
              {brCode ? (
                <>
                  <PixQr brCode={brCode} t={t} />
                  <div className="br-box">{brCode}</div>
                  <CopyButton text={brCode} label={t.checkout.copyPix} t={t} />
                </>
              ) : (
                <p className="empty" style={{ padding: "16px 0" }}>{t.checkout.pixPending}</p>
              )}
              <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-2)" }}>
                <span>{t.checkout.amountLabel}</span>
                <strong style={{ color: "var(--text-pure)" }}>R$ {(Number(body?.["amountCents"] ?? 0) / 100).toFixed(2)}</strong>
              </div>
            </section>
          </div>
        )}

        {status === 404 && <p className="banner bad">{t.checkout.offerNotFound}</p>}
        <div style={{ textAlign: "center", marginTop: 24, fontSize: 12, color: "var(--text-3)", fontFamily: "var(--mono)" }}>
          {t.checkout.gatewayLine(gatewayUrl())}
        </div>
      </div>
    </div>
  );
}
