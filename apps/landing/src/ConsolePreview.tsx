import { useEffect, useMemo, useRef, useState } from "react";
import { Dust } from "./Dust.js";
import type { Lang } from "./i18n.js";
import { LiveFlow, type LiveFlowHandle } from "./LiveFlow.js";

type ConsoleTab =
  | "live"
  | "flow"
  | "requests"
  | "revenue"
  | "identities"
  | "identity"
  | "payments"
  | "policy"
  | "wallet"
  | "health";

type MockEvent = {
  id: string;
  at: string;
  identityId: string;
  type: "request" | "payment";
  route?: string;
  decision?: "allow_free" | "allow_credit" | "payment_required" | "refunded";
  rail?: string;
  credits: string;
  originStatus: string;
  latencyMs: string;
};

type MockIdentity = {
  id: string;
  kind: "api_key" | "wallet" | "fingerprint";
  creditBalance: string;
  abuseScore: number;
  multiplier: number;
  lastSeenAt: string;
  ledger: { createdAt: string; reason: string; deltaCredits: number }[];
};

const INITIAL_EVENTS: MockEvent[] = [
  {
    id: "evt-1",
    at: "00:42:18",
    identityId: "idt_k_2a97516c",
    type: "request",
    route: "GET /v1/search",
    decision: "allow_credit",
    credits: "1",
    originStatus: "200",
    latencyMs: "14ms",
  },
  {
    id: "evt-2",
    at: "00:42:16",
    identityId: "idt_k_2a97516c",
    type: "payment",
    rail: "exact",
    credits: "+10000",
    originStatus: "settled",
    latencyMs: "4120ms",
  },
  {
    id: "evt-3",
    at: "00:42:11",
    identityId: "idt_k_2a97516c",
    type: "request",
    route: "GET /v1/search",
    decision: "payment_required",
    credits: "1",
    originStatus: "402",
    latencyMs: "2ms",
  },
  {
    id: "evt-4",
    at: "00:41:58",
    identityId: "idt_w_9f04c11a",
    type: "request",
    route: "POST /v1/completions",
    decision: "allow_credit",
    credits: "17",
    originStatus: "200",
    latencyMs: "340ms",
  },
  {
    id: "evt-5",
    at: "00:41:44",
    identityId: "idt_k_7b1102e9",
    type: "request",
    route: "GET /v1/flaky",
    decision: "refunded",
    credits: "5",
    originStatus: "502",
    latencyMs: "89ms",
  },
  {
    id: "evt-6",
    at: "00:41:30",
    identityId: "idt_f_44c2d810",
    type: "request",
    route: "GET /v1/items/42",
    decision: "allow_free",
    credits: "2",
    originStatus: "200",
    latencyMs: "19ms",
  },
  {
    id: "evt-7",
    at: "00:35:02",
    identityId: "idt_k_7b1102e9",
    type: "payment",
    rail: "exact",
    credits: "+10000",
    originStatus: "settled",
    latencyMs: "8420ms",
  },
];

const MOCK_IDENTITIES: MockIdentity[] = [
  {
    id: "idt_k_2a97516c",
    kind: "api_key",
    creditBalance: "9984",
    abuseScore: 0.08,
    multiplier: 1.16,
    lastSeenAt: "2026-11-27 00:42",
    ledger: [
      { createdAt: "2026-11-27 00:42:18", reason: "debit: GET /v1/search", deltaCredits: -1 },
      { createdAt: "2026-11-27 00:42:16", reason: "grant: stellar exact (USDC)", deltaCredits: 10000 },
      { createdAt: "2026-11-27 00:41:05", reason: "debit: GET /v1/items/*", deltaCredits: -2 },
    ],
  },
  {
    id: "idt_w_9f04c11a",
    kind: "wallet",
    creditBalance: "4120",
    abuseScore: 0.18,
    multiplier: 1.36,
    lastSeenAt: "2026-11-27 00:41",
    ledger: [
      { createdAt: "2026-11-27 00:41:58", reason: "metered settle: POST /v1/completions", deltaCredits: -17 },
      { createdAt: "2026-11-27 00:39:12", reason: "reserve: POST /v1/completions", deltaCredits: -50 },
      { createdAt: "2026-11-27 00:39:12", reason: "refund unused metered delta", deltaCredits: 33 },
    ],
  },
  {
    id: "idt_k_7b1102e9",
    kind: "api_key",
    creditBalance: "7650",
    abuseScore: 0.54,
    multiplier: 2.08,
    lastSeenAt: "2026-11-27 00:41",
    ledger: [
      { createdAt: "2026-11-27 00:41:44", reason: "refund: origin 502 GET /v1/flaky", deltaCredits: 5 },
      { createdAt: "2026-11-27 00:41:44", reason: "debit: GET /v1/flaky", deltaCredits: -5 },
      { createdAt: "2026-11-27 00:35:02", reason: "grant: stellar exact (XLM)", deltaCredits: 10000 },
    ],
  },
];

const MOCK_ROLLUPS = [
  { hour: "2026-11-27 00:00", identityId: "idt_k_2a97516c", route: "GET /v1/search", requests: 142, credits: 142, paidCredits: 42 },
  { hour: "2026-11-27 00:00", identityId: "idt_w_9f04c11a", route: "POST /v1/completions", requests: 18, credits: 306, paidCredits: 306 },
  { hour: "2026-11-27 00:00", identityId: "idt_k_7b1102e9", route: "GET /v1/reports/*", requests: 9, credits: 180, paidCredits: 80 },
  { hour: "2026-11-26 23:00", identityId: "idt_f_44c2d810", route: "GET /v1/items/*", requests: 64, credits: 128, paidCredits: 0 },
];

