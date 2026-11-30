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
  ["live", "Ao vivo"],
  ["flow", "Fluxo"],
  ["requests", "Requisições"],
  ["revenue", "Receita"],
  ["identities", "Identidades"],
  ["payments", "Pagamentos"],
  ["policy", "Política"],
  ["wallet", "Carteira"],
  ["health", "Saúde"],
] as const;

type Tab = (typeof TABS)[number][0] | "identity" | "pay" | "login";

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
  const known = TABS.some(([id]) => id === name);
  return { tab: known ? (name as Tab) : "live" };
}

function go(path: string): void {
  window.history.pushState(null, "", `${BASE}${path}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function App() {
  const [location, setLocation] = useState<Location>(readLocation);
  /** `undefined` while the session is still being checked. */
  const [user, setUser] = useState<ConsoleUser | null | undefined>(undefined);
  /** `AWALL_READONLY_CONTROL` on the gateway: admin writes answer 403. `undefined` until `/auth/me` responds. */
  const [readOnlyControl, setReadOnlyControl] = useState<boolean | undefined>(undefined);
  /** Remember a `409 not_testnet` probe for the session so tab switches keep the notice. */
  const [walletNotTestnet, setWalletNotTestnet] = useState(false);

  useEffect(() => {
    const sync = () => setLocation(readLocation());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const checkout = location.tab === "pay" && location.offerId !== undefined;
  const stream = useLiveStream(!checkout && user !== null && user !== undefined && location.tab !== "login");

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
    return <Checkout offerId={location.offerId} />;
  }

  if (user === undefined) {
    return <p className="empty">Carregando…</p>;
  }

  // No session: the login screen, whatever the URL still says.
  if (user === null) {
    return <Login onSignedIn={handleSignedIn} />;
  }

  // Signed in and on `/login`: the effect above is already moving away.
  if (location.tab === "login") {
    return <p className="empty">Carregando…</p>;
  }

  return (
    <div className="console-frame">
      <aside className="console-side">
        <button type="button" className="console-brand" onClick={() => go("/live")} aria-label="AWall, ao vivo">
          <BrandMark />
          <span>AWall</span>
          <span className="brand-tag">x402</span>
        </button>
        <p className="console-side-desc">Gateway autônomo: 402 Payment Required substituindo o 429.</p>

        <nav className="console-nav" aria-label="Seções do console">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={location.tab === id || (id === "identities" && location.tab === "identity") ? "page" : undefined}
              onClick={() => go(`/${id}`)}
            >
              <NavIcon name={id} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="console-side-foot" aria-label="Trilhos de pagamento">
          <div>
            <span><i className="live-dot stellar" aria-hidden="true" />REDES CRIPTO</span>
            <span>TESTNET</span>
          </div>
          <div>
            <span><i className="live-dot pix" aria-hidden="true" />PIX RAIL</span>
            <span>ABACATEPAY</span>
          </div>
          <SessionBar user={user} />
        </div>
      </aside>

      <div className="console-main">
        <div className="console-topbar">
          <div className="console-topbar-left">
            {stream.error ? (
              <span className="cp-pill err"><i className="live-dot err" />SSE RECONECTANDO</span>
            ) : (
              <span className="cp-pill ok"><i className="live-dot ok" />SSE AO VIVO</span>
            )}
            {readOnlyControl === true && (
              <span className="cp-pill warn">CONTROLE SOMENTE LEITURA</span>
            )}
            <span className="console-session">Sessão de {user.username}</span>
          </div>
        </div>

        <div key={`${location.tab}:${location.identityId ?? ""}`} className="panel-animate">
          {location.tab === "live" && <Live rows={stream.rows} error={stream.error} />}
          {location.tab === "flow" && (
            <Flow
              trails={stream.trails}
              error={stream.error}
              assets={stream.assets}
              onClear={stream.clearTrails}
              onNavigateIdentity={(identityId) => go(`/identities/${encodeURIComponent(identityId)}`)}
            />
          )}
          {location.tab === "requests" && <Requests />}
          {location.tab === "revenue" && <Revenue />}
          {location.tab === "identities" && <Identities />}
          {location.tab === "identity" && location.identityId && <IdentityDetail id={location.identityId} />}
          {location.tab === "payments" && <Payments />}
          {location.tab === "policy" && <Policy readOnly={readOnlyControl} />}
          {location.tab === "wallet" && (
            <Wallet notTestnet={walletNotTestnet} onNotTestnet={() => setWalletNotTestnet(true)} />
          )}
          {location.tab === "health" && <Health />}
        </div>
      </div>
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

function NavIcon({ name }: { name: (typeof TABS)[number][0] }) {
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
  }
}

function Login({ onSignedIn }: { onSignedIn: (user: ConsoleUser) => Promise<void> }) {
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
        setError(
          result.status === 401
            ? "Usuário ou senha incorretos."
            : "Não consegui falar com o gateway. Confira se ele está no ar.",
        );
        return;
      }
      await onSignedIn(result.user);
    } catch {
      setPassword("");
      setError("Não consegui falar com o gateway. Confira se ele está no ar.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    await signInWith(username, password);
  }

  // A demo build knows the credentials, so a form would only decorate the
  // screen: brand, one line and one button.
  if (demo) {
    return (
      <div className="login">
        <div className="panel">
          <div className="console-brand">
            <BrandMark />
            <span>AWall</span>
            <span className="brand-tag">x402</span>
          </div>
          <p className="lede">Demonstração pública. Um clique e você está dentro.</p>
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
            {busy ? "Entrando…" : "Entrar na demonstração"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login">
      <form className="panel" onSubmit={(event) => void submit(event)}>
        <div className="console-brand">
          <BrandMark />
          <span>AWall</span>
          <span className="brand-tag">x402</span>
        </div>
        <p className="lede">Console do operador. Entre com usuário e senha.</p>
        <label htmlFor="username">Usuário</label>
        <input
          id="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          autoFocus
        />
        <label htmlFor="password">Senha</label>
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
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </div>
  );
}

function SessionBar({ user }: { user: ConsoleUser }) {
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
        Sair
      </button>
    </div>
  );
}

function useAdmin<T>(path: string) {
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
        if (!cancelled) setError(reason instanceof Error ? reason.message : "falha");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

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

function useLiveStream(enabled: boolean) {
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
          setError("A conexão ao vivo caiu. Reconectando…");
          retry = window.setTimeout(() => void open(), 2000);
        };
      } catch {
        if (stopped) return;
        setError("Não consegui abrir o fluxo. Confira se o gateway está no ar.");
        retry = window.setTimeout(() => void open(), 5000);
      }
    };

    void open();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      source?.close();
    };
  }, [enabled]);

  const clearTrails = useCallback(() => setTrails([]), []);

  return { rows, trails, assets, error, clearTrails };
}

const LIVE_PAGE_SIZE = 10;

function Live({ rows, error }: { rows: LiveEvent[]; error: string }) {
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
      <h1>Ao vivo</h1>
      <p className="lede">Cada requisição e cada pagamento, assim que o gateway decide no pipeline x402.</p>
      {error && <p className="banner bad">{error}</p>}
      <LiveFlow ref={flowRef} />
      <div className="console-filters">
        <input
          value={identity}
          onChange={(event) => setIdentity(event.target.value)}
          placeholder="Filtrar por identidade…"
          aria-label="Filtrar identidade"
        />
        <select
          value={decision}
          onChange={(event) => setDecision(event.target.value)}
          aria-label="Filtrar decisão"
        >
          <option value="">Todas as decisões</option>
          <option value="allow_free">allow_free</option>
          <option value="allow_credit">allow_credit</option>
          <option value="payment_required">payment_required</option>
          <option value="refunded">refunded</option>
        </select>
      </div>
      {visible.length === 0 ? (
        <div className="panel empty">
          Nenhuma requisição recebida ainda. Faça uma chamada no gateway e a linha aparece aqui quando a partícula pousa na parede.
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Identidade</th>
                  <th>Rota</th>
                  <th>Decisão</th>
                  <th>Créditos</th>
                  <th>Status</th>
                  <th>Latência</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, index) => (
                  <tr key={`${row.at}-${index}`}>
                    <td className="mono">{row.at.length >= 19 ? row.at.slice(11, 19) : "—"}</td>
                    <td className="mono" style={{ color: "var(--accent)" }}>{row.identityId || "—"}</td>
                    <td>{row.type === "payment" ? <span className="cp-pill allow_credit">pagamento {row.rail ?? ""}</span> : (row.route ?? "—")}</td>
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
          <div className="pager">
            <button
              className="btn sm quiet"
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              Anteriores
            </button>
            <span className="mono pager-status">
              Página {currentPage} de {totalPages}
            </span>
            <button
              className="btn sm quiet"
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              Próximas
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Requests() {
  const { data, error, loading } = useAdmin<{ rollups: Record<string, unknown>[] }>("/awall/usage/rollups");
  const rollups = data?.rollups ?? [];
  return (
    <section>
      <h1>Requisições</h1>
      <p className="lede">Agregado histórico por identidade, rota e hora. Métricas de consumo do gateway.</p>
      {loading && <p className="empty">Carregando telemetria…</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && rollups.length === 0 && <p className="empty">Nenhum agregado nesta janela.</p>}
      {rollups.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Hora</th>
                <th>Identidade</th>
                <th>Rota</th>
                <th>Pedidos</th>
                <th>Créditos</th>
                <th>Pagos</th>
              </tr>
            </thead>
            <tbody>
              {rollups.map((row, index) => (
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
        </div>
      )}
    </section>
  );
}

function Revenue() {
  const { data, error, loading } = useAdmin<Summary>("/awall/stats/summary?window=24h");
  return (
    <section>
      <h1>Receita & Telemetria</h1>
      <p className="lede">Últimas 24 horas. Requisição recuperada é a que teria sido 429 e foi atendida após liquidação x402.</p>
      {loading && <p className="empty">Calculando métricas financeiras…</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <div className="cp-cards">
          <article className="cp-card">
            <span>Requisições Recuperadas</span>
            <strong style={{ color: "var(--accent)" }}>{data.recoveredRequests}</strong>
          </article>
          <article className="cp-card">
            <span>Volume Total</span>
            <strong>{data.requests}</strong>
          </article>
          <article className="cp-card">
            <span>Créditos Consumidos</span>
            <strong>{data.credits}</strong>
          </article>
          <article className="cp-card">
            <span>USDC liquidado (redes cripto)</span>
            <strong style={{ color: "var(--stellar)" }}>{atomic(codeAmount(data.revenue, "USDC"))}</strong>
          </article>
          <article className="cp-card">
            <span>Moeda nativa liquidada (redes cripto)</span>
            <strong style={{ color: "var(--stellar)" }}>{atomic(codeAmount(data.revenue, "XLM"))}</strong>
          </article>
          <article className="cp-card">
            <span>Pix Liquidado (BRL)</span>
            <strong style={{ color: "var(--pix)" }}>R$ {(Number(codeAmount(data.revenue, "BRL")) / 100).toFixed(2)}</strong>
          </article>
          <article className="cp-card">
            <span>Infraestrutura Estimada</span>
            <strong>${data.infra.estimatedUsd.toFixed(4)}</strong>
          </article>
        </div>
      )}
      {data && (
        <div className="panel" style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ color: "var(--text-2)", fontSize: 13 }}>Multiplicador médio de abuso de tráfego:</span>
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

const PAGE_LIMIT = 50;

function Identities() {
  const [offset, setOffset] = useState(0);
  const { data, error, loading } = useAdmin<{ identities: Identity[]; page: PageInfo }>(
    `/awall/identities?limit=${PAGE_LIMIT}&offset=${offset}`,
  );
  const rows = data?.identities ?? [];
  const page = data?.page;
  return (
    <section>
      <h1>Identidades</h1>
      <p className="lede">Saldos de créditos, índices de abuso e multiplicador de preço por cliente.</p>
      {loading && <p className="empty">Consultando identidades…</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && rows.length === 0 && offset === 0 && <p className="empty">Ninguém passou pelo gateway ainda.</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Id</th>
                <th>Tipo</th>
                <th>Saldo de Créditos</th>
                <th>Escore de Abuso</th>
                <th>Multiplicador</th>
                <th>Visto em</th>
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
          <button className="btn primary" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
            Anteriores
          </button>
          <span className="mono" style={{ color: "var(--text-2)", fontSize: 13 }}>
            Linhas {offset + 1}–{offset + rows.length}
          </span>
          <button className="btn primary" type="button" disabled={page.nextOffset === null} onClick={() => setOffset(page.nextOffset ?? offset)}>
            Próximas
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

function IdentityDetail({ id }: { id: string }) {
  const [offset, setOffset] = useState(0);
  const { data, error, loading } = useAdmin<{
    identity: Identity;
    ledger: Record<string, unknown>[];
    ledgerPage: PageInfo;
    payments: Record<string, unknown>[];
  }>(`/awall/identities/${id}?limit=${PAGE_LIMIT}&offset=${offset}`);
  const ledgerPage = data?.ledgerPage;
  return (
    <section>
      <button className="cp-link" style={{ marginBottom: 16 }} onClick={() => go("/identities")}>
        ← Voltar para lista de identidades
      </button>
      <h1>Identidade: <span className="mono" style={{ color: "var(--accent)" }}>{id}</span></h1>
      {loading && <p className="empty">Carregando detalhes do cliente…</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <div className="cp-cards" style={{ margin: "20px 0" }}>
          <div className="cp-card">
            <span>Saldo Atual</span>
            <strong style={{ color: "var(--good)" }}>{data.identity.creditBalance} créditos</strong>
          </div>
          <div className="cp-card">
            <span>Multiplicador de Abuso</span>
            <strong>{data.identity.multiplier.toFixed(2)}×</strong>
          </div>
          <div className="cp-card">
            <span>Tipo de Credencial</span>
            <strong>{data.identity.kind}</strong>
          </div>
        </div>
      )}
      {data && data.ledger.length === 0 && offset === 0 && <p className="empty">Extrato do ledger vazio.</p>}
      {data && data.ledger.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Motivo do Lançamento</th>
                <th>Delta de Créditos</th>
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
          <button className="btn primary" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
            Anteriores
          </button>
          <span className="mono" style={{ color: "var(--text-2)", fontSize: 13 }}>
            Lançamentos {offset + 1}–{offset + (data?.ledger.length ?? 0)}
          </span>
          <button className="btn primary" type="button" disabled={ledgerPage.nextOffset === null} onClick={() => setOffset(ledgerPage.nextOffset ?? offset)}>
            Próximos
          </button>
        </div>
      )}
    </section>
  );
}

function Payments() {
  const { data, error, loading } = useAdmin<{ payments: Record<string, unknown>[]; offers: Record<string, unknown>[] }>("/awall/payments");
  const payments = data?.payments ?? [];
  const offers = data?.offers ?? [];
  return (
    <section>
      <h1>Pagamentos & Offers</h1>
      <p className="lede">Todo crédito concedido no gateway possui liquidação e idempotência auditável.</p>
      {loading && <p className="empty">Consultando liquidações…</p>}
      {error && <p className="banner bad">{error}</p>}
      {!loading && !error && payments.length === 0 && offers.length === 0 && <p className="empty">Nenhuma offer emitida ainda.</p>}
      {offers.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Offer ID</th>
                <th>Status</th>
                <th>USDC (redes cripto)</th>
                <th>Moeda nativa (redes cripto)</th>
                <th>Pix (BRL)</th>
                <th>Pacote de Créditos</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((row) => (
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
        </div>
      )}
    </section>
  );
}

function Policy({ readOnly }: { readOnly: boolean | undefined }) {
  const { data, error, loading } = useAdmin<{ source: string; policy: unknown; versions: { id: string; appliedBy: string; createdAt: string }[] }>("/awall/policy");
  const original = useMemo(() => (data ? JSON.stringify(data.policy, null, 2) : ""), [data]);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const canEdit = readOnly === false;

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
      setMessage(`Recusado (${response.status}). O schema da política não aceitou a configuração JSON.`);
      return;
    }
    setConfirming(false);
    setMessage(`Política aplicada com sucesso. Versão ${String((body as { version?: { id?: string } }).version?.id ?? "")}.`);
  }

  return (
    <section>
      <h1>Política do Gateway</h1>
      <p className="lede">Origem atual: <span className="mono" style={{ color: "var(--accent)" }}>{data?.source ?? "…"}</span>. As alterações são dinâmicas sem reinicialização.</p>
      {loading && <p className="empty">Carregando política…</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <>
          <textarea
            className="cp-textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Política em JSON"
            spellCheck={false}
            readOnly={!canEdit}
          />
          {readOnly === true && (
            <p className="banner" style={{ marginTop: 12 }}>
              Plano de controle em modo somente leitura (AWALL_READONLY_CONTROL). Aplicar política devolveria 403, então o botão não aparece.
            </p>
          )}
          {canEdit && (
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" type="button" onClick={() => setConfirming(true)} disabled={draft === original}>
                Revisar Alteração
              </button>
            </div>
          )}
          {canEdit && confirming && (
            <div className="panel" style={{ marginTop: 16 }}>
              <h3 style={{ margin: "0 0 10px", fontSize: 16 }}>Comparativo de Alterações (Diff)</h3>
              <p style={{ color: "var(--text-2)", fontSize: 13, margin: "0 0 12px" }}>Confira a política anterior à esquerda e a nova proposta à direita antes de cometer.</p>
              <div className="cp-diff">
                <div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>POLÍTICA ATUAL</span>
                  <pre>{original}</pre>
                </div>
                <div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--accent)" }}>NOVA VERSÃO</span>
                  <pre>{draft}</pre>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn primary" type="button" onClick={() => void apply()}>
                  Confirmar e Aplicar
                </button>
                <button className="cp-link" type="button" onClick={() => setConfirming(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {message && <p className="banner" style={{ marginTop: 16 }}>{message}</p>}
          <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>Histórico de Versões</h2>
          {data.versions.length === 0 ? (
            <p className="empty">Nenhuma versão gravada. O arquivo YAML inicial ainda é a fonte ativa.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Versão</th>
                    <th>Aplicado por</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody>
                  {data.versions.map((version) => (
                    <tr key={version.id}>
                      <td className="mono" style={{ color: "var(--accent)" }}>{version.id}</td>
                      <td>{version.appliedBy}</td>
                      <td className="mono">{version.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("pt-BR", {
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
}: {
  notTestnet: boolean;
  onNotTestnet: () => void;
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
        setBalanceError(balanceLookupErrorMessage(result));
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
    [],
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
      setCreateError(walletGenerationErrorMessage(result));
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
    ? walletGenerationErrorMessage({ ok: false, kind: "not_testnet" })
    : createError;

  return (
    <section>
      <h1>
        Carteira de testnet
        {notTestnet ? (
          <span className="cp-pill bad">
            <span className="pill-dot" />
            FORA DA TESTNET
          </span>
        ) : (
          <span className="cp-pill stellar">
            <span className="pill-dot" />
            STELLAR TESTNET · XLM
          </span>
        )}
      </h1>
      <p className="lede">
        Gere uma carteira Stellar de testnet já financiada pelo Friendbot para testar pagamentos em
        XLM no agente M2M contra o playground.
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
              ? "Gerando e financiando na testnet…"
              : wallet
                ? "Gerar nova carteira de testnet"
                : "Gerar carteira de testnet"}
          </button>
        </div>
      )}

      {visibleCreateError && (
        <div className="banner bad" role="alert" style={{ marginTop: 16 }}>
          <div>
            <strong>Não foi possível gerar a carteira.</strong>
            <div style={{ marginTop: 4 }}>{visibleCreateError}</div>
          </div>
        </div>
      )}

      {secret !== null && (
        <div
          className="panel wallet-secret-panel"
          role="region"
          aria-label="Chave secreta exibida uma única vez"
        >
          <div className="wallet-secret-header">
            <span className="cp-pill wait">
              <span className="pill-dot" />
              EXIBIDA UMA ÚNICA VEZ · SOMENTE TESTNET
            </span>
            <button type="button" className="cp-link" onClick={() => setSecret(null)}>
              Ocultar chave
            </button>
          </div>
          <p className="wallet-secret-warning">
            Copie e guarde esta chave secreta agora. Ela <strong>não será mostrada novamente</strong>{" "}
            depois que você sair ou recarregar esta página, e serve <strong>apenas para a testnet Stellar</strong>{" "}
            (nunca envie fundos reais).
          </p>
          <div className="wallet-code-box mono">{secret}</div>
          <div className="wallet-secret-actions">
            <CopyButton text={secret} label="Copiar chave secreta" />
          </div>
          <p className="hint" style={{ marginTop: 12 }}>
            Use o valor copiado em <span className="mono">STELLAR_SECRET</span> ao executar o{" "}
            <span className="mono">@awall/agent-m2m</span> para liquidar pagamentos em XLM na testnet.
          </p>
        </div>
      )}

      {wallet && secret === null && (
        <p className="banner" style={{ marginTop: 18 }}>
          Endereço público recuperado neste navegador. A chave secreta é exibida apenas uma vez na
          criação e não reaparece após recarregar.
        </p>
      )}

      {wallet && (
        <>
          <div className="cp-cards">
            <article className="cp-card">
              {balanceStatus === "confirmed" && confirmedXlm !== null ? (
                <>
                  <span>Saldo XLM confirmado</span>
                  <strong style={{ color: "var(--good)" }}>{confirmedXlm} XLM</strong>
                  <p className="hint">
                    Confirmado na rede · {formatDateTime(lastCheckedAt || wallet.lastCheckedAt)}
                  </p>
                </>
              ) : (
                <>
                  <span>Saldo XLM · Última leitura</span>
                  <strong>{wallet.lastKnownXlm} XLM</strong>
                  <p className="hint">
                    {balanceStatus === "loading"
                      ? "Consultando saldo atual no Horizon da testnet…"
                      : `Última leitura salva em ${formatDateTime(wallet.lastCheckedAt)}`}
                  </p>
                </>
              )}
            </article>
            <article className="cp-card">
              <span>Rede</span>
              <strong style={{ color: "var(--stellar)", fontSize: 24 }}>{wallet.network}</strong>
              <p className="hint">Conta pronta para pagar em XLM no playground.</p>
            </article>
          </div>

          {balanceStatus === "error" && balanceError && (
            <div className="banner bad" role="alert">
              <div style={{ flex: 1 }}>
                <strong>Falha ao consultar saldo no Horizon</strong>
                <div style={{ marginTop: 4 }}>{balanceError}</div>
              </div>
              <button
                type="button"
                className="btn sm quiet"
                onClick={() => void refreshBalance(wallet)}
              >
                Consultar saldo novamente
              </button>
            </div>
          )}

          <div className="panel">
            <div className="wallet-field-label">Endereço público da carteira</div>
            <div className="wallet-code-box mono">{wallet.address}</div>
            <div className="wallet-actions">
              <CopyButton text={wallet.address} label="Copiar endereço público" />
              <button
                type="button"
                className="btn sm quiet"
                disabled={balanceStatus === "loading"}
                onClick={() => void refreshBalance(wallet)}
              >
                {balanceStatus === "loading" ? "Consultando saldo…" : "Consultar saldo novamente"}
              </button>
              <a
                className="btn sm quiet wallet-link"
                href={stellarExpertAccountUrl(wallet.network, wallet.address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ver conta no stellar.expert ↗
              </a>
              <button type="button" className="cp-link" onClick={forgetWallet}>
                Limpar endereço salvo
              </button>
            </div>
          </div>
        </>
      )}

      {!wallet && !notTestnet && !visibleCreateError && (
        <div className="panel empty" style={{ marginTop: 18 }}>
          Nenhuma carteira gerada neste navegador ainda. Clique em{" "}
          <strong>Gerar carteira de testnet</strong> para criar e financiar uma conta XLM.
        </div>
      )}
    </section>
  );
}

function Health() {
  const { data, error, loading } = useAdmin<Record<string, unknown>>("/awall/health/checks");
  return (
    <section>
      <h1>Diagnóstico de Saúde</h1>
      <p className="lede">Facilitator x402, provedores Pix e conectividade de recebimento em tempo real.</p>
      {loading && <p className="empty">Executando verificações no gateway…</p>}
      {error && <p className="banner bad">{error}</p>}
      {data && (
        <div className="code-frame">
          <div className="code-bar">
            <span>GET /awall/health/checks</span>
            <span style={{ color: "var(--ok)" }}>200 OK</span>
          </div>
          <pre className="code-pre" style={{ minHeight: 300 }}>{JSON.stringify(data, null, 2)}</pre>
        </div>
      )}
    </section>
  );
}

function stellarRow(value: unknown) {
  if (!value || typeof value !== "object") {
    return <p className="muted">Termos cripto ainda não sincronizados.</p>;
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
            <tr><th>Ativo</th><th>Valor</th><th>Contrato</th></tr>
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

function CopyButton({ text, label }: { text: string; label: string }) {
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
          Copiado!
        </>
      ) : state === "failed" ? (
        "Copie à mão"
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

function PixQr({ brCode }: { brCode: string }) {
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

  if (failed) return <p className="muted">Não consegui desenhar o QR. Use o código Pix abaixo.</p>;
  if (!src) return <p className="muted">Gerando QR Code Pix…</p>;
  return (
    <div className="qr-container">
      <div className="qr-frame">
        <img src={src} alt="QR Code do Pix" width={280} height={280} />
      </div>
    </div>
  );
}

function walletTerms(offerId: string, stellar: unknown): string {
  return JSON.stringify({ offerId, stellar }, null, 2);
}

function WalletPayment({ offerId }: { offerId: string }) {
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
      setError(String(answer.body["error"] ?? `erro ${answer.status}`));
      setState("idle");
    } catch {
      setError("Não consegui falar com o gateway.");
      setState("idle");
    }
  };

  if (state === "done") {
    return <p className="status-paid" style={{ marginTop: 12 }}>✓ Pagamento aceito pelo gateway. Atualizando status…</p>;
  }

  if (!open) {
    return (
      <button type="button" className="copy" onClick={() => setOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4" />
          <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
          <path d="M18 12a2 2 0 0 0-2 2c0 1.1.9 2 2 2h4v-4h-4z" />
        </svg>
        Pagar com a Carteira
      </button>
    );
  }

  return (
    <div className="wallet">
      <p className="muted" style={{ fontSize: 13, margin: "0 0 8px" }}>
        Assine os termos acima na sua carteira cripto e cole aqui o header
        <span className="mono" style={{ color: "var(--accent)" }}> PAYMENT-SIGNATURE</span>:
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
        {state === "sending" ? "Enviando assinatura…" : "Enviar Pagamento Assinado"}
      </button>
    </div>
  );
}

function Checkout({ offerId }: { offerId: string }) {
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
        if (!stopped) setError("Não consegui estabelecer comunicação com o gateway.");
      }
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [offerId]);

  const paid = status === 200;
  const brCode = typeof body?.["brCode"] === "string" ? body["brCode"] : "";
  const expired = status === 410;
  // The offer status lists only the assets this offer accepts: the labels are
  // derived from it, never hardcoded.
  const stellar = body?.["stellar"] as { usdc?: { code?: string }; xlm?: { code?: string } } | undefined;
  const assetCodes = [stellar?.usdc?.code, stellar?.xlm?.code].filter(
    (code): code is string => typeof code === "string",
  );
  const assetLabel =
    assetCodes.length === 0
      ? "cripto"
      : assetCodes.length === 1
        ? assetCodes[0]
        : `${assetCodes[0]} / ${assetCodes[1]}`;
  const assetHint =
    assetCodes.length > 1
      ? `em um dos ${assetCodes.length} ativos`
      : assetCodes.length === 1
        ? `em ${assetCodes[0]}`
        : "com a carteira";

  return (
    <div className="pay-layout">
      <div className="pay-card">
        <div className="pay-header">
          <div className="console-brand">
            <BrandMark />
            <span>AWall</span>
            <span className="brand-tag">CHECKOUT</span>
          </div>
          <div className="offer-chip">
            <span>OFFER</span>
            <span style={{ color: "var(--accent)" }}>{offerId}</span>
          </div>
        </div>

        {error && <p className="banner bad">{error}</p>}
        {!body && !error && <p className="empty">Consultando liquidação no gateway…</p>}
        {paid && (
          <div className="banner" style={{ background: "rgba(74, 222, 128, 0.1)", borderColor: "var(--good-border)", color: "var(--good)" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div>
              <strong>Pagamento Confirmado!</strong>
              <div style={{ fontSize: 13, marginTop: 2 }}>
                {String(body?.["creditedCredits"] ?? "")} créditos creditados com sucesso. O agente autônomo já pode retomar a requisição.
              </div>
            </div>
          </div>
        )}
        {expired && (
          <div className="banner bad">
            Essa cobrança expirou. Por favor, reenvie a chamada para obter uma nova oferta x402.
          </div>
        )}

        {status === 202 && (
          <div className="checkout-grid">
            <section className="checkout-panel rail-stellar">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span className="status-wait">
                  <span className="pulse-beacon" />
                  Trilho cripto ({assetLabel})
                </span>
                <span className="cp-pill stellar">AUTÔNOMO</span>
              </div>
              <p style={{ color: "var(--text-2)", fontSize: 13, margin: "0 0 12px" }}>
                Pacote de <strong style={{ color: "var(--text-pure)" }}>{String(body?.["packCredits"] ?? "—")} créditos</strong>. Pague diretamente com a carteira {assetHint}.
              </p>
              {stellarRow(body?.["stellar"])}
              {body?.["stellar"] ? (
                <div style={{ marginTop: 14 }}>
                  <CopyButton
                    text={walletTerms(offerId, body["stellar"])}
                    label="Copiar termos cripto para carteira"
                  />
                  <WalletPayment offerId={offerId} />
                </div>
              ) : null}
            </section>

            <section className="checkout-panel rail-pix">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span className="status-wait">
                  <span className="pulse-beacon" />
                  Pix Rail (Instantâneo BR)
                </span>
                <span className="cp-pill pix">HUMANO NO CIRCUITO</span>
              </div>
              {brCode ? (
                <>
                  <PixQr brCode={brCode} />
                  <div className="br-box">{brCode}</div>
                  <CopyButton text={brCode} label="Copiar Código Pix (Copia e Cola)" />
                </>
              ) : (
                <p className="empty" style={{ padding: "16px 0" }}>O código Pix aparecerá aqui assim que gerado pelo provedor.</p>
              )}
              <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-2)" }}>
                <span>Valor:</span>
                <strong style={{ color: "var(--text-pure)" }}>R$ {(Number(body?.["amountCents"] ?? 0) / 100).toFixed(2)}</strong>
              </div>
            </section>
          </div>
        )}

        {status === 404 && <p className="banner bad">Offer desconhecida ou não encontrada.</p>}
        <div style={{ textAlign: "center", marginTop: 24, fontSize: 12, color: "var(--text-3)", fontFamily: "var(--mono)" }}>
          GATEWAY: {gatewayUrl()}
        </div>
      </div>
    </div>
  );
}