const MOCK_OFFERS = [
  { id: "ofr_01JDX7QMV3", status: "paid", usdcAtomic: "5800000", xlmAtomic: "58000000", brlCents: 336, packCredits: 10000 },
  { id: "ofr_01JDX7K8P1", status: "paid", usdcAtomic: "6800000", xlmAtomic: "68000000", brlCents: 394, packCredits: 10000 },
  { id: "ofr_01JDX79T2A", status: "waiting", usdcAtomic: "10400000", xlmAtomic: "104000000", brlCents: 603, packCredits: 10000 },
];

const MOCK_POLICY = {
  origin: "http://localhost:8787",
  defaults: { unmatched: "deny", credits: 1 },
  free_tier: { window_seconds: 60, credits: 100, burst: 30 },
  pricing: { pack_credits: 10000, price_usdc: "0.50", price_xlm: "5.00", price_brl_cents: 290, max_multiplier: 3.0 },
  routes: [
    { match: "GET /v1/health", free: true },
    { match: "GET /v1/search", credits: 1 },
    { match: "POST /v1/completions", credits: 50, metered: true },
  ],
};

const MOCK_FLOW = [
  {
    id: "ofr_01JDX7QMV3",
    steps: [
      { at: "00:42:11", event: "request", detail: "GET /v1/search", status: "payment_required" },
      { at: "00:42:16", event: "payment (exact)", detail: "ofr_01JDX7QMV3 · USDC", status: "settled" },
      { at: "00:42:18", event: "retry", detail: "GET /v1/search", status: "allow_credit" },
    ],
  },
  {
    id: "ofr_01JDX79T2A",
    steps: [
      { at: "00:44:02", event: "request", detail: "POST /v1/completions", status: "payment_required" },
    ],
  },
];

const MOCK_WALLETS = [
  "GBXAWALL7K4P2QWERTYUIOPASDFGHJKLZXCVBNM1234567890ABCDE",
  "GD2PREVIEW9F04C11ALMNBVCXZQWERTYUIOPHJKLSDFG9876543210",
];

const MOCK_VERSIONS = [
  { id: "v1.34", appliedBy: "ops@awall", createdAt: "2026-11-27 00:12" },
  { id: "v1.33", appliedBy: "ops@awall", createdAt: "2026-11-26 18:40" },
];

const MOCK_HEALTH = {
  decisionMs: 0.14,
  decisionRoute: "GET /v1/search",
  database: { status: "ok", latencyMs: 1 },
  routes: 3,
  facilitator: { status: "ok", scheme: "exact", network: "stellar:testnet" },
  pix: { status: "ok" },
  payTo: "configured",
};

const LABELS = {
  pt: {
    kicker: "06 / Console do operador (prévia interativa)",
    title: "Explore o painel do AWall sem precisar subir o servidor.",
    subtitle:
      "Mesma interface do console em apps/console, preenchida com dados fictícios de demonstração para navegação livre sem login.",
    mockBadge: "DADOS MOCADOS",
    sseBadge: "SSE STREAM (DEMO)",
    simulateBtn: "Simular 402 → Pagamento",
    sessionLabel: "Prévia pública",
    tabs: {
      live: "Ao vivo",
      flow: "Fluxo",
      requests: "Requisições",
      revenue: "Receita",
      identities: "Identidades",
      payments: "Pagamentos",
      policy: "Política",
      wallet: "Carteira",
      health: "Saúde",
    },
    ledes: {
      live: "Cada requisição e cada pagamento, assim que o gateway decide no pipeline x402.",
      flow: "Ciclo de vida ao vivo de cada requisição: tentativa, oferta e liquidação unidas pelo offerId.",
      requests: "Agregado histórico por identidade, rota e hora. Métricas de consumo do gateway.",
      revenue: "Últimas 24 horas. Requisição recuperada é a que teria sido 429 e foi atendida após liquidação x402.",
      identities: "Saldos de créditos, índices de abuso e multiplicador de preço por cliente.",
      payments: "Todo crédito concedido no gateway possui liquidação e idempotência auditável.",
      policy: "Origem atual: awall.yaml (simulada). As alterações são dinâmicas sem reinicialização.",
      wallet: "Gere uma carteira Stellar de testnet já financiada pelo Friendbot para testar pagamentos no playground.",
      health: "x402 facilitator, provedores Pix e conectividade de entrada em tempo real.",
    },
    flowHeaders: ["Quando", "Evento", "Detalhe", "Status"],
    flowWaiting: "402 aguardando pagamento",
    walletCards: { address: "Endereço", network: "Rede", balance: "Saldo" },
    walletGenerate: "Gerar nova carteira (simulada)",
    walletForget: "Esquecer carteira",
    headers: {
      live: ["Quando", "Identidade", "Rota", "Decisão", "Créditos", "Status", "Latência"],
      requests: ["Hora", "Identidade", "Rota", "Pedidos", "Créditos", "Pagos"],
      identities: ["Id", "Tipo", "Saldo", "Abuso", "Multiplicador", "Visto em"],
      payments: ["Offer ID", "Status", "USDC (Stellar)", "XLM (Stellar)", "Pix (BRL)", "Pacote"],
    },
    filterIdentity: "Filtrar por identidade…",
    allDecisions: "Todas as decisões",
    emptyLive: "Nenhum evento corresponde aos filtros.",
    pagerPrev: "Anteriores",
    pagerNext: "Próximas",
    pageStatus: (page: number, total: number) => `Página ${page} de ${total}`,
    backIdentities: "← Voltar para identidades",
    revenueCards: {
      recovered: { label: "Requisições recuperadas", sub: "429 evitados via x402" },
      volume: { label: "Volume total", sub: "últimas 24 horas" },
      credits: { label: "Créditos consumidos", sub: "débito off-chain" },
      usdc: { label: "USDC liquidado", sub: "stellar:testnet (exact)" },
      xlm: { label: "XLM liquidado", sub: "stellar:testnet (exact)" },
      pix: { label: "Pix liquidado", sub: "pix:bcb · AbacatePay" },
      infra: { label: "Custo infra estimado", sub: "coberto por receita" },
      avgMult: { label: "Multiplicador médio", sub: "teto 3.00×" },
    },
    policyNote: "Origem simulada: awall.yaml. Edite o JSON abaixo para testar a revisão de diff.",
    reviewDiff: "Revisar alteração",
    applyMock: "Aplicar (simulação)",
    appliedMsg: "Prévia atualizada localmente (nenhuma chamada ao servidor real).",
    signOut: "Sair",
    policyCards: {
      freeTier: "Cota gratuita",
      pack: "Pacote",
      usdc: "Preço USDC",
      xlm: "Preço XLM",
      pix: "Preço Pix",
      multiplier: "Multiplicador máx",
      unmatched: "Sem rota",
      assets: "Ativos",
      origin: "Origem",
    },
    policySubs: { creditsUnit: "créditos/min", perMin: "por minuto" },
    routesTitle: "Rotas",
    routesHeaders: ["Rota", "Custo", "Tipo", "Cota"],
    kindFree: "free",
    kindMetered: "metered",
    kindCharged: "charged",
    quotaShared: "cota compartilhada",
    freeTierValue: (credits: number, seconds: number) => `${credits} créditos/${seconds}s`,
    burst: (burst: number) => `burst ${burst}`,
    multiplierHint: "teto do abuso",
    unmatchedCharge: (credits: number) => `cobra ${credits} crédito(s)`,
    unmatchedDeny: "nega",
    unmatchedFree: "libera",
    historyTitle: "Histórico de versões",
    historyHeaders: ["Versão", "Aplicada por", "Data"],
    editTitle: "Editar política",
    healthCards: {
      decision: "Decisão do gateway",
      database: "Banco de dados",
      routes: "Rotas",
    },
    routesHint: "na política em vigor",
    checksTitle: "Checagens",
    healthHeaders: ["Checagem", "Status", "Detalhe"],
    checks: {
      facilitator: "x402 facilitator",
      database: "Postgres",
      pix: "Provedor Pix",
      payTo: "Conta de recebimento",
    },
    statusOk: "ok",
  },
  en: {
    kicker: "06 / Operator console (interactive preview)",
    title: "Inspect the AWall dashboard without spinning up the stack.",
    subtitle:
      "The exact operator console UI from apps/console, populated with mocked sample data for public exploration without login.",
    mockBadge: "MOCKED DATA",
    sseBadge: "SSE STREAM (DEMO)",
    simulateBtn: "Simulate 402 → Settle",
    sessionLabel: "Public preview",
    tabs: {
      live: "Live",
      flow: "Flow",
      requests: "Requests",
      revenue: "Revenue",
      identities: "Identities",
      payments: "Payments",
      policy: "Policy",
      wallet: "Wallet",
      health: "Health",
    },
    ledes: {
      live: "Every request and every payment, as soon as the gateway decides in the x402 pipeline.",
      flow: "Live lifecycle of each request: attempt, offer and settlement joined by the offerId.",
      requests: "Historical aggregate by identity, route and hour. Gateway consumption metrics.",
      revenue: "Last 24 hours. A recovered request is one that would have been 429 and was served after x402 settlement.",
      identities: "Credit balances, abuse scores and the price multiplier per client.",
      payments: "Every credit granted by the gateway has auditable settlement and idempotency.",
      policy: "Current source: awall.yaml (mocked). Changes apply dynamically without restart.",
      wallet: "Generate a Stellar testnet wallet already funded by Friendbot to try payments on the playground.",
      health: "x402 facilitator, Pix providers and inbound connectivity in real time.",
    },
    flowHeaders: ["When", "Event", "Detail", "Status"],
    flowWaiting: "402 awaiting payment",
    walletCards: { address: "Address", network: "Network", balance: "Balance" },
    walletGenerate: "Generate new wallet (mocked)",
    walletForget: "Forget wallet",
    headers: {
      live: ["Time", "Identity", "Route", "Decision", "Credits", "Status", "Latency"],
      requests: ["Hour", "Identity", "Route", "Requests", "Credits", "Paid"],
      identities: ["Id", "Kind", "Balance", "Abuse", "Multiplier", "Last seen"],
      payments: ["Offer ID", "Status", "USDC (Stellar)", "XLM (Stellar)", "Pix (BRL)", "Pack"],
    },
    filterIdentity: "Filter by identity…",
    allDecisions: "All decisions",
    emptyLive: "No events match the filters.",
    pagerPrev: "Previous",
    pagerNext: "Next",
    pageStatus: (page: number, total: number) => `Page ${page} of ${total}`,
    backIdentities: "← Back to identities",
    revenueCards: {
      recovered: { label: "Recovered requests", sub: "429s turned into 200" },
      volume: { label: "Total volume", sub: "last 24 hours" },
      credits: { label: "Credits spent", sub: "off-chain ledger" },
      usdc: { label: "USDC settled", sub: "stellar:testnet (exact)" },
      xlm: { label: "XLM settled", sub: "stellar:testnet (exact)" },
      pix: { label: "Pix settled", sub: "pix:bcb · AbacatePay" },
      infra: { label: "Estimated infra cost", sub: "covered by revenue" },
      avgMult: { label: "Avg abuse multiplier", sub: "cap 3.00×" },
    },
    policyNote: "Simulated source: awall.yaml. Edit the JSON below to preview the diff workflow.",
    reviewDiff: "Review change",
    applyMock: "Apply (mocked)",
    appliedMsg: "Preview updated locally (no live gateway call made).",
    signOut: "Sign out",
    policyCards: {
      freeTier: "Free tier",
      pack: "Credit pack",
      usdc: "USDC price",
      xlm: "XLM price",
      pix: "Pix price",
      multiplier: "Max multiplier",
      unmatched: "Unmatched",
      assets: "Assets",
      origin: "Origin",
    },
    policySubs: { creditsUnit: "credits/min", perMin: "per minute" },
    routesTitle: "Routes",
    routesHeaders: ["Route", "Cost", "Kind", "Quota"],
    kindFree: "free",
    kindMetered: "metered",
    kindCharged: "charged",
    quotaShared: "shared quota",
    freeTierValue: (credits: number, seconds: number) => `${credits} credits/${seconds}s`,
    burst: (burst: number) => `burst ${burst}`,
    multiplierHint: "abuse cap",
    unmatchedCharge: (credits: number) => `charges ${credits} credit(s)`,
    unmatchedDeny: "denies",
    unmatchedFree: "allows",
    historyTitle: "Version history",
    historyHeaders: ["Version", "Applied by", "Date"],
    editTitle: "Edit policy",
    healthCards: {
      decision: "Gateway decision",
      database: "Database",
      routes: "Routes",
    },
    routesHint: "in the policy in force",
    checksTitle: "Checks",
    healthHeaders: ["Check", "Status", "Detail"],
    checks: {
      facilitator: "x402 facilitator",
      database: "Postgres",
      pix: "Pix provider",
      payTo: "Receiving account",
    },
    statusOk: "ok",
  },
} as const;

function NavIcon({ name }: { name: Exclude<ConsoleTab, "identity"> }) {
  switch (name) {
    case "flow":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="19" r="3" />
          <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
          <circle cx="18" cy="5" r="3" />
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
    case "live":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="2" />
          <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14" />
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
    case "health":
      return (
        <svg className="cp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      );
  }
}

function formatAtomic7(atomic: string): string {
  const whole = BigInt(atomic);
  const units = whole / 10_000_000n;
  const frac = (whole % 10_000_000n).toString().padStart(7, "0").slice(0, 2);
  return `${units}.${frac}`;
}

function decisionClass(value: string): string {
  switch (value) {
    case "allow_free":
    case "paid":
      return "cp-pill ok";
    case "allow_credit":
    case "exact":
    case "pix":
      return "cp-pill accent";
    case "payment_required":
    case "waiting":
      return "cp-pill warn";
    case "refunded":
      return "cp-pill err";
    default:
      return "cp-pill";
  }
}

const LIVE_PAGE_SIZE = 10;

const PREVIEW_PAGE_SIZE = 20;

/** Client-side pagination identical to the real console's `useTablePage`. */
function usePreviewPage<T>(rows: readonly T[]) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PREVIEW_PAGE_SIZE));
  useEffect(() => setPage(1), [rows]);
  useEffect(() => {
    setPage((current) => (current > totalPages ? totalPages : current));
  }, [totalPages]);
  const currentPage = Math.min(page, totalPages);
  return {
    pageRows: rows.slice((currentPage - 1) * PREVIEW_PAGE_SIZE, currentPage * PREVIEW_PAGE_SIZE),
    currentPage,
    totalPages,
    setPage,
  };
}

function Pager({
  currentPage,
  totalPages,
  setPage,
  copy,
}: {
  currentPage: number;
  totalPages: number;
  setPage: (page: number) => void;
  copy: (typeof LABELS)[Lang];
}) {
  return (
    <div className="pager">
      <button
        className="pager-arrow"
        type="button"
        aria-label={copy.pagerPrev}
        disabled={currentPage <= 1}
        onClick={() => setPage(currentPage - 1)}
      >
        ‹
      </button>
      <span className="mono pager-status">
        {copy.pageStatus(currentPage, totalPages)}
      </span>
      <button
        className="pager-arrow"
        type="button"
        aria-label={copy.pagerNext}
        disabled={currentPage >= totalPages}
        onClick={() => setPage(currentPage + 1)}
      >
        ›
      </button>
    </div>
  );
}

export function ConsolePreview({ lang, onLang }: { lang: Lang; onLang: (lang: Lang) => void }) {
  const copy = LABELS[lang];
  const [tab, setTab] = useState<ConsoleTab>("live");
  const [selectedIdentityId, setSelectedIdentityId] = useState<string>(MOCK_IDENTITIES[0]!.id);
  const [walletIdx, setWalletIdx] = useState<number | null>(0);
  const [events, setEvents] = useState<MockEvent[]>(INITIAL_EVENTS);
  const [decisionFilter, setDecisionFilter] = useState("");
  const [identityFilter, setIdentityFilter] = useState("");
  const [livePage, setLivePage] = useState(1);
  const [recoveredCount, setRecoveredCount] = useState(48);
  const [usdcTotalAtomic, setUsdcTotalAtomic] = useState(12_600_000n);
  const [policyBase, setPolicyBase] = useState(() => JSON.stringify(MOCK_POLICY, null, 2));
  const [policyDraft, setPolicyDraft] = useState(() => JSON.stringify(MOCK_POLICY, null, 2));
  const [showDiff, setShowDiff] = useState(false);
  const [policyNotice, setPolicyNotice] = useState("");
  const flowRef = useRef<LiveFlowHandle>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const simSeqRef = useRef(0);
  // The events present at mount are backlog: they render immediately even
  // though the scene replays them once. Rows the simulation adds later wait
  // for their particle to reach the wall, like the real console's live tab.
  const [landedIds, setLandedIds] = useState<ReadonlySet<string>>(
    () => new Set(INITIAL_EVENTS.map((row) => row.id)),
  );

  const filteredEvents = useMemo(
    () =>
      events.filter((row) => {
        if (!landedIds.has(row.id)) return false;
        if (decisionFilter && row.decision !== decisionFilter) return false;
        if (identityFilter && !row.identityId.includes(identityFilter)) return false;
        return true;
      }),
    [events, landedIds, decisionFilter, identityFilter],
  );

  // Every mock event becomes a particle, oldest first, paced by the scene's
  // own queue — the same feed the real console runs as SSE rows arrive. The
  // seen-set outlives the scene: remounting the live tab swaps in a fresh
  // canvas but never replays events a previous scene already consumed. A new
  // row joins the table when its packet lands on the wall; when the scene
  // cannot play it (reduced motion stills the loop, or no canvas is up) the
  // row releases with the event — the animation never gates the data.
  useEffect(() => {
    const flow = flowRef.current;
    if (!flow) return;
    const seen = seenRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const row = events[i];
      if (!row || seen.has(row.id)) continue;
      seen.add(row.id);
      const id = row.id;
      const release = () =>
        setLandedIds((current) => {
          if (current.has(id)) return current;
          const next = new Set(current);
          next.add(id);
          return next.size > 400 ? new Set([...next].slice(-200)) : next;
        });
      if (reduced || !flow.push(row, release)) release();
    }
    if (seen.size > 400) seenRef.current = new Set([...seen].slice(-200));
  }, [events, tab]);

  const totalLivePages = Math.max(1, Math.ceil(filteredEvents.length / LIVE_PAGE_SIZE));

  useEffect(() => {
    setLivePage(1);
  }, [decisionFilter, identityFilter]);

  useEffect(() => {
    setLivePage((current) => (current > totalLivePages ? totalLivePages : current));
  }, [totalLivePages]);

  const currentLivePage = Math.min(livePage, totalLivePages);
  const livePageRows = filteredEvents.slice(
    (currentLivePage - 1) * LIVE_PAGE_SIZE,
    currentLivePage * LIVE_PAGE_SIZE,
  );
  const rollupsPage = usePreviewPage(MOCK_ROLLUPS);
  const identitiesPage = usePreviewPage(MOCK_IDENTITIES);
  const offersPage = usePreviewPage(MOCK_OFFERS);
  const versionsPage = usePreviewPage(MOCK_VERSIONS);
  const routesPage = usePreviewPage(MOCK_POLICY.routes);

  const activeIdentity =
    MOCK_IDENTITIES.find((item) => item.id === selectedIdentityId) ?? MOCK_IDENTITIES[0]!;
  const ledgerPage = usePreviewPage(activeIdentity.ledger);
  const checksPage = usePreviewPage([
    {
      name: copy.checks.facilitator,
      status: MOCK_HEALTH.facilitator.status,
      detail: `${MOCK_HEALTH.facilitator.scheme} · ${MOCK_HEALTH.facilitator.network}`,
    },
    {
      name: copy.checks.database,
      status: MOCK_HEALTH.database.status,
      detail: `${MOCK_HEALTH.database.latencyMs} ms`,
    },
    { name: copy.checks.pix, status: MOCK_HEALTH.pix.status, detail: "AbacatePay" },
    { name: copy.checks.payTo, status: MOCK_HEALTH.payTo, detail: "—" },
  ]);

  const simulateFlow = () => {
    const now = new Date().toTimeString().slice(0, 8);
    // The live list is capped at 14 rows, so an id derived from its length
    // repeats once the cap is hit and the feed's seen-set drops the event.
    // The counter lives as long as the seen-set, keeping every id distinct.
    const seq = ++simSeqRef.current;
    const req402: MockEvent = {
      id: `sim-402-${seq}`,
      at: now,
      identityId: "idt_k_2a97516c",
      type: "request",
      route: "GET /v1/search",
      decision: "payment_required",
      credits: "1",
      originStatus: "402",
      latencyMs: "2ms",
    };
    const payEvent: MockEvent = {
      id: `sim-pay-${seq}`,
      at: now,
      identityId: "idt_k_2a97516c",
      type: "payment",
      rail: "exact",
      credits: "+10000",
      originStatus: "settled",
      latencyMs: "3980ms",
    };
    const req200: MockEvent = {
      id: `sim-200-${seq}`,
      at: now,
      identityId: "idt_k_2a97516c",
      type: "request",
      route: "GET /v1/search",
      decision: "allow_credit",
      credits: "1",
      originStatus: "200",
      latencyMs: "12ms",
    };
    setEvents((prev) => [req200, payEvent, req402, ...prev].slice(0, 14));
    setRecoveredCount((n) => n + 1);
    setUsdcTotalAtomic((prev) => prev + 5_000_000n);
    setTab("live");
  };

  return (
    <section id="console-preview" className="section">
      <div className="wrap">
        <div className="section-head">
          <span className="kicker">{copy.kicker}</span>
          <h2>{copy.title}</h2>
          <p>{copy.subtitle}</p>
        </div>

        <div className="console-frame">
          <Dust className="console-dust" />
          <aside className="console-side">
            <div className="console-brand">
              <span className="brand-mark" aria-hidden="true">
                <img src={`${import.meta.env.BASE_URL}logo-icon.png`} alt="" width="18" height="18" />
              </span>
              <span>AWall</span>            </div>

            <nav className="console-nav" aria-label="Console preview tabs">
              {(
                ["live", "flow", "requests", "revenue", "identities", "payments", "policy", "wallet", "health"] as const
              ).map((id) => {
                const active = tab === id || (tab === "identity" && id === "identities");
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setTab(id)}
                  >
                    <NavIcon name={id} />
                    <span>{copy.tabs[id]}</span>
                  </button>
                );
              })}
            </nav>

            <div className="console-side-links">
              <span className="cp-pill ok"><i className="live-dot ok" />{copy.sseBadge}</span>
              <span className="cp-pill warn">{copy.mockBadge}</span>
              <div className="lang-switch" role="group" aria-label="Language">
                <button type="button" aria-pressed={lang === "pt"} onClick={() => onLang("pt")}>
                  PT
                </button>
                <button type="button" aria-pressed={lang === "en"} onClick={() => onLang("en")}>
                  EN
                </button>
              </div>
              <button type="button" className="btn sm" onClick={simulateFlow}>
                {copy.simulateBtn}
              </button>
            </div>

            <div className="console-side-foot">
              <div>
                <span><i className="live-dot stellar" />STELLAR TESTNET</span>
                <span>USDC / XLM</span>
              </div>
              <div>
                <span><i className="live-dot pix" />PIX RAIL</span>
                <span>ABACATEPAY</span>
              </div>
              <div className="console-foot-session">
                <span className="console-foot-user" title={copy.sessionLabel}>{copy.sessionLabel}</span>
                <button type="button" className="btn sm quiet">
                  {copy.signOut}
                </button>
              </div>
            </div>
          </aside>

          <div className="console-main">

            <div key={tab} className="panel-animate">
            {tab === "live" && (
              <div>
                <h1>{copy.tabs.live}</h1>
                <p className="lede">{copy.ledes.live}</p>
                <LiveFlow ref={flowRef} />
                <div className="console-filters">
                  <input
                    value={identityFilter}
                    onChange={(event) => setIdentityFilter(event.target.value)}
                    placeholder={copy.filterIdentity}
                    aria-label={copy.filterIdentity}
                  />
                  <select
                    value={decisionFilter}
                    onChange={(event) => setDecisionFilter(event.target.value)}
                    aria-label={copy.allDecisions}
                  >
                    <option value="">{copy.allDecisions}</option>
                    <option value="allow_free">allow_free</option>
                    <option value="allow_credit">allow_credit</option>
                    <option value="payment_required">payment_required</option>
                    <option value="refunded">refunded</option>
                  </select>
                </div>
                {filteredEvents.length === 0 ? (
                  <div className="panel empty">{copy.emptyLive}</div>
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            {copy.headers.live.map((h) => (
                              <th key={h}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {livePageRows.map((row) => (
                            <tr
                              key={row.id}
                              className={row.id.startsWith("sim-") ? "row-flash" : undefined}
                            >
                              <td className="mono">{row.at}</td>
                              <td className="mono" style={{ color: "var(--accent)" }}>
                                {row.identityId}
                              </td>
                              <td className="mono">
                                {row.type === "payment" ? `payment (${row.rail})` : row.route}
                              </td>
                              <td>
                                <span className={decisionClass(row.decision ?? row.rail ?? "")}>
                                  {row.decision ?? row.rail}
                                </span>
                              </td>
                              <td className="mono">{row.credits}</td>
                              <td className="mono">{row.originStatus}</td>
                              <td className="mono">{row.latencyMs}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Pager
                      currentPage={currentLivePage}
                      totalPages={totalLivePages}
                      setPage={setLivePage}
                      copy={copy}
                    />
                  </>
                )}
              </div>
            )}

            {tab === "flow" && (
              <div>
                <h1>{copy.tabs.flow}</h1>
                <p className="lede">{copy.ledes.flow}</p>
                {MOCK_FLOW.map((offer) => (
                  <div className="panel" key={offer.id} style={{ marginBottom: 14 }}>
                    <p className="mono" style={{ margin: "0 0 10px", color: "var(--accent)", fontSize: 13 }}>
                      {offer.id}
                      {offer.steps.length === 1 && (
                        <span className="cp-pill warn" style={{ marginLeft: 10 }}>
                          <span className="pill-dot" />{copy.flowWaiting}
                        </span>
                      )}
                    </p>
                    <div className="table-wrap" style={{ margin: 0 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            {copy.flowHeaders.map((h) => (
                              <th key={h}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {offer.steps.map((step, idx) => (
                            <tr key={idx}>
                              <td className="mono">{step.at}</td>
                              <td>{step.event}</td>
                              <td className="mono">{step.detail}</td>
                              <td>
                                <span className={decisionClass(step.status)}>{step.status}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "requests" && (
              <div>
                <h1>{copy.tabs.requests}</h1>
                <p className="lede">{copy.ledes.requests}</p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      {copy.headers.requests.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rollupsPage.pageRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="mono">{row.hour}</td>
                        <td className="mono" style={{ color: "var(--accent)" }}>
                          {row.identityId}
                        </td>
                        <td className="mono">{row.route}</td>
                        <td className="mono">{row.requests}</td>
                        <td className="mono">{row.credits}</td>
                        <td className="mono" style={{ color: "var(--ok)" }}>
                          {row.paidCredits}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pager {...rollupsPage} copy={copy} />
              </div>
              </div>
            )}

            {tab === "revenue" && (
              <div>
                <h1>{copy.tabs.revenue}</h1>
                <p className="lede">{copy.ledes.revenue}</p>
                <div className="cp-cards">
                  <div className="cp-card">
                    <span>{copy.revenueCards.recovered.label}</span>
                    <strong style={{ color: "var(--accent)" }}>{recoveredCount}</strong>
                    <small>{copy.revenueCards.recovered.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.volume.label}</span>
                    <strong>{233 + (recoveredCount - 48) * 2}</strong>
                    <small>{copy.revenueCards.volume.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.credits.label}</span>
                    <strong>756</strong>
                    <small>{copy.revenueCards.credits.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.usdc.label}</span>
                    <strong style={{ color: "var(--ok)" }}>
                      {formatAtomic7(usdcTotalAtomic.toString())} USDC
                    </strong>
                    <small>{copy.revenueCards.usdc.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.xlm.label}</span>
                    <strong>7.88 XLM</strong>
                    <small>{copy.revenueCards.xlm.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.pix.label}</span>
                    <strong style={{ color: "var(--ok)" }}>R$ 7,30</strong>
                    <small>{copy.revenueCards.pix.sub}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.revenueCards.infra.label}</span>
                    <strong>$0.0378</strong>
                    <small>{copy.revenueCards.infra.sub}</small>
                  </div>
                </div>
                <div
                  className="panel"
                  style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "space-between" }}
                >
                  <span style={{ color: "var(--text-2)", fontSize: 13 }}>{copy.revenueCards.avgMult.label}</span>
                  <span className="cp-pill warn"><span className="pill-dot" />1.53×</span>
                </div>
              </div>
            )}

            {tab === "identities" && (
              <div>
                <h1>{copy.tabs.identities}</h1>
                <p className="lede">{copy.ledes.identities}</p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      {copy.headers.identities.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {identitiesPage.pageRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <button
                            type="button"
                            className="cp-link"
                            onClick={() => {
                              setSelectedIdentityId(row.id);
                              setTab("identity");
                            }}
                          >
                            {row.id}
                          </button>
                        </td>
                        <td className="mono">{row.kind}</td>
                        <td className="mono" style={{ color: "var(--ok)" }}>
                          {row.creditBalance}
                        </td>
                        <td className="mono">{row.abuseScore.toFixed(2)}</td>
                        <td className="mono">
                          <span className={row.multiplier > 1.3 ? "cp-pill warn" : "cp-pill ok"}>
                            {row.multiplier.toFixed(2)}×
                          </span>
                        </td>
                        <td className="mono">{row.lastSeenAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pager {...identitiesPage} copy={copy} />
              </div>
              </div>
            )}

            {tab === "identity" && (
              <div>
                <h1>Identity: <span className="mono" style={{ color: "var(--accent)" }}>{activeIdentity.id}</span></h1>
                <button
                  type="button"
                  className="cp-link"
                  style={{ marginBottom: 12 }}
                  onClick={() => setTab("identities")}
                >
                  {copy.backIdentities}
                </button>
                <div className="cp-cards" style={{ marginBottom: 14, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                  <div className="cp-card">
                    <span>ID</span>
                    <strong style={{ fontSize: 15, color: "var(--accent)" }}>
                      {activeIdentity.id}
                    </strong>
                  </div>
                  <div className="cp-card">
                    <span>Balance</span>
                    <strong style={{ color: "var(--ok)" }}>{activeIdentity.creditBalance}</strong>
                  </div>
                  <div className="cp-card">
                    <span>Multiplier</span>
                    <strong>{activeIdentity.multiplier.toFixed(2)}×</strong>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Reason</th>
                        <th>Delta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerPage.pageRows.map((entry, idx) => (
                        <tr key={idx}>
                          <td className="mono">{entry.createdAt}</td>
                          <td>{entry.reason}</td>
                          <td
                            className="mono"
                            style={{ color: entry.deltaCredits > 0 ? "var(--ok)" : "var(--err)" }}
                          >
                            {entry.deltaCredits > 0 ? `+${entry.deltaCredits}` : entry.deltaCredits}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager {...ledgerPage} copy={copy} />
                </div>
              </div>
            )}

            {tab === "payments" && (
              <div>
                <h1>{copy.tabs.payments}</h1>
                <p className="lede">{copy.ledes.payments}</p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      {copy.headers.payments.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {offersPage.pageRows.map((row) => (
                      <tr key={row.id}>
                        <td className="mono" style={{ color: "var(--accent)" }}>
                          {row.id}
                        </td>
                        <td>
                          <span className={decisionClass(row.status)}>{row.status}</span>
                        </td>
                        <td className="mono">{formatAtomic7(row.usdcAtomic)}</td>
                        <td className="mono">{formatAtomic7(row.xlmAtomic)}</td>
                        <td className="mono">R$ {(row.brlCents / 100).toFixed(2)}</td>
                        <td className="mono" style={{ color: "var(--ok)" }}>
                          {row.packCredits}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pager {...offersPage} copy={copy} />
              </div>
              </div>
            )}

            {tab === "policy" && (
              <div>
                <h1>{copy.tabs.policy}</h1>
                <p className="lede">{copy.ledes.policy}</p>
                <div className="cp-cards">
                  <div className="cp-card">
                    <span>{copy.policyCards.freeTier}</span>
                    <strong style={{ color: "var(--ok)" }}>
                      {copy.freeTierValue(MOCK_POLICY.free_tier.credits, MOCK_POLICY.free_tier.window_seconds)}
                    </strong>
                    <small>{copy.burst(MOCK_POLICY.free_tier.burst)}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.pack}</span>
                    <strong>{MOCK_POLICY.pricing.pack_credits}</strong>
                    <small>{copy.policySubs.creditsUnit}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.usdc}</span>
                    <strong style={{ color: "var(--stellar)" }}>{MOCK_POLICY.pricing.price_usdc} USDC</strong>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.xlm}</span>
                    <strong style={{ color: "var(--stellar)" }}>{MOCK_POLICY.pricing.price_xlm} XLM</strong>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.pix}</span>
                    <strong style={{ color: "var(--pix)" }}>R$ {(MOCK_POLICY.pricing.price_brl_cents / 100).toFixed(2)}</strong>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.multiplier}</span>
                    <strong>{MOCK_POLICY.pricing.max_multiplier.toFixed(2)}×</strong>
                    <small>{copy.multiplierHint}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.unmatched}</span>
                    <strong>{MOCK_POLICY.defaults.unmatched}</strong>
                    <small>{copy.unmatchedDeny}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.assets}</span>
                    <strong style={{ color: "var(--stellar)" }}>USDC · XLM</strong>
                  </div>
                  <div className="cp-card">
                    <span>{copy.policyCards.origin}</span>
                    <strong className="mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{MOCK_POLICY.origin}</strong>
                  </div>
                </div>
                <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{copy.routesTitle}</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {copy.routesHeaders.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {routesPage.pageRows.map((route) => (
                        <tr key={route.match}>
                          <td className="mono" style={{ color: "var(--accent)" }}>{route.match}</td>
                          <td className="mono">{"free" in route && route.free ? "—" : ("credits" in route ? route.credits : "—")}</td>
                          <td>
                            {"free" in route && route.free ? (
                              <span className="cp-pill ok"><span className="pill-dot" />{copy.kindFree}</span>
                            ) : "metered" in route && route.metered ? (
                              <span className="cp-pill accent"><span className="pill-dot" />{copy.kindMetered}</span>
                            ) : (
                              <span className="cp-pill"><span className="pill-dot" />{copy.kindCharged}</span>
                            )}
                          </td>
                          <td className="mono">
                            {"free" in route && route.free ? "—" : <span className="muted">{copy.quotaShared}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager {...routesPage} copy={copy} />
                </div>
                <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{copy.historyTitle}</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {copy.historyHeaders.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {versionsPage.pageRows.map((version) => (
                        <tr key={version.id}>
                          <td className="mono" style={{ color: "var(--accent)" }}>{version.id}</td>
                          <td>{version.appliedBy}</td>
                          <td className="mono">{version.createdAt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager {...versionsPage} copy={copy} />
                </div>
                <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{copy.editTitle}</h2>
                <p className="cp-note">{copy.policyNote}</p>
                <textarea
                  className="cp-textarea"
                  value={policyDraft}
                  onChange={(event) => setPolicyDraft(event.target.value)}
                  spellCheck={false}
                  aria-label="Mocked policy JSON"
                />
                <div className="cp-actions">
                  <button
                    type="button"
                    className="btn sm"
                    disabled={policyDraft === policyBase}
                    onClick={() => setShowDiff((v) => !v)}
                  >
                    {copy.reviewDiff}
                  </button>
                  {showDiff && (
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={() => {
                        setPolicyBase(policyDraft);
                        setShowDiff(false);
                        setPolicyNotice(copy.appliedMsg);
                      }}
                    >
                      {copy.applyMock}
                    </button>
                  )}
                </div>
                {showDiff && (
                  <div className="cp-diff">
                    <pre className="code-pre">{policyBase}</pre>
                    <pre className="code-pre">{policyDraft}</pre>
                  </div>
                )}
                {policyNotice && <p className="cp-notice">{policyNotice}</p>}
              </div>
            )}

            {tab === "wallet" && (
              <div>
                <h1>{copy.tabs.wallet}</h1>
                <p className="lede">{copy.ledes.wallet}</p>
                {walletIdx === null ? (
                  <div className="panel empty">{copy.walletGenerate}</div>
                ) : (
                  <>
                    <div className="cp-cards" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                      <div className="cp-card">
                        <span>{copy.walletCards.address}</span>
                        <strong className="mono" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{MOCK_WALLETS[walletIdx]}</strong>
                      </div>
                      <div className="cp-card">
                        <span>{copy.walletCards.network}</span>
                        <strong style={{ color: "var(--stellar)" }}>stellar:testnet</strong>
                      </div>
                      <div className="cp-card">
                        <span>{copy.walletCards.balance}</span>
                        <strong style={{ color: "var(--ok)" }}>10000</strong>
                        <small>credits</small>
                      </div>
                    </div>
                    <div className="cp-actions">
                      <button type="button" className="btn sm" onClick={() => setWalletIdx((i) => ((i ?? -1) + 1) % MOCK_WALLETS.length)}>
                        {copy.walletGenerate}
                      </button>
                      <button type="button" className="btn sm quiet" onClick={() => setWalletIdx(null)}>
                        {copy.walletForget}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === "health" && (
              <div>
                <h1>{copy.tabs.health}</h1>
                <p className="lede">{copy.ledes.health}</p>
                <div className="cp-cards">
                  <div className="cp-card">
                    <span>{copy.healthCards.decision}</span>
                    <strong style={{ color: "var(--accent)" }}>{MOCK_HEALTH.decisionMs} ms</strong>
                    <small className="mono">{MOCK_HEALTH.decisionRoute} — free</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.healthCards.database}</span>
                    <strong style={{ color: "var(--ok)" }}>{MOCK_HEALTH.database.latencyMs} ms</strong>
                    <small>{copy.statusOk}</small>
                  </div>
                  <div className="cp-card">
                    <span>{copy.healthCards.routes}</span>
                    <strong>{MOCK_HEALTH.routes}</strong>
                    <small>{copy.routesHint}</small>
                  </div>
                </div>
                <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>{copy.checksTitle}</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {copy.healthHeaders.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {checksPage.pageRows.map((check) => (
                        <tr key={check.name}>
                          <td>{check.name}</td>
                          <td>
                            <span className={`cp-pill ${check.status === "ok" || check.status === "configured" ? "ok" : "warn"}`}>
                              <span className="pill-dot" />
                              {check.status}
                            </span>
                          </td>
                          <td className="mono" style={{ color: "var(--text-2)" }}>{check.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager {...checksPage} copy={copy} />
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
