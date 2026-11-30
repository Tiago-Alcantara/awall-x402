export type Lang = "pt" | "en";

export const REPO_URL = "https://github.com/veetin/awall-x402";
export const CONSOLE_URL =
  typeof import.meta.env.VITE_CONSOLE_URL === "string" && import.meta.env.VITE_CONSOLE_URL.length > 0
    ? import.meta.env.VITE_CONSOLE_URL
    : "http://localhost:4179";

export function consoleWalletUrl(): string {
  if (
    typeof import.meta.env.VITE_CONSOLE_URL === "string" &&
    import.meta.env.VITE_CONSOLE_URL.length > 0
  ) {
    return `${import.meta.env.VITE_CONSOLE_URL.replace(/\/+$/, "")}/wallet`;
  }
  if (import.meta.env.PROD) {
    return "/wallet";
  }
  if (typeof window !== "undefined" && window.location.port === "4179") {
    return "/console/wallet";
  }
  return "http://localhost:4179/console/wallet";
}

export type TutorialCodeBlock = {
  title: string;
  lang: "bash" | "env" | "ts" | "json";
  note?: string;
  code: string;
};

export type TutorialStep = {
  num: string;
  id: string;
  title: string;
  summary: string;
  paragraphs: string[];
  bullets?: string[];
  callout?: {
    tone: "info" | "warn";
    title: string;
    body: string;
  };
  blocks?: TutorialCodeBlock[];
};

export type WalletTutorialCopy = {
  metaTitle: string;
  backToDocs: string;
  kicker: string;
  title: string;
  lead: string;
  openConsoleCta: string;
  warningsTitle: string;
  warnings: {
    title: string;
    body: string;
    tone: "warn" | "info";
  }[];
  tocTitle: string;
  steps: TutorialStep[];
};

export type Copy = {
  metaTitle: string;
  nav: {
    rails: string;
    architecture: string;
    pricing: string;
    quickstart: string;
    consolePreview: string;
    playground: string;
    walletTutorial: string;
    playgroundCta: string;
    backToDocs: string;
    home: string;
    github: string;
    menuTitle: string;
    menuDesc: string;
  };
  hero: {
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    ctaConsole: string;
    ctaWalletTutorial: string;
    meta: { label: string; value: string }[];
    terminal: {
      tabAwall: string;
      tabLegacy: string;
      captionAwall: string;
      captionLegacy: string;
    };
  };
  thesis: {
    kicker: string;
    title: string;
    subtitle: string;
    items: { index: string; title: string; body: string }[];
  };
  rails: {
    kicker: string;
    title: string;
    subtitle: string;
    tabM2m: string;
    tabPix: string;
    tabFull: string;
    m2m: {
      title: string;
      summary: string;
      steps: { step: string; title: string; detail: string }[];
      specs: { label: string; value: string }[];
      snippetTitle: string;
    };
    pix: {
      title: string;
      summary: string;
      steps: { step: string; title: string; detail: string }[];
      specs: { label: string; value: string }[];
      snippetTitle: string;
    };
    full: {
      title: string;
      summary: string;
      notes: string[];
      snippetTitle: string;
    };
  };
  architecture: {
    kicker: string;
    title: string;
    subtitle: string;
    diagram: {
      clientsTitle: string;
      clients: string[];
      gatewayTitle: string;
      gatewaySteps: string[];
      backendsTitle: string;
      backends: string[];
    };
    stages: { num: string; name: string; pkg: string; desc: string }[];
    yamlDesc: string;
    guaranteesTitle: string;
    guarantees: { rule: string; detail: string }[];
  };
  abusePricing: {
    kicker: string;
    title: string;
    subtitle: string;
    presetsLabel: string;
    presets: { id: "clean" | "retry" | "scraper"; label: string }[];
    signals: {
      burst: { label: string; desc: string };
      identical: { label: string; desc: string };
      errors: { label: string; desc: string };
      cache: { label: string; desc: string };
    };
    tableTitle: string;
    formulaNote: string;
    warmupNote: string;
    cols: {
      rail: string;
      asset: string;
      display: string;
      wire: string;
    };
    labels: {
      score: string;
      multiplier: string;
      pack: string;
      creditsUnit: string;
    };
  };
  quickstart: {
    kicker: string;
    title: string;
    subtitle: string;
    copyLabel: string;
    copiedLabel: string;
    tabs: { id: string; label: string; desc: string; cmd: string }[];
  };
  playground: {
    kicker: string;
    title: string;
    subtitle: string;
    what: {
      title: string;
      body: string;
      notes: string[];
      snippetTag: string;
    };
    routesTitle: string;
    routeCols: { route: string; cost: string; role: string };
    routes: { route: string; cost: string; role: string }[];
    wallet: {
      title: string;
      body: string;
      notes: string[];
      snippetTag: string;
    };
    agent: {
      title: string;
      summary: string;
      steps: { step: string; title: string; detail: string }[];
      snippetTitle: string;
      snippet: string;
    };
    agentPrompt: {
      title: string;
      body: string;
      snippetTitle: string;
      snippet: string;
    };
    panels: { index: string; title: string; body: string }[];
    callout: { title: string; body: string };
  };
  footer: {
    summary: string;
    meta: string;
    appsTitle: string;
    apps: { label: string; href: string }[];
    docsTitle: string;
    docs: { label: string; href: string }[];
  };
  walletTutorial: WalletTutorialCopy;
};

export const SNIPPET_TUTORIAL_ENV = `STELLAR_SECRET=S...
STELLAR_PAY_ASSET=xlm
AWALL_GATEWAY_URL=http://localhost:8402`;

export const SNIPPET_TUTORIAL_HORIZON = `curl -s "https://horizon-testnet.stellar.org/accounts/<PUBLIC_ADDRESS>" | grep -B 3 '"asset_type": "native"'`;

export const SNIPPET_TUTORIAL_REF_AGENT = `STELLAR_PAY_ASSET=xlm pnpm --filter @awall/agent-m2m start -- --requests 140 --interval 1`;

export const SNIPPET_TUTORIAL_INSTALL = `pnpm add @x402/fetch @x402/stellar`;

export const SNIPPET_TUTORIAL_AGENT_TS = `import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { wrapFetchWithPayment, x402Client, type PaymentRequirements } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const PENDING_FILE = ".awall-pending.json";
const XLM_TESTNET_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const API_KEY = /^[\\w.-]{1,128}$/;
const OFFER_ID = /^ofr_[\\w-]{1,64}$/;
const TX_HASH = /^[0-9a-f]{64}$/i;
const REASON = /^[a-z_]{1,64}$/;
const COUNT = /^\\d{1,20}$/;

// Only SafeError messages are printed. Raw exceptions can echo header values
// (API key, signature, secret), so they never reach the log.
class SafeError extends Error {}

function pick(value: unknown, ...path: string[]): unknown {
  return path.reduce(
    (node, key) => (typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined),
    value,
  );
}

function match(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function decodeJson(header: string | null | undefined): unknown {
  try {
    return JSON.parse(Buffer.from(header ?? "", "base64").toString("utf8"));
  } catch {
    return undefined;
  }
}

// Prefer XLM (funded by Friendbot in the playground, no USDC trustline needed).
function selectXlm(_version: number, accepts: PaymentRequirements[]): PaymentRequirements {
  const stellar = accepts.filter(
    (item) => item.scheme === "exact" && item.network.startsWith("stellar:"),
  );
  const chosen = stellar.find((item) => item.extra?.["assetCode"] === "XLM") ?? stellar[0];
  if (!chosen) throw new SafeError("No exact Stellar rail offered in 402.");
  return chosen;
}

// Once a PAYMENT-SIGNATURE has left this process the wallet may already be
// debited, whether or not a hash or a gateway record exists. Keep the attempt
// and block every new signature until the operator resolves it.
function holdPayment(apiKey: string, signature: string, receipt: unknown, why: string): never {
  const offerId = match(pick(decodeJson(signature), "accepted", "extra", "offerId"), OFFER_ID) ?? "";
  const transaction = match(pick(receipt, "transaction"), TX_HASH) ?? "";
  const attempt = { apiKey, offerId, transaction, paymentSignature: signature, savedAt: new Date().toISOString() };
  writeFileSync(PENDING_FILE, \`\${JSON.stringify(attempt, null, 2)}\\n\`, { flag: "wx", mode: 0o600 });
  throw new SafeError(
    \`\${why} The wallet may already be debited, with or without a hash. Saved \${PENDING_FILE} (0600) \` +
      \`and blocked new signatures. offerId=\${offerId || "unknown"} transaction=\${transaction || "unknown"}. \` +
      "Run resend.ts now (it resends the same signature and never signs a new one). If it does not confirm, " +
      "check the wallet history and balance on Horizon and contact the operator. " +
      "Do not delete the file or pay again on your own.",
  );
}

async function main() {
  if (existsSync(PENDING_FILE)) {
    throw new SafeError(
      \`\${PENDING_FILE} exists: an earlier attempt may already have debited the wallet, so no new offer will be signed. \` +
        "Run resend.ts or contact the operator. Do not delete the file or pay again on your own.",
    );
  }
  const secret = process.env["STELLAR_SECRET"];
  if (!secret) throw new SafeError("Set STELLAR_SECRET in .env first.");
  const gatewayUrl = process.env["AWALL_GATEWAY_URL"] ?? "http://localhost:8402";
  // Fresh identity per run so #1 hits the 1-credit free tier; set AWALL_API_KEY to reuse a balance.
  const apiKey = process.env["AWALL_API_KEY"] ?? \`agent-\${randomUUID()}\`;
  if (!match(apiKey, API_KEY)) throw new SafeError("AWALL_API_KEY must be 1-128 characters from [A-Za-z0-9._-].");

  const signer = createEd25519Signer(secret, "stellar:testnet");
  const scheme = new ExactStellarScheme(signer, { url: "https://soroban-testnet.stellar.org" });
  const client = new x402Client(selectXlm)
    .register("stellar:testnet", scheme)
    .setSpendControls({
      maxAmountPerPayment: "$2", // USD cap for default assets (e.g. USDC)
      allowedAssets: [
        {
          network: "stellar:testnet",
          asset: XLM_TESTNET_SAC,
          // Explicit 7-decimal atomic cap for XLM: 15.0000000 XLM (5 XLM up to 3.0x multiplier).
          maxAmountPerPayment: "150000000",
        },
      ],
    });

  const signatures: string[] = [];
  const captureFetch: typeof fetch = (input, init) => {
    const signature =
      input instanceof Request
        ? input.headers.get("PAYMENT-SIGNATURE")
        : new Headers(init?.headers).get("PAYMENT-SIGNATURE");
    if (signature) signatures.push(signature);
    return fetch(input, init);
  };
  const fetchWithPay = wrapFetchWithPayment(captureFetch, client);

  for (let i = 1; i <= 6; i += 1) {
    signatures.length = 0;
    let res: Response;
    try {
      res = await fetchWithPay(\`\${gatewayUrl}/v1/search?q=camera\`, { headers: { "x-api-key": apiKey } });
    } catch {
      const sent = signatures.at(-1);
      if (sent) holdPayment(apiKey, sent, undefined, \`Request #\${i} failed after the payment was signed.\`);
      throw new SafeError(\`Request #\${i} failed before any payment was signed; nothing was debited.\`);
    }
    const receipt = decodeJson(res.headers.get("PAYMENT-RESPONSE"));
    const credits = match(res.headers.get("X-AWall-Credits-Remaining"), COUNT) ?? "?";
    const freeLeft = match(res.headers.get("X-AWall-Free-Remaining-Credits"), COUNT) ?? "?";
    console.log(\`#\${i} HTTP \${res.status} · paidCredits=\${credits} · freeLeft=\${freeLeft}\`);

    const sent = signatures.at(-1);
    const settled = pick(receipt, "success") === true ? match(pick(receipt, "transaction"), TX_HASH) : undefined;
    if (!res.ok) {
      const reason = match(pick(receipt, "errorReason"), REASON) ?? "no reason";
      if (sent) holdPayment(apiKey, sent, receipt, \`Request #\${i} failed after the payment was signed (\${reason}).\`);
      throw new SafeError(\`Unexpected HTTP \${res.status} on #\${i}; no payment was signed.\`);
    }
    // A signed request answered 200 is settled only when PAYMENT-RESPONSE
    // decodes to success: true with a usable transaction hash. A bare 200 (no
    // header, malformed receipt, success: false, or an unusable hash) may still
    // mean the transfer settled on-chain, so it takes the same persist-and-stop.
    if (sent && !settled) {
      holdPayment(apiKey, sent, receipt, \`Request #\${i} returned HTTP \${res.status} without a valid PAYMENT-RESPONSE receipt.\`);
    }
    if (settled) console.log(\`settled: \${settled}\`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof SafeError ? err.message : "Unexpected failure (details withheld: they can echo secrets).");
  process.exit(1);
});`;

export const SNIPPET_TUTORIAL_RUN = `npx tsx --env-file-if-exists=.env agent.ts`;

export const SNIPPET_TUTORIAL_RESEND_TS = `import { readFileSync, unlinkSync } from "node:fs";

const PENDING_FILE = ".awall-pending.json";
const API_KEY = /^[\\w.-]{1,128}$/;
const OFFER_ID = /^ofr_[\\w-]{1,64}$/;
const TX_HASH = /^[0-9a-f]{64}$/i;
const SIGNATURE = /^[A-Za-z0-9+/]+={0,2}$/;
const REASON = /^[a-z_]{1,64}$/;

// Only SafeError messages are printed. Raw exceptions can echo header values
// (API key, signature), so they never reach the log.
class SafeError extends Error {}

function pick(value: unknown, ...path: string[]): unknown {
  return path.reduce(
    (node, key) => (typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined),
    value,
  );
}

function match(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function decodeJson(header: string | null | undefined): unknown {
  try {
    return JSON.parse(Buffer.from(header ?? "", "base64").toString("utf8"));
  } catch {
    return undefined;
  }
}

async function main() {
  const gatewayUrl = process.env["AWALL_GATEWAY_URL"] ?? "http://localhost:8402";
  let saved: unknown;
  try {
    saved = JSON.parse(readFileSync(PENDING_FILE, "utf8"));
  } catch {
    throw new SafeError(\`Cannot read \${PENDING_FILE}. Keep it and contact the operator.\`);
  }
  const apiKey = match(pick(saved, "apiKey"), API_KEY);
  const paymentSignature = match(pick(saved, "paymentSignature"), SIGNATURE);
  if (!apiKey || !paymentSignature) {
    throw new SafeError(\`\${PENDING_FILE} has a malformed apiKey or paymentSignature; nothing was sent. Keep it and contact the operator.\`);
  }
  const offerId = match(pick(saved, "offerId"), OFFER_ID) ?? "unknown";
  const transaction = match(pick(saved, "transaction"), TX_HASH) ?? "unknown";

  // Raw fetch (never wrapFetchWithPayment) so a 402 can never sign a second offer.
  const res = await fetch(\`\${gatewayUrl}/v1/search?q=camera\`, {
    headers: { "x-api-key": apiKey, "PAYMENT-SIGNATURE": paymentSignature },
  }).catch(() => undefined);
  if (!res) throw new SafeError(\`No response from the gateway. Kept \${PENDING_FILE}; retry later or contact the operator.\`);

  const receipt = decodeJson(res.headers.get("PAYMENT-RESPONSE"));
  const settled = pick(receipt, "success") === true ? match(pick(receipt, "transaction"), TX_HASH) : undefined;
  if (res.ok && settled) {
    unlinkSync(PENDING_FILE);
    console.log(\`Settled (HTTP \${res.status}): offerId=\${offerId} transaction=\${settled}. Removed \${PENDING_FILE}.\`);
    return;
  }

  const body: unknown = await res.json().catch(() => undefined);
  const reason = match(pick(receipt, "errorReason") ?? pick(body, "errorReason"), REASON) ?? "no reason";
  throw new SafeError(
    \`Resend not confirmed (HTTP \${res.status}, \${reason}); kept \${PENDING_FILE}. offerId=\${offerId} transaction=\${transaction}. \` +
      "Do not sign again: check the wallet history and balance on Horizon, then contact the operator.",
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof SafeError ? err.message : "Unexpected failure (details withheld: they can echo secrets).");
  process.exit(1);
});`;

export const SNIPPET_TUTORIAL_RESEND_RUN = `npx tsx --env-file-if-exists=.env resend.ts`;

export const SNIPPET_PLAYGROUND_YAML = `free_tier:
  window_seconds: 60
  credits: 1
  burst: 0

payment:
  exact_assets: ["xlm"]

pricing:
  pack_credits: 10000
  price_xlm: "5.00"
  price_brl_cents: 290
  max_multiplier: 3.0`;

export const SNIPPET_PLAYGROUND_WALLET = `{
  "network": "stellar:testnet",
  "address": "GA7X…P2QM",
  "secret": "SC3Z…Y8LP",
  "xlm": "10000.0000000"
}`;

// The same prompt ships in docs/09-guia-avaliador.md (Caminho 3). Keep the
// route names, credit costs and decision names in sync with
// awall.playground.yaml when either changes.
export const SNIPPET_AGENT_PROMPT_PT = `Você vai avaliar o AWall, um gateway reverse proxy que responde
"402 Payment Required" — com termos de pagamento legíveis por máquina do
protocolo x402 — onde uma API comum devolveria "429 Too Many Requests".
Execute as chamadas HTTP de verdade e relate apenas o que observar.

ANTES DE COMEÇAR:
- BASE é https://awall.yield2pay.com, a URL pública oficial do playground:
  use-a em todo comando abaixo.
- Crie KEY, uma x-api-key qualquer (ex.: "avaliacao-<seu-nome>"), e envie o
  MESMO valor em toda requisição /v1/* — o gateway deriva a identidade
  (header x-awall-identity, idt_k_…) do hash da chave; trocar de chave no
  meio zera cota e saldo.
- Carteira, ANTES de qualquer request: a carteira Stellar de testnet
  financiada — patrocinada pelo friendbot — só é criada no painel do
  playground. Peça ao usuário para abrir $BASE/wallet (aba Carteira),
  clicar em gerar e lhe entregar a chave secreta S…, exibida uma única
  vez. Só inicie o checklist depois de recebê-la; se o usuário não puder
  gerá-la, siga sem ela e o passo 7 ficará não exercitado. Não tente
  criar nem financiar carteira por conta própria.

CHECKLIST, nesta ordem:
1. GET $BASE/v1/health com a KEY → esperado 200, nunca 402 (rota isenta por
   free: true na política).
2. GET $BASE/v1/search?q=camera com a KEY → esperado 200 com
   x-awall-cost-credits: 1; a cota gratuita compartilhada é de 1 crédito a
   cada ~60 segundos por identidade.
3. Repita a MESMA chamada → esperado 402 (nunca 429), com Retry-After: 2 e
   o header PAYMENT-REQUIRED em base64; o corpo JSON repete os termos em
   accepts[]: uma entrada scheme "exact" (rede stellar:testnet, em XLM, com
   extra.offerId e extra.packCredits) e uma scheme "pix" (rede pix:bcb, com
   extra.checkoutUrl, extra.chargeId, extra.brCode e extra.expiresAt).
   Anote o offerId (ofr_…) e o checkoutUrl. Atenção: cada 402 cria uma
   offer nova — trabalhe sempre com a última capturada. Se a repetição
   vier 200, a cota de 1 crédito por ~60s recarregou: repita a mesma
   chamada mais uma ou duas vezes até receber o 402.
4. GET $BASE/awall/offers/<offerId> (endpoint público, sem a KEY) →
   esperado 202 com "status":"pending" e o packCredits da offer. Consulte
   no máximo uma vez a cada ~2s: acima de 60/min por offer a resposta é
   429 rate_limited com Retry-After — aguarde e retome.
5. Matriz de rotas, ainda sem saldo — anote o status e o
   x-awall-cost-credits de cada uma:
   - GET /v1/items/1 → custo 2 créditos;
   - GET /v1/flaky → custo 5;
   - POST /v1/completions com {"prompt":"..."} → custo 50, metered (cobra
     pelo uso real que a origin reporta);
   - GET /v1/reports/week → custo 20, com cota gratuita própria de 100
     créditos/hora: a primeira chamada sai por essa cota (200), sem drenar
     a compartilhada. As demais rotas devem responder 402, cada uma com
     offer própria.
6. GET $BASE/v1/nope com a KEY → rota fora da política: esperado 404; a
   requisição nunca chega à origin (unmatched: deny).
7. Pagamento — use o cenário que couber:
   a) Se você tiver uma carteira Stellar testnet financiada: pague a
      entrada "exact" da offer em XLM e repita GET /v1/search?q=camera com
      a KEY e o header PAYMENT-SIGNATURE → o pagamento liquida e o pacote
      de 10000 créditos cai na identidade. ATENÇÃO à cota: a chamada
      seguinte (sem assinatura) pode voltar a gastar a cota gratuita —
      se passaram ~60s desde o 402, a janela recarregou e a resposta vem
      com x-awall-free-remaining-credits (decisão allow_free). Nesse caso
      continue repetindo a mesma chamada até uma resposta mostrar
      x-awall-credits-remaining decaindo de 10000: só essa é o débito do
      pacote (allow_credit).
   b) Sem carteira: não simule pagamento. Entregue o extra.checkoutUrl
      ($BASE/pay/<offerId>) e o extra.chargeId para um humano concluir o
      fluxo Pix de teste no navegador e registre o caso como "não
      exercitado — requer humano".
8. Estorno — só se o pacote foi creditado no passo 7: GET
   $BASE/v1/flaky?fail=1 com a KEY força a origin a responder 500. O
   gateway repassa o 5xx, mas com x-awall-cost-credits: 0 e o saldo
   (x-awall-credits-remaining) intacto: os créditos debitados foram
   estornados. Sem saldo, registre como não exercitado.
9. Relatório final: uma linha por requisição — método, rota, status,
   headers x-awall-* observados, decisão inferida (allow_free,
   payment_required, allow_credit ou refunded) e offerId quando houver —
   e, ao fim, a lista dos casos que você não conseguiu exercitar, com o
   motivo de cada um.

HONESTIDADE: informe somente status e campos realmente observados; se uma
resposta divergir do esperado, relate o que veio, não o esperado. Se você
não tem acesso à rede, à carteira ou a um navegador, diga — nunca afirme
ter pago ou recebido um status que não viu.`;

export const SNIPPET_AGENT_PROMPT_EN = `You are going to evaluate AWall, a reverse proxy gateway that answers
"402 Payment Required" — with machine-readable x402 payment terms — where
a common API would answer "429 Too Many Requests". Make the HTTP calls for
real and report only what you observe.

BEFORE YOU START:
- BASE is https://awall.yield2pay.com, the playground's official public
  URL: use it in every command below.
- Create KEY, any x-api-key value (e.g. "review-<your-name>"), and send
  the SAME value on every /v1/* request — the gateway derives the identity
  (x-awall-identity header, idt_k_…) from the key's hash; switching keys
  mid-run resets quota and balance.
- Wallet, BEFORE any request: the funded Stellar testnet wallet —
  sponsored through the friendbot — is only created in the playground
  panel. Ask the user to open $BASE/wallet (the Carteira tab), click
  generate and hand you the S… secret key, shown only once. Start the
  checklist only after receiving it; if the user cannot generate one,
  proceed without it and step 7 will be left unexercised. Do not try to
  create or fund a wallet yourself.

CHECKLIST, in this order:
1. GET $BASE/v1/health with the KEY → expect 200, never 402 (the route is
   exempt via free: true in the policy).
2. GET $BASE/v1/search?q=camera with the KEY → expect 200 with
   x-awall-cost-credits: 1; the shared free quota is 1 credit per ~60
   seconds per identity.
3. Repeat the SAME call → expect 402 (never 429), with Retry-After: 2 and
   the base64 PAYMENT-REQUIRED header; the JSON body repeats the terms in
   accepts[]: one scheme "exact" entry (network stellar:testnet, in XLM,
   with extra.offerId and extra.packCredits) and one scheme "pix" entry
   (network pix:bcb, with extra.checkoutUrl, extra.chargeId, extra.brCode
   and extra.expiresAt). Record the offerId (ofr_…) and the checkoutUrl.
   Note: each 402 creates a new offer — always work with the latest one
   you captured. If the repeat comes back 200, the 1-credit-per-~60s
   quota refilled: repeat the same call once or twice more until you get
   the 402.
4. GET $BASE/awall/offers/<offerId> (public endpoint, no KEY) → expect 202
   with "status":"pending" and the offer's packCredits. Poll at most once
   every ~2s: above 60/min per offer it answers 429 rate_limited with
   Retry-After — wait and resume.
5. Route matrix, still with no balance — record the status and the
   x-awall-cost-credits of each:
   - GET /v1/items/1 → costs 2 credits;
   - GET /v1/flaky → costs 5;
   - POST /v1/completions with {"prompt":"..."} → costs 50, metered (it
     bills the real usage the origin reports);
   - GET /v1/reports/week → costs 20, with its own free quota of 100
     credits/hour: the first call is covered by that quota (200) and does
     not drain the shared one. The other routes should answer 402, each
     with its own offer.
6. GET $BASE/v1/nope with the KEY → a route outside the policy: expect
   404; the request never reaches the origin (unmatched: deny).
7. Payment — whichever scenario applies:
   a) If you have a funded Stellar testnet wallet: pay the offer's "exact"
      entry in XLM and repeat GET /v1/search?q=camera with the KEY and the
      PAYMENT-SIGNATURE header → the payment settles and the 10000-credit
      pack lands on the identity. WATCH the quota: the next call (without
      a signature) may spend the free quota again — if ~60s have passed
      since the 402, the window refilled and the response carries
      x-awall-free-remaining-credits (decision allow_free). In that case
      keep repeating the same call until a response shows
      x-awall-credits-remaining decreasing from 10000: only that one is
      the pack debit (allow_credit).
   b) Without a wallet: do not simulate a payment. Hand the
      extra.checkoutUrl ($BASE/pay/<offerId>) and the extra.chargeId to a
      human to finish the Pix test flow in a browser, and record the case
      as "not exercised — requires a human".
8. Refund — only if the pack was credited in step 7: GET
   $BASE/v1/flaky?fail=1 with the KEY forces the origin to answer 500. The
   gateway relays the 5xx, but with x-awall-cost-credits: 0 and the
   balance (x-awall-credits-remaining) untouched: the debited credits are
   refunded. Without balance, record it as not exercised.
9. Final report: one line per request — method, route, status, observed
   x-awall-* headers, inferred decision (allow_free, payment_required,
   allow_credit or refunded) and offerId when present — then the list of
   cases you could not exercise, with the reason for each.

HONESTY: report only statuses and fields you actually observed; if a
response differs from the expectation, report what came back, not the
expectation. If you lack network access, a wallet or a browser, say so —
never claim you paid or received a status you did not see.`;

export const COPY: Record<Lang, Copy> = {
  pt: {
    metaTitle: "AWall — Documentação técnica",
    nav: {
      rails: "Trilhos 402",
      architecture: "Arquitetura",
      pricing: "Preço dinâmico",
      quickstart: "Rodar local",
      consolePreview: "Prévia Console",
      playground: "Playground",
      walletTutorial: "Carteira no agente",
      playgroundCta: "Ir ao playground",
      backToDocs: "Voltar à documentação",
      home: "Página inicial",
      github: "GitHub",
      menuTitle: "Documentação",
      menuDesc: "Seções do guia técnico e o tutorial da carteira do agente.",
    },
    hero: {
      title: "402 Payment Required no lugar do 429.",
      subtitle:
        "AWall é um gateway reverse proxy que preserva a cota gratuita da sua API e cobra apenas o excedente via protocolo x402. Agentes autônomos liquidam em USDC ou XLM na Stellar com taxa patrocinada; agentes com humano no circuito pagam por Pix — tudo na mesma resposta HTTP.",
      ctaPrimary: "Explorar fluxo 402",
      ctaSecondary: "Rodar localmente",
      ctaConsole: "Abrir Console",
      ctaWalletTutorial: "Tutorial: carteira no agente",
      meta: [
        { label: "Protocolo", value: "x402 v2 · HTTP" },
        { label: "Trilho M2M", value: "Stellar USDC & XLM (7 dec)" },
        { label: "Trilho Assistido", value: "scheme pix · AbacatePay" },
        { label: "Contabilização", value: "Pacotes de créditos + Postgres" },
      ],
      terminal: {
        tabAwall: "awall-gateway (:8402)",
        tabLegacy: "rate-limit-tradicional",
        captionAwall: "Cota gratuita acabou: responde 402 com termos, liquida e entrega 200 OK.",
        captionLegacy: "Cota acabou: responde 429 e descarta um cliente disposto a pagar.",
      },
    },
    thesis: {
      kicker: "01 / A tese",
      title: "Capacidade de API como mercado, não como muro.",
      subtitle:
        "Agentes de IA iteram, varrem paginações e repetem chamadas quando o raciocínio muda. Responder 429 trava o cliente legítimo enquanto o servidor já gastou infraestrutura recusando a requisição.",
      items: [
        {
          index: "01",
          title: "Zero alteração na origin",
          body: "Roda na frente de qualquer API HTTP como reverse proxy standalone (Hono) ou em modo decisão ForwardAuth atrás de Traefik v3.2 e Envoy v1.32.",
        },
        {
          index: "02",
          title: "Pacote de créditos, não por request",
          body: "O pagamento compra 10.000 créditos no ledger Postgres. O consumo acontece off-chain por rota ou medição, evitando milhares de liquidações on-chain e viabilizando Pix.",
        },
        {
          index: "03",
          title: "Falha 5xx estorna automaticamente",
          body: "Se a API de destino responder 5xx ou timeout, os créditos debitados voltam para o bucket ou ledger na mesma hora. O cliente não paga por erro do servidor.",
        },
      ],
    },
    rails: {
      kicker: "02 / Trilhos de pagamento",
      title: "Um header PAYMENT-REQUIRED, duas jornadas de liquidação.",
      subtitle:
        "O array accepts liga uma mesma offer no banco a clientes autônomos e humanos. Qualquer um dos trilhos que liquidar credita o mesmo saldo na identidade.",
      tabM2m: "Agente autônomo · Stellar",
      tabPix: "Agente assistido · Pix",
      tabFull: "Payload 402 completo",
      m2m: {
        title: "Liquidação exact na Stellar sem token de gas",
        summary:
          "O agente lê o header PAYMENT-REQUIRED, assina apenas as auth entries da invocação Soroban (SEP-41) e repete a requisição com PAYMENT-SIGNATURE.",
        steps: [
          {
            step: "01",
            title: "Cota esgotada → 402",
            detail: "Gateway cria a offer no Postgres com preço multiplicado pelo escore de abuso e envia PAYMENT-REQUIRED em base64.",
          },
          {
            step: "02",
            title: "Assinatura das auth entries",
            detail: "O cliente (@x402/fetch + @x402/stellar) simula a transferência SAC (7 decimais) e assina só as auth entries, sem gastar sequence number.",
          },
          {
            step: "03",
            title: "Revalidação + /verify + /settle",
            detail: "O gateway revalida accepted contra a offer gravada no banco (nunca confia no cliente) e aciona o facilitator x402, que patrocina a taxa.",
          },
          {
            step: "04",
            title: "Crédito idempotente → 200 OK",
            detail: "Insere em credit_ledger com chave única tx_hash, encaminha para a origin e responde com o recibo em PAYMENT-RESPONSE.",
          },
        ],
        specs: [
          { label: "Rede", value: "stellar:testnet (pubnet via env)" },
          { label: "Decimais", value: "7 (0.50 USDC = \"5000000\")" },
          { label: "Taxa de rede", value: "areFeesSponsored: true" },
          { label: "Ativos", value: "USDC SAC + XLM nativo SAC" },
        ],
        snippetTitle: "Item exact no array accepts",
      },
      pix: {
        title: "Scheme pix especificado para x402 v2",
        summary:
          "Especificado em specs/scheme_pix.md no formato oficial do protocolo. O 402 expõe checkoutUrl e statusUrl para um humano pagar no app do banco.",
        steps: [
          {
            step: "01",
            title: "Mesma offer, cobrança BRL",
            detail: "Ao emitir a offer, o gateway registra o valor em centavos e abre a cobrança transparente na AbacatePay.",
          },
          {
            step: "02",
            title: "Checkout público (/pay/:offerId)",
            detail: "O console renderiza o QR Code direto do BR Code EMV e exibe o código copia-e-cola com fallback de clipboard.",
          },
          {
            step: "03",
            title: "Webhook é gatilho, não verdade",
            detail: "Ao receber o webhook assinado, o gateway consulta a API do provedor para confirmar status PAID antes de creditar (chave pix:<chargeId>).",
          },
          {
            step: "04",
            title: "Polling e retomada",
            detail: "O agente acompanha GET /awall/offers/:id (202 → 200) e repete a chamada original assim que o crédito cai.",
          },
        ],
        specs: [
          { label: "Scheme / Rede", value: "scheme: pix · pix:bcb" },
          { label: "Ativo / Unidade", value: "BRL em centavos (inteiro)" },
          { label: "Idempotência", value: "pix:<chargeId> (UNIQUE)" },
          { label: "Janela", value: "maxTimeoutSeconds: 900" },
        ],
        snippetTitle: "Item pix no array accepts",
      },
      full: {
        title: "Corpo e header PAYMENT-REQUIRED",
        summary:
          "O protocolo trafega em base64 no header PAYMENT-REQUIRED; o AWall repete o JSON no corpo do 402 para facilitar inspeção e clientes em depuração.",
        notes: [
          "Valores sempre em string de inteiro: 7 decimais em Stellar (\"6800000\" = 0.68 USDC) e centavos em BRL (\"394\" = R$ 3,94).",
          "O mesmo offerId amarra os 3 itens de accepts à mesma offer no Postgres.",
        ],
        snippetTitle: "402 Payment Required · body",
      },
    },
    architecture: {
      kicker: "03 / Arquitetura",
      title: "Do proxy de entrada até o ledger append-only.",
      subtitle:
        "Responsabilidades separadas em pacotes TypeScript independentes: @awall/policy, @awall/ledger, @awall/settlement e @awall/pix.",
      diagram: {
        clientsTitle: "Clientes",
        clients: ["Agente M2M (@x402/fetch)", "Agente assistido + humano", "Traefik / Envoy (ForwardAuth)"],
        gatewayTitle: "AWall Gateway (Hono · Node 24)",
        gatewaySteps: [
          "1. Identity Resolver (SHA-256 / wallet / fingerprint)",
          "2. Policy Engine (awall.yaml / rotas & custos)",
          "3. Token Bucket (memória ou Redis Lua) + credit_ledger",
          "4. Abuse Score EMA → multiplicador de preço",
          "5. Payment Orchestrator (exact + pix) & /awall/* SSE",
        ],
        backendsTitle: "Liquidação & Estado",
        backends: ["Origin API (sem alteração)", "x402 Facilitator (Stellar Soroban)", "AbacatePay (Pix) + Postgres"],
      },
      stages: [
        {
          num: "01",
          name: "Identity Resolver",
          pkg: "apps/gateway",
          desc: "Precedência fixa: hash SHA-256 da API key → carteira Stellar pagadora → assinatura de agente → fingerprint (IP + ASN + User-Agent).",
        },
        {
          num: "02",
          name: "Policy Engine",
          pkg: "@awall/policy",
          desc: "Define custo em créditos por rota, rotas isentas (free: true), cota isolada por rota, rotas medidas (metered: true) e unmatched: deny.",
        },
        {
          num: "03",
          name: "Token Bucket & Ledger",
          pkg: "@awall/policy · @awall/ledger",
          desc: "Gasta primeiro a cota gratuita (in-process ou Redis Lua entre réplicas). Sem cota, debita credit_balance junto com credit_ledger.",
        },
        {
          num: "04",
          name: "Abuse Score",
          pkg: "@awall/policy",
          desc: "Média móvel exponencial (alpha 0.35) em 4 sinais ajusta o preço até max_multiplier, preservando as primeiras 8 requisições.",
        },
        {
          num: "05",
          name: "Payment Orchestrator",
          pkg: "@awall/settlement · @awall/pix",
          desc: "Revalida accepted contra o banco, liquida exact no facilitator x402 ou reconcilia cobrança Pix via webhook + API do provedor.",
        },
        {
          num: "06",
          name: "Control Plane & Console",
          pkg: "apps/gateway · apps/console",
          desc: "Prefixo reservado /awall (nunca vai à origin) expõe SSE ao vivo, receita por ativo, auditoria de offers e edição de política.",
        },
      ],
      yamlDesc: "Política declarativa carregada no boot e atualizável pelo plano de controle.",
      guaranteesTitle: "Invariantes que não quebram",
      guarantees: [
        {
          rule: "Dinheiro nunca é float",
          detail: "Toda quantia usa bigint ou string de inteiro (7 decimais em Stellar, centavos em BRL).",
        },
        {
          rule: "Cliente não define preço",
          detail: "O objeto accepted do PAYMENT-SIGNATURE é conferido campo a campo contra a offer no Postgres.",
        },
        {
          rule: "Ledger append-only",
          detail: "Nenhum caminho altera identities.credit_balance sem gravar credit_ledger na mesma transação SQL.",
        },
        {
          rule: "Idempotência obrigatória",
          detail: "Constraint UNIQUE em tx_hash (Stellar) e pix:<chargeId> (Pix) impede crédito duplicado.",
        },
      ],
    },
    abusePricing: {
      kicker: "04 / Precificação comportamental",
      title: "Tráfego bem comportado paga barato. Abuso financia a infraestrutura.",
      subtitle:
        "Simulador conectado à mesma fórmula de packages/policy/src/price.ts sobre os parâmetros de awall.yaml (pacote de 10.000 créditos, teto 3.0×).",
      presetsLabel: "Perfis:",
      presets: [
        { id: "clean", label: "Comportado (1.00×)" },
        { id: "retry", label: "Retentativas (1.36×)" },
        { id: "scraper", label: "Scraper abusivo (3.00×)" },
      ],
      signals: {
        burst: {
          label: "Burstiness",
          desc: "Queda súbita no intervalo entre requisições frente à média móvel (ou < 80 ms).",
        },
        identical: {
          label: "Duplicate ratio",
          desc: "Repetição consecutiva do mesmo hash SHA-256 de método + caminho + query + corpo.",
        },
        errors: {
          label: "Error ratio (4xx)",
          desc: "Proporção de respostas 4xx causadas por chamadas inválidas na origin.",
        },
        cache: {
          label: "Cache-miss bypass",
          desc: "Uso explícito de Cache-Control: no-cache / no-store ou Pragma: no-cache.",
        },
      },
      tableTitle: "Cotação calculada para a próxima offer",
      formulaNote:
        "score = média dos 4 sinais; multiplier = 1 + (max_multiplier − 1) × score. Multiplicação aplicada em basis points sobre inteiros.",
      warmupNote:
        "Carência inicial: identidades novas têm samples < 8 ignorado para que esgotar a cota gratuita não eleve o preço.",
      cols: {
        rail: "Trilho",
        asset: "Ativo",
        display: "Valor legível",
        wire: "Valor exato no 402",
      },
      labels: {
        score: "Abuse score",
        multiplier: "Multiplicador",
        pack: "Pacote",
        creditsUnit: "créditos",
      },
    },
    quickstart: {
      kicker: "05 / Rodar local",
      title: "Suba o gateway e veja o 402 em menos de um minuto.",
      subtitle:
        "Sem DATABASE_URL o gateway sobe um Postgres embutido automaticamente; com Docker Compose sobe o stack completo atrás do Caddy.",
      copyLabel: "Copiar",
      copiedLabel: "Copiado",
      tabs: [
        {
          id: "dev",
          label: "Desenvolvimento",
          desc: "Gateway (:8402), origin-demo (:8787), console (:4179) e landing (:4180) em paralelo.",
          cmd: "corepack enable pnpm\npnpm install\npnpm dev",
        },
        {
          id: "curl",
          label: "Testar 402 + demo.sh",
          desc: "Consuma a cota de 100 créditos em awall.yaml ou execute o roteiro ponta a ponta.",
          cmd: 'curl -i -H "x-api-key: demo" "http://localhost:8402/v1/search?q=camera"\n\n# Fluxo completo (cota gratuita -> 402 -> offer -> estorno 5xx):\n./scripts/demo.sh',
        },
        {
          id: "docker",
          label: "Docker + Caddy",
          desc: "Postgres, origin, gateway, console e Caddy (HTTPS automático com AWALL_DOMAIN).",
          cmd: "cd deploy\nAWALL_ADMIN_TOKEN=local-token docker compose up -d --build",
        },
      ],
    },
    playground: {
      kicker: "07 / Playground público",
      title: "A tese no ar: o 429 virou um preço.",
      subtitle:
        "Deploy de demonstração pronto para avaliar, rodando a política awall.playground.yaml. A cota compartilhada é de 1 crédito por minuto: a primeira chamada de uma x-api-key nova passa de graça e a segunda já volta 402 com os termos de pagamento.",
      what: {
        title: "O que é o playground",
        body: "É o mesmo gateway do repositório publicado na frente da origin-demo, com awall.playground.yaml selecionada via AWALL_POLICY. As rotas são idênticas às da política local: o que muda é a cota, que cai de 100 para 1 crédito por minuto para o 402 aparecer já na segunda chamada.",
        notes: [
          "Cada x-api-key nova é uma identidade nova: o gateway persiste só o hash SHA-256 (idt_k_…) e zera cota e saldo.",
          "O mesmo 402 anuncia dois trilhos: exact em XLM (o agente paga sozinho) e pix (um humano conclui no checkout /pay/<offerId>) — qualquer um credita o pacote de 10.000 créditos na identidade que recebeu o 402.",
          "O trilho exact anuncia só XLM (exact_assets: [\"xlm\"]): a carteira financiada pelo friendbot paga sem trustline de USDC.",
          "Rotas fora da política respondem 404 sem chegar à origin (unmatched: deny).",
        ],
        snippetTag: "AWALL_POLICY",
      },
      routesTitle: "Rotas de demonstração e custo em créditos",
      routeCols: { route: "Rota", cost: "Custo", role: "Para que serve" },
      routes: [
        { route: "GET /v1/health", cost: "grátis", role: "Isenta por free: true na política; nunca responde 402." },
        { route: "GET /v1/search", cost: "1 crédito", role: "A rota do roteiro de avaliação: gasta a cota na primeira chamada e recebe o 402 na segunda." },
        { route: "GET /v1/items/*", cost: "2 créditos", role: "Custo por rota declarado na política." },
        { route: "GET /v1/flaky", cost: "5 créditos", role: "Responde 500 com ?fail=1: a falha da origin estorna os créditos debitados." },
        { route: "POST /v1/completions", cost: "50 créditos (metered)", role: "Reserva 50 e acerta pelo uso real — o usage.outputTokens que a origin reporta." },
        { route: "GET /v1/reports/*", cost: "20 créditos", role: "Cota própria de 100 créditos por hora, para a rota cara não comer a compartilhada." },
      ],
      wallet: {
        title: "POST /awall/playground/wallet",
        body: "Provisiona uma conta Stellar de testnet já financiada pelo friendbot, para pagar o trilho exact em XLM sem faucet manual. É autenticada pela sessão do console (ou AWALL_ADMIN_TOKEN) — a aba Carteira é o caminho mais simples e chama esta rota.",
        notes: [
          "network é sempre stellar:testnet: fora dela a rota recusa com 409 not_testnet antes de gerar qualquer chave.",
          "secret volta só nesta resposta (Cache-Control: no-store) — não vai para o banco, para o log nem para evento SSE; é chave de testnet, sem valor real.",
          "xlm é o saldo nativo confirmado no Horizon antes de a resposta sair; sem confirmação, 502 funding_unconfirmed.",
          "Limites do faucet: 5 carteiras/hora por IP, 10/dia por sessão e 100/dia UTC no gateway — o estouro devolve 429 com Retry-After.",
        ],
        snippetTag: "200 OK",
      },
      agent: {
        title: "O laço do agente autônomo",
        summary: "apps/agent-m2m é o agente de referência: chama a rota protegida em laço, liquida o trilho exact sozinho e segue consumindo o pacote. Ele não envia x-api-key, então a identidade dele é o fingerprint de rede (idt_f_…).",
        steps: [
          { step: "01", title: "200 dentro da cota", detail: "A primeira chamada responde 200 e esgota o crédito gratuito da identidade." },
          { step: "02", title: "402 + PAYMENT-REQUIRED", detail: "O gateway grava a offer no Postgres e devolve os termos em base64: exact em XLM e pix na mesma resposta." },
          { step: "03", title: "Assina e repete", detail: "O agente escolhe o rail exact com assetCode XLM, assina as auth entries Soroban e reenvia com PAYMENT-SIGNATURE." },
          { step: "04", title: "Liquida + debita", detail: "O facilitator confirma a transação (taxa patrocinada), o pacote cai uma vez sob a chave tx_hash e as chamadas seguintes debitam o saldo até ele acabar." },
        ],
        snippetTitle: "Apontar o agente ao playground",
        snippet: "export STELLAR_SECRET=\"S...\"      # a secreta exibida uma vez na aba Carteira\nexport STELLAR_PAY_ASSET=xlm      # o 402 do playground só anuncia XLM\nexport AWALL_GATEWAY_URL=\"https://awall.yield2pay.com\"\npnpm --filter @awall/agent-m2m start",
      },
      agentPrompt: {
        title: "Caminho 3 — dê este prompt a um agente seu",
        body: "Cole o bloco em qualquer agente com acesso à rede (Claude, ChatGPT, Codex ou o agente do seu editor), e deixe ele percorrer a matriz inteira: cota gratuita, 402, offer, matriz de rotas, 404 de rota fora da política, pagamento e estorno. No fim ele devolve um relatório do que observou — e do que não conseguiu exercitar. É o mesmo prompt do Caminho 3 em docs/09-guia-avaliador.md.",
        snippetTitle: "Prompt pronto para colar (pt-BR)",
        snippet: SNIPPET_AGENT_PROMPT_PT,
      },
      panels: [
        {
          index: "01",
          title: "Console do operador",
          body: "Em /login com a credencial de leitura publicada: o painel é compartilhado entre os avaliadores. Ao vivo mostra cada requisição linha a linha via SSE e o Fluxo amarra o ciclo 402 → pagamento → retentativa pelo offerId; as duas abas só exibem o que chega com a conexão aberta.",
        },
        {
          index: "02",
          title: "Guia do avaliador",
          body: "docs/09-guia-avaliador.md é a visita guiada: o caminho 1 usa só curl e navegador no trilho Pix assistido, o caminho 2 roda apps/agent-m2m na sua máquina no trilho exact.",
        },
        {
          index: "03",
          title: "settlement_pending reconcilia",
          body: "Se o facilitator não confirma a tempo, o pagamento fica pending com o tx_hash. O gateway lê o Horizon e credita o pacote quando o cliente reenvia a mesma assinatura ou consulta a offer — um XLM pago não se perde.",
        },
      ],
      callout: {
        title: "Tudo em ambiente de teste",
        body: "O trilho exact paga em XLM de testnet do friendbot, sem valor real e sem migração para pubnet; o Pix roda em Modo Teste do provedor e só o operador quita a cobrança. Nunca cole uma chave secreta de pubnet no playground.",
      },
    },
    footer: {
      summary: "Gateway reverse proxy x402 para transformar rate limit em receita atribuível.",
      meta: "Licença MIT",
      appsTitle: "Aplicações",
      apps: [
        { label: "Console do Operador", href: CONSOLE_URL },
        { label: "Repositório GitHub", href: REPO_URL },
      ],
      docsTitle: "Documentação",
      docs: [
        { label: "specs/scheme_pix.md", href: `${REPO_URL}/blob/main/specs/scheme_pix.md` },
        { label: "docs/02-arquitetura.md", href: `${REPO_URL}/blob/main/docs/02-arquitetura.md` },
        { label: "docs/03-protocolo.md", href: `${REPO_URL}/blob/main/docs/03-protocolo.md` },
        { label: "docs/08-dashboard.md", href: `${REPO_URL}/blob/main/docs/08-dashboard.md` },
      ],
    },
    walletTutorial: {
      metaTitle: "AWall — Carteira Stellar no seu agente",
      backToDocs: "Voltar à documentação técnica",
      kicker: "Tutorial prático · stellar:testnet · @x402/fetch",
      title: "Carteira Stellar no seu agente",
      lead: "Da criação da carteira de testnet em um clique no console até a assinatura de auth entries Soroban, crédito da offer, retomada com allow_credit no painel e tratamento de settlement_pending.",
      openConsoleCta: "Abrir Console (/wallet)",
      warningsTitle: "Avisos obrigatórios antes de começar",
      warnings: [
        {
          tone: "warn",
          title: "Carteira exclusiva de testnet — saldo sem valor real",
          body: "A carteira gerada no playground existe apenas em stellar:testnet e é financiada pelo Friendbot. Os XLM nela não valem nada no mundo real e não podem ser transferidos para a rede principal.",
        },
        {
          tone: "warn",
          title: "Nunca cole uma chave de pubnet no playground",
          body: "Jamais insira uma chave secreta da rede principal (stellar:pubnet) no console, em .env de teste ou em ferramentas de demonstração. Em pubnet, POST /awall/playground/wallet responde 409 not_testnet, o botão deixa de ser exibido e o aviso permanece ativo na sessão mesmo ao trocar de aba.",
        },
        {
          tone: "info",
          title: "Pix de teste é a alternativa assistida na mesma offer",
          body: "Se quiser testar sem carteira Stellar, o mesmo 402 anuncia o scheme pix (rede pix:bcb) ligado à mesma offer no Postgres. Quem paga pelo checkout (/pay/:offerId) credita exatamente a mesma identidade.",
        },
        {
          tone: "info",
          title: "Fora do playground: USDC também é aceito (7 decimais)",
          body: "O playground seleciona awall.playground.yaml via AWALL_POLICY (exact_assets: [\"xlm\"]), usando apenas XLM nativo porque o Friendbot financia XLM na hora. Para liquidar em USDC SEP-41 (sempre 7 casas decimais na Stellar: 0.50 USDC = \"5000000\"), o gateway precisa oferecer \"usdc\" em payment.exact_assets (como na política padrão local awall.yaml) e estar configurado para a rede e o contrato de ativo correspondentes; no agente de referência, STELLAR_PAY_ASSET=usdc apenas escolhe o ativo quando o gateway o anuncia.",
        },
      ],
      tocTitle: "7 etapas deste percurso",
      steps: [
        {
          num: "01",
          id: "step-1-generate-wallet",
          title: "Gerar a carteira de testnet no console do playground em um clique",
          summary:
            "O playground cria e financia uma conta Stellar de testnet pronta para pagar em XLM, sem configuração manual de chave ou faucet separado.",
          paragraphs: [
            "Entre no console do operador (/console/login em desenvolvimento, ou /login no build), acesse a aba Carteira (/wallet no bundle estático servido pelo Caddy — inclusive por acesso direto ou recarga da página pela borda quando há sessão — ou /console/wallet em dev) e clique em \"Gerar carteira de testnet\".",
            "O clique dispara POST /awall/playground/wallet no gateway. Em stellar:testnet, o gateway gera um par de chaves Ed25519, financia a conta via Friendbot, confirma o saldo XLM no Horizon da testnet e devolve a chave secreta (S...) uma única vez no corpo da resposta (com Cache-Control: no-store).",
          ],
          bullets: [
            "A chave secreta fica apenas em memória do componente e não é gravada em localStorage, sessionStorage nem URL.",
            "Se você sair ou recarregar a página, o console recupera apenas o endereço público (G...) e a última leitura de saldo — a chave secreta não reaparece.",
            "Se o Friendbot estiver indisponível a rota responde 503 funding_unavailable, e se o saldo XLM positivo ainda não estiver confirmado no Horizon responde 502 funding_unconfirmed (nunca 200 com saldo presumido).",
            "Em stellar:pubnet, a rota recusa com 409 not_testnet antes de gerar qualquer chave; o console oculta o botão de geração e preserva o aviso durante a sessão mesmo quando você troca de aba.",
          ],
        },
        {
          num: "02",
          id: "step-2-stellar-secret-env",
          title: "Guardar STELLAR_SECRET no .env (e por que ela não vai para o repositório)",
          summary:
            "Copie a chave secreta exibida uma única vez e armazene em STELLAR_SECRET dentro de um arquivo .env local.",
          paragraphs: [
            "Cole a chave copiada na etapa anterior no lugar de S... dentro de um arquivo .env local (por exemplo em apps/agent-m2m/.env para o agente de referência, ou na raiz do seu próprio agente).",
            "Por que essa chave nunca vai para o repositório: qualquer chave S... commitada no Git fica exposta permanentemente no histórico para quem clonar o projeto. Mesmo na testnet alguém pode drenar a conta e travar seus testes; em pubnet isso significa perda imediata de fundos reais.",
          ],
          bullets: [
            "O .gitignore do repositório ignora .env, .env.local e .awall-pending.json (usado na etapa 7 para guardar tentativas pendentes com permissão 0600); apenas .env.example (com segredos vazios) é versionado.",
            "O AWall nunca registra segredos em log, evento SSE, URL ou banco de dados — o ledger guarda somente endereços públicos e hashes SHA-256 de API keys.",
          ],
          blocks: [
            {
              title: ".env",
              lang: "env",
              note: "Substitua S... pela chave secreta copiada da aba Carteira.",
              code: SNIPPET_TUTORIAL_ENV,
            },
          ],
        },
        {
          num: "03",
          id: "step-3-confirm-xlm-balance",
          title: "Confirmar o saldo XLM do Friendbot e selecionar STELLAR_PAY_ASSET=xlm",
          summary:
            "Com a carteira financiada pelo Friendbot, o agente já tem XLM nativo suficiente para pagar offers do playground — sem trustline nem faucet da Circle.",
          paragraphs: [
            "Na própria aba Carteira, o console exibe o saldo XLM confirmado no Horizon da testnet (10000.0000000 XLM em uma conta recém-criada) e o link direto da conta no stellar.expert. Você também pode confirmar o saldo nativo pela linha de comando.",
            "Não há trustline de USDC nem passo manual no faucet da Circle nesse percurso: no playground (selecionado via AWALL_POLICY apontando para awall.playground.yaml, com cota compartilhada de 1 crédito e exact_assets: [\"xlm\"]), o 402 já anuncia apenas XLM nativo SAC (7 decimais) no trilho exact; no desenvolvimento local padrão (awall.yaml), o 402 anuncia o mesmo pacote de 10.000 créditos em USDC e XLM, e STELLAR_PAY_ASSET=xlm faz o agente escolher o trilho XLM financiado pelo Friendbot.",
          ],
          callout: {
            tone: "info",
            title: "USDC continua disponível fora do caminho curto",
            body: "Para liquidar em USDC de testnet (STELLAR_PAY_ASSET=usdc) contra uma política que inclua usdc em payment.exact_assets (como awall.yaml; o playground recusa USDC por fixar exact_assets: [\"xlm\"]), é preciso abrir a trustline de USDC na conta e pedir USDC de teste no faucet da Circle (protegido por reCAPTCHA).",
          },
          blocks: [
            {
              title: "Confirmar saldo XLM no Horizon",
              lang: "bash",
              note: "Substitua <PUBLIC_ADDRESS> pelo endereço G... exibido no console.",
              code: SNIPPET_TUTORIAL_HORIZON,
            },
            {
              title: "Rodar o agente de referência com STELLAR_PAY_ASSET=xlm",
              lang: "bash",
              note: "Com STELLAR_SECRET salvo em apps/agent-m2m/.env.",
              code: SNIPPET_TUTORIAL_REF_AGENT,
            },
          ],
        },
        {
          num: "04",
          id: "step-4-x402-fetch-code",
          title: "Chamar a API protegida com @x402/fetch e o signer de Stellar",
          summary:
            "Conecte createEd25519Signer e ExactStellarScheme ao x402Client com wrapFetchWithPayment para lidar automaticamente com o 402 e retentar com PAYMENT-SIGNATURE.",
          paragraphs: [
            "No seu próprio agente em TypeScript/Node 24, instale @x402/fetch e @x402/stellar (série v2 escopada; não use o pacote legado x402 sem escopo).",
            "Dois detalhes práticos fazem a chamada XLM funcionar com controle de gasto real: (1) passe um seletor para escolher scheme: \"exact\" com extra.assetCode === \"XLM\" no array accepts do 402, e (2) configure .setSpendControls({ maxAmountPerPayment: \"$2\", allowedAssets: [{ network: \"stellar:testnet\", asset: XLM_TESTNET_SAC, maxAmountPerPayment: \"150000000\" }] }). O teto em dólar (maxAmountPerPayment: \"$2\") só limita ativos padrão como USDC — usar allowedAssets: true liberaria XLM sem teto por ativo. Listar o contrato SAC de XLM com maxAmountPerPayment em unidades atômicas inteiras (7 casas decimais: \"150000000\" = 15.0000000 XLM) cobre o pacote de 5 XLM até o multiplicador máximo de 3.0× e recusa qualquer cobrança acima disso.",
            "Pré-requisito da sequência (#1 cota livre → #2 402 → #3–#6 allow_credit): essa ordem pressupõe uma identidade nova e sem saldo prévio. Uma chave x-api-key fixa compartilha cota e saldo entre execuções, então agent.ts gera uma chave nova por execução (salvo se AWALL_API_KEY for definida no ambiente) e recusa assinar nova offer enquanto existir um arquivo .awall-pending.json.",
          ],
          blocks: [
            {
              title: "Instalação dos pacotes v2",
              lang: "bash",
              code: SNIPPET_TUTORIAL_INSTALL,
            },
            {
              title: "agent.ts — executa cota livre, liquida 402 em XLM e segue com créditos",
              lang: "ts",
              note: "Trecho executado ponta a ponta contra gateway local (:8402) com awall.playground.yaml (cota livre de 1 crédito; GET /v1/search custa 1 crédito, então com identidade nova #1 usa a cota livre, #2 liquida o 402 em XLM e #3–#6 seguem em allow_credit; se houver .awall-pending.json, o script aborta antes de criar nova offer). Rode contra origin-demo (:8787), Soroban RPC testnet e x402.org/facilitator.",
              code: SNIPPET_TUTORIAL_AGENT_TS,
            },
            {
              title: "Executar o arquivo carregando o .env",
              lang: "bash",
              code: SNIPPET_TUTORIAL_RUN,
            },
          ],
        },
        {
          num: "05",
          id: "step-5-auth-entries",
          title: "O que o agente assina: as auth entries da invocação Soroban, não a transação inteira",
          summary:
            "Na Stellar (x402 exact), o cliente autoriza apenas a chamada transfer(from, to, amount) no contrato SAC; quem monta e patrocina a transação externa é o facilitator.",
          paragraphs: [
            "Quando o gateway devolve 402 Payment Required, o ExactStellarScheme simula uma única operação invokeHostFunction chamando transfer(from, to, amount) no Stellar Asset Contract (SAC) do ativo selecionado — sempre em unidades atômicas inteiras com 7 casas decimais (por exemplo, 5.0000000 XLM = \"50000000\" ou 0.5000000 USDC = \"5000000\").",
            "Em seguida, a chave STELLAR_SECRET assina apenas as auth entries (sorobanCredentialsAddress / sorobanCredentialsAddressV2) dessa invocação, com expiração em currentLedger + ceil(maxTimeoutSeconds / ~5s) — cerca de 12 ledgers para maxTimeoutSeconds: 60.",
          ],
          bullets: [
            "O agente não assina a transação externa nem consome seu sequence number.",
            "Quem atua como source_account da transação e paga a taxa de rede (extra.areFeesSponsored: true) é o facilitator x402 (https://www.x402.org/facilitator).",
            "No header PAYMENT-SIGNATURE, o campo accepted é revalidado campo a campo pelo gateway contra a offer gravada no Postgres — o valor cobrado sempre vem do banco, nunca do payload do cliente.",
          ],
        },
        {
          num: "06",
          id: "step-6-observe-flow-panel",
          title: "Ver a liquidação XLM pelo hash na testnet, o crédito da offer e a retomada com allow_credit no painel",
          summary:
            "Validar que a integração funcionou vai além de ver um HTTP 200: é preciso confirmar a liquidação on-chain, o lançamento no ledger e o débito off-chain nas chamadas seguintes.",
          paragraphs: [
            "Na resposta HTTP da chamada paga, decodifique o header PAYMENT-RESPONSE (base64 → JSON) para obter o hash transaction de 64 caracteres hexadecimais na stellar:testnet e o endereço payer. Abra https://stellar.expert/explorer/testnet/tx/<hash> para confirmar a transferência no SAC nativo de XLM e verificar que a taxa foi patrocinada pelo facilitator.",
            "No console do operador, abra a aba Fluxo (/flow no build ou /console/flow em dev, sobre o mesmo stream SSE de Ao vivo /live, conforme docs/08-dashboard.md) ANTES de rodar o agente — o SSE transmite apenas eventos ao vivo e não reenvia eventos passados — para acompanhar a correlação por requestId e offerId:",
          ],
          bullets: [
            "1. Cota livre (allow_free): as requisições iniciais dentro da cota aparecem como trilhas avulsas sem etapa de pagamento.",
            "2. Trilha por offer (402 → liquidação → retentativa): agrupada pelo mesmo offerId, a trilha liga a emissão do 402 (payment_required) à liquidação confirmada (exact ou pix, com link para o hash hex de 64 caracteres validado na Stellar ou identificador pix:<chargeId> validado no Pix) e à retentativa atendida pela origin. Recibo de outra rede, hash fora do formato ou id Pix inválido é recusado sem creditar.",
            "3. Débitos de saldo avulsos (allow_credit): as requisições seguintes da mesma identidade (sem PAYMENT-SIGNATURE) não disparam 402 nem nova transação Stellar — elas debitam o saldo agregado credit_balance (registrado em append-only no credit_ledger) e aparecem como trilhas avulsas de consumo de saldo, sem offer associada, até o pacote acabar.",
            "4. Estorno 5xx e abas de consulta: se a origin responder 5xx ou ficar inalcançável, a tentativa é marcada como estornada (refunded) e devolve os créditos sem cobrança. A aba Pagamentos (/payments) lista as offers emitidas (Offer ID, status, valores em USDC/XLM/Pix e pacote de créditos) e a aba Identidades (/identities) mostra o saldo atual, o multiplicador de abuso e o extrato do credit_ledger (a chave de idempotência UNIQUE tx_hash / pix:<chargeId> é aplicada no Postgres e o hash aparece no PAYMENT-RESPONSE e nos eventos SSE).",
          ],
        },
        {
          num: "07",
          id: "step-7-settlement-pending",
          title: "O que fazer quando a liquidação fica em settlement_pending",
          summary:
            "settlement_pending não é falha definitiva: a transação pode já estar em trânsito na rede Stellar e confirmar no ledger seguinte.",
          paragraphs: [
            "Se o facilitator responder que a submissão ainda não fechou dentro da janela síncrona de /settle, o gateway devolve 402 com errorReason: \"settlement_pending\" e envia o PAYMENT-RESPONSE carregando o hash transaction (quando disponível).",
            "Nesse caso, o gateway não credita o saldo adiantado: ele registra o pagamento como status \"pending\" no Postgres usando o tx_hash como chave de idempotência UNIQUE somente quando o recibo é da rede da offer e transaction está no formato reconciliável da rede (64 caracteres hexadecimais na Stellar), mantendo a offer pendente. Quando o recibo vem de outra rede ou sem hash reconciliável, o gateway recusa com unexpected_settle_error e não grava nenhum registro — o que não significa que nada foi debitado.",
          ],
          bullets: [
            "Pare o loop imediatamente. agent.ts grava { apiKey, offerId, transaction, paymentSignature } em .awall-pending.json (permissão 0600, listado no .gitignore) em qualquer falha depois que o PAYMENT-SIGNATURE saiu do processo: settlement_pending com ou sem hash, outro 402, 5xx, erro de rede ou um 200 sem recibo válido (PAYMENT-RESPONSE ausente, ilegível, sem success: true ou sem hash utilizável). Enquanto o arquivo existir, agent.ts recusa assinar qualquer offer nova. Nenhuma mensagem de erro imprime a assinatura, a chave de API ou a exceção bruta: só texto fixo e valores validados (offerId e hash).",
            "Ausência de hash, ou de registro pendente no banco do gateway, NÃO prova que nada foi debitado: o facilitator pode ter liquidado a transferência e a resposta ter se perdido. Por isso o arquivo é gravado mesmo sem hash e o bloqueio vale do mesmo jeito. Apagar o arquivo e rodar o agente de novo assina outra offer e pode debitar duas vezes.",
            "GET /awall/offers/:offerId apenas consulta o estado gravado no banco (e reconcilia Pix via AbacatePay) — ele não liquida Stellar. O reenvio da mesma assinatura (resend.ts, na rota protegida com a mesma x-api-key, ou POST /awall/offers/:offerId/pay, sempre com fetch puro e sem wrapFetchWithPayment) passa por /verify e depois por /settle no gateway. resend.ts só apaga o arquivo quando a resposta traz PAYMENT-RESPONSE com success: true e um hash válido; 200 sem recibo, 402, 5xx e erro de rede mantêm o arquivo.",
            "A promoção depende do facilitator: somente se ele aceitar o replay em /verify e retornar success: true em /settle com o mesmo tx_hash e a mesma offerId (offer pendente dentro do TTL de 15 minutos no Postgres e auth entries ainda válidas no ledger: currentLedger + ceil(maxTimeoutSeconds / ~5s)) o gateway executa promotePendingPayment e credita o pacote.",
            "Com o facilitator público (https://www.x402.org/facilitator), depois que a transferência já foi confirmada on-chain (ou as auth entries expiraram), o reenvio da mesma assinatura falha em /verify com invalid_exact_stellar_payload_simulation_failed: o gateway devolve 402 antes de chamar /settle e a offer segue pending no Postgres. É um defeito conhecido do gateway, fora do escopo deste tutorial.",
            "Se resend.ts não confirmar, com ou sem hash: mantenha .awall-pending.json, não assine nem pague de novo, compare o saldo XLM atual com o da etapa 3 (mesmo comando do Horizon), consulte o histórico da conta no stellar.expert e acione o operador com o offerId, o hash (se houver) e o endereço G... da carteira. Só o operador libera a saída: remova o arquivo ou pague de novo apenas depois que ele confirmar que a offer foi creditada ou que não há débito correspondente no histórico da carteira.",
            "No stream ao vivo do console, a tentativa pendente aparece como payment_refused com errorReason: \"settlement_pending\" (sem evento payment) até que o pagamento seja promovido ou reconciliado.",
          ],
          callout: {
            tone: "warn",
            title: "Resumo prático para o código do agente",
            body: "Depois de assinar, qualquer resposta que não seja sucesso confirmado (HTTP 402, 5xx, erro de rede ou 200 sem recibo válido, com ou sem hash) pode significar dinheiro debitado: agent.ts grava .awall-pending.json (0600) e bloqueia novas assinaturas, e resend.ts reenvia a mesma assinatura e só apaga o arquivo com recibo de sucesso. Se não confirmar, não pague de novo nem apague o arquivo por conta própria: confira saldo e histórico da carteira e acione o operador.",
          },
          blocks: [
            {
              title: "resend.ts — reenvia exatamente o mesmo PAYMENT-SIGNATURE sem assinar nova offer",
              lang: "ts",
              note: "Usa fetch direto (sem wrapFetchWithPayment), preserva a mesma x-api-key, valida o formato dos campos antes de montar os headers, nunca imprime assinatura, chave ou exceção bruta e só apaga .awall-pending.json com PAYMENT-RESPONSE de sucesso (success: true e hash válido).",
              code: SNIPPET_TUTORIAL_RESEND_TS,
            },
            {
              title: "Reenviar a tentativa salva em .awall-pending.json",
              lang: "bash",
              code: SNIPPET_TUTORIAL_RESEND_RUN,
            },
          ],
        },
      ],
    },
  },
  en: {
    metaTitle: "AWall — Technical documentation",
    nav: {
      rails: "402 Rails",
      architecture: "Architecture",
      pricing: "Dynamic pricing",
      quickstart: "Quickstart",
      consolePreview: "Console Preview",
      playground: "Playground",
      walletTutorial: "Agent wallet",
      playgroundCta: "Go to playground",
      backToDocs: "Back to docs",
      home: "Home",
      github: "GitHub",
      menuTitle: "Documentation",
      menuDesc: "Technical guide sections and the agent wallet tutorial.",
    },
    hero: {
      title: "402 Payment Required instead of 429.",
      subtitle:
        "AWall is a reverse proxy gateway that preserves your API's free tier and turns overage traffic into attributable revenue via x402. Autonomous agents settle in Stellar USDC or XLM with sponsored fees; human-assisted agents pay via Pix — both inside the same HTTP 402.",
      ctaPrimary: "Explore 402 flow",
      ctaSecondary: "Run locally",
      ctaConsole: "Open Console",
      ctaWalletTutorial: "Tutorial: agent wallet",
      meta: [
        { label: "Protocol", value: "x402 v2 · HTTP" },
        { label: "M2M Rail", value: "Stellar USDC & XLM (7 dec)" },
        { label: "Assisted Rail", value: "scheme pix · AbacatePay" },
        { label: "Accounting", value: "Credit packs + Postgres" },
      ],
      terminal: {
        tabAwall: "awall-gateway (:8402)",
        tabLegacy: "traditional-rate-limit",
        captionAwall: "Free quota spent: returns 402 with terms, settles, and serves 200 OK.",
        captionLegacy: "Quota spent: returns 429 and blocks a client willing to pay.",
      },
    },
    thesis: {
      kicker: "01 / Thesis",
      title: "API capacity as a market, not a wall.",
      subtitle:
        "AI agents iterate, crawl full pagination, and retry calls whenever reasoning changes. Returning 429 stalls legitimate callers after your origin has already spent resources rejecting them.",
      items: [
        {
          index: "01",
          title: "Zero changes in origin",
          body: "Runs in front of any HTTP API as a standalone reverse proxy (Hono) or in ForwardAuth decision mode behind Traefik v3.2 and Envoy v1.32.",
        },
        {
          index: "02",
          title: "Credit packs, not per-request",
          body: "Settlement buys a 10,000-credit pack in Postgres. Requests spend off-chain per route or metered usage, avoiding per-call on-chain latency and making Pix practical.",
        },
        {
          index: "03",
          title: "Automatic 5xx refund",
          body: "If the upstream origin fails with 5xx or times out, reserved credits are automatically refunded back to the bucket or ledger. Callers never pay for server errors.",
        },
      ],
    },
    rails: {
      kicker: "02 / Payment rails",
      title: "One PAYMENT-REQUIRED header, two settlement journeys.",
      subtitle:
        "The accepts array links a single Postgres offer to both autonomous wallets and human operators. Whichever rail settles credits the exact same identity balance.",
      tabM2m: "Autonomous agent · Stellar",
      tabPix: "Assisted agent · Pix",
      tabFull: "Full 402 payload",
      m2m: {
        title: "Stellar exact settlement with zero gas tokens",
        summary:
          "The agent reads PAYMENT-REQUIRED, signs only the Soroban SEP-41 auth entries, and retries with PAYMENT-SIGNATURE.",
        steps: [
          {
            step: "01",
            title: "Quota exhausted → 402",
            detail: "Gateway creates a Postgres offer scaled by the identity's abuse multiplier and sends base64 PAYMENT-REQUIRED.",
          },
          {
            step: "02",
            title: "Sign Soroban auth entries",
            detail: "Client (@x402/fetch + @x402/stellar) simulates the SAC transfer (7 decimals) and signs auth entries only — no sequence number spent.",
          },
          {
            step: "03",
            title: "Revalidate + /verify + /settle",
            detail: "Gateway checks accepted against the stored offer (never trusting client amounts) and calls the x402 facilitator, which sponsors network fees.",
          },
          {
            step: "04",
            title: "Idempotent credit → 200 OK",
            detail: "Inserts into credit_ledger with unique tx_hash, proxies to origin, and returns the settlement receipt in PAYMENT-RESPONSE.",
          },
        ],
        specs: [
          { label: "Network", value: "stellar:testnet (pubnet via env)" },
          { label: "Decimals", value: "7 (0.50 USDC = \"5000000\")" },
          { label: "Fee model", value: "areFeesSponsored: true" },
          { label: "Assets", value: "USDC SAC + native XLM SAC" },
        ],
        snippetTitle: "exact entry inside accepts",
      },
      pix: {
        title: "First-class pix scheme for x402 v2",
        summary:
          "Specified in specs/scheme_pix.md following the official protocol template. The 402 embeds checkoutUrl and statusUrl so a human can settle via banking app.",
        steps: [
          {
            step: "01",
            title: "Same offer, BRL charge",
            detail: "When minting the offer, the gateway stores the centavos price and creates a transparent Pix charge via AbacatePay.",
          },
          {
            step: "02",
            title: "Public checkout (/pay/:offerId)",
            detail: "Console renders the QR directly from the EMV BR Code alongside a copy-paste button with clipboard fallback.",
          },
          {
            step: "03",
            title: "Webhook triggers lookup",
            detail: "After verifying the webhook signature, the gateway queries the provider API to confirm PAID before crediting (key pix:<chargeId>).",
          },
          {
            step: "04",
            title: "Poll and resume",
            detail: "The agent polls GET /awall/offers/:id (202 → 200) and replays the original request as soon as credits land.",
          },
        ],
        specs: [
          { label: "Scheme / Network", value: "scheme: pix · pix:bcb" },
          { label: "Asset / Unit", value: "BRL in integer centavos" },
          { label: "Idempotency", value: "pix:<chargeId> (UNIQUE)" },
          { label: "Window", value: "maxTimeoutSeconds: 900" },
        ],
        snippetTitle: "pix entry inside accepts",
      },
      full: {
        title: "PAYMENT-REQUIRED header and body",
        summary:
          "The wire protocol rides as base64 in PAYMENT-REQUIRED; AWall mirrors the JSON in the 402 response body for inspection and debugging.",
        notes: [
          "Amounts are always integer strings: 7 decimals on Stellar (\"6800000\" = 0.68 USDC) and centavos on BRL (\"394\" = R$ 3.94).",
          "One offerId binds all 3 accepts items to the same offer row in Postgres.",
        ],
        snippetTitle: "402 Payment Required · body",
      },
    },
    architecture: {
      kicker: "03 / Architecture",
      title: "From reverse proxy edge to append-only ledger.",
      subtitle:
        "Clear package boundaries across @awall/policy, @awall/ledger, @awall/settlement, and @awall/pix.",
      diagram: {
        clientsTitle: "Clients",
        clients: ["M2M Agent (@x402/fetch)", "Assisted Agent + Human", "Traefik / Envoy (ForwardAuth)"],
        gatewayTitle: "AWall Gateway (Hono · Node 24)",
        gatewaySteps: [
          "1. Identity Resolver (SHA-256 / wallet / fingerprint)",
          "2. Policy Engine (awall.yaml / routes & weights)",
          "3. Token Bucket (memory or Redis Lua) + credit_ledger",
          "4. Abuse Score EMA → price multiplier",
          "5. Payment Orchestrator (exact + pix) & /awall/* SSE",
        ],
        backendsTitle: "Settlement & State",
        backends: ["Origin API (unmodified)", "x402 Facilitator (Stellar Soroban)", "AbacatePay (Pix) + Postgres"],
      },
      stages: [
        {
          num: "01",
          name: "Identity Resolver",
          pkg: "apps/gateway",
          desc: "Strict precedence: API key SHA-256 hash → known Stellar payer wallet → signed agent identity → IP + ASN + User-Agent fingerprint.",
        },
        {
          num: "02",
          name: "Policy Engine",
          pkg: "@awall/policy",
          desc: "Defines per-route credit cost, free: true exemptions, isolated per-route free_tier, metered routes, and unmatched: deny.",
        },
        {
          num: "03",
          name: "Token Bucket & Ledger",
          pkg: "@awall/policy · @awall/ledger",
          desc: "Consumes free quota first (in-process or atomic Redis Lua across replicas). Above quota, debits credit_balance with a credit_ledger row.",
        },
        {
          num: "04",
          name: "Abuse Score",
          pkg: "@awall/policy",
          desc: "Exponential moving average (alpha 0.35) over 4 behavioral signals adjusts price up to max_multiplier after an 8-request warmup.",
        },
        {
          num: "05",
          name: "Payment Orchestrator",
          pkg: "@awall/settlement · @awall/pix",
          desc: "Revalidates accepted against Postgres, settles exact via x402 facilitator, or confirms Pix via webhook + provider API lookup.",
        },
        {
          num: "06",
          name: "Control Plane & Console",
          pkg: "apps/gateway · apps/console",
          desc: "Reserved /awall prefix (never proxied to origin) exposes live SSE stream, per-asset revenue, offer audit, and policy management.",
        },
      ],
      yamlDesc: "Declarative policy loaded at boot and updatable through the control plane.",
      guaranteesTitle: "Hard engineering invariants",
      guarantees: [
        {
          rule: "Money is never a float",
          detail: "All amounts use bigint or integer strings (7 Stellar decimals, integer BRL centavos).",
        },
        {
          rule: "Clients never dictate price",
          detail: "The accepted field in PAYMENT-SIGNATURE is checked field by field against the Postgres offer.",
        },
        {
          rule: "Append-only ledger",
          detail: "No code path mutates identities.credit_balance without inserting a matching credit_ledger row in the same SQL transaction.",
        },
        {
          rule: "Strict idempotency",
          detail: "UNIQUE constraint on tx_hash (Stellar) and pix:<chargeId> (Pix) prevents double-crediting.",
        },
      ],
    },
    abusePricing: {
      kicker: "04 / Behavioral pricing",
      title: "Well-behaved traffic pays base rate. Abuse funds infrastructure.",
      subtitle:
        "Interactive quote using the exact basis-point math from packages/policy/src/price.ts over awall.yaml defaults (10,000-credit pack, 3.0× cap).",
      presetsLabel: "Profiles:",
      presets: [
        { id: "clean", label: "Clean (1.00×)" },
        { id: "retry", label: "Retrying (1.36×)" },
        { id: "scraper", label: "Abusive (3.00×)" },
      ],
      signals: {
        burst: {
          label: "Burstiness",
          desc: "Sharp drop in inter-request interval vs. identity EMA interval (or < 80 ms).",
        },
        identical: {
          label: "Duplicate ratio",
          desc: "Consecutive requests sharing identical method + path + query + body SHA-256 hash.",
        },
        errors: {
          label: "Error ratio (4xx)",
          desc: "Share of 4xx responses triggered by malformed client calls against origin.",
        },
        cache: {
          label: "Cache-miss bypass",
          desc: "Explicit Cache-Control: no-cache / no-store or Pragma: no-cache headers.",
        },
      },
      tableTitle: "Calculated quote for the next offer",
      formulaNote:
        "score = mean of 4 signals; multiplier = 1 + (max_multiplier − 1) × score. Applied via integer basis points.",
      warmupNote:
        "Warmup window: new identities with samples < 8 ignore abuse score so exhausting a free tier never raises price.",
      cols: {
        rail: "Rail",
        asset: "Asset",
        display: "Human display",
        wire: "Exact 402 wire amount",
      },
      labels: {
        score: "Abuse score",
        multiplier: "Multiplier",
        pack: "Pack",
        creditsUnit: "credits",
      },
    },
    quickstart: {
      kicker: "05 / Run locally",
      title: "Boot the gateway and trigger a 402 in under a minute.",
      subtitle:
        "Without DATABASE_URL the gateway starts an embedded Postgres automatically; Docker Compose runs the full stack behind Caddy.",
      copyLabel: "Copy",
      copiedLabel: "Copied",
      tabs: [
        {
          id: "dev",
          label: "Development",
          desc: "Starts gateway (:8402), origin-demo (:8787), console (:4179), and landing (:4180) in parallel.",
          cmd: "corepack enable pnpm\npnpm install\npnpm dev",
        },
        {
          id: "curl",
          label: "Trigger 402 + demo.sh",
          desc: "Spend the 100-credit free tier in awall.yaml or run the automated end-to-end verification script.",
          cmd: 'curl -i -H "x-api-key: demo" "http://localhost:8402/v1/search?q=camera"\n\n# Full E2E flow (free quota -> 402 -> offer -> 5xx refund):\n./scripts/demo.sh',
        },
        {
          id: "docker",
          label: "Docker + Caddy",
          desc: "Postgres, origin, gateway, console, and Caddy (automatic HTTPS when AWALL_DOMAIN is set).",
          cmd: "cd deploy\nAWALL_ADMIN_TOKEN=local-token docker compose up -d --build",
        },
      ],
    },
    playground: {
      kicker: "07 / Public playground",
      title: "The thesis, live: 429 became a price.",
      subtitle:
        "A ready-to-evaluate demo deployment running the awall.playground.yaml policy. The shared quota is 1 credit per minute: a fresh x-api-key's first call goes through free and the second already answers 402 with payment terms.",
      what: {
        title: "What the playground is",
        body: "The same gateway from this repository, deployed in front of origin-demo with awall.playground.yaml selected via AWALL_POLICY. Routes are identical to the local policy: what changed is the quota, down from 100 to 1 credit per minute so the 402 shows up on the second call.",
        notes: [
          "Every new x-api-key is a new identity: the gateway stores only its SHA-256 hash (idt_k_…) and starts quota and balance at zero.",
          "The same 402 advertises two rails: exact in XLM (the agent pays on its own) and pix (a human finishes at the /pay/<offerId> checkout) — either one credits the 10,000-credit pack to the identity that got the 402.",
          "The exact rail advertises XLM only (exact_assets: [\"xlm\"]): a friendbot-funded wallet pays without a USDC trustline.",
          "Routes outside the policy answer 404 without reaching the origin (unmatched: deny).",
        ],
        snippetTag: "AWALL_POLICY",
      },
      routesTitle: "Demo routes and credit cost",
      routeCols: { route: "Route", cost: "Cost", role: "What it shows" },
      routes: [
        { route: "GET /v1/health", cost: "free", role: "Exempt via free: true in the policy; never answers 402." },
        { route: "GET /v1/search", cost: "1 credit", role: "The evaluation route: the first call spends the quota, the second gets the 402." },
        { route: "GET /v1/items/*", cost: "2 credits", role: "Per-route cost declared in the policy." },
        { route: "GET /v1/flaky", cost: "5 credits", role: "Answers 500 with ?fail=1: an origin failure refunds the debited credits." },
        { route: "POST /v1/completions", cost: "50 credits (metered)", role: "Reserves 50 and settles on real usage — the usage.outputTokens the origin reports." },
        { route: "GET /v1/reports/*", cost: "20 credits", role: "Its own 100-credit/hour quota so the expensive route cannot drain the shared one." },
      ],
      wallet: {
        title: "POST /awall/playground/wallet",
        body: "Provisions a friendbot-funded Stellar testnet account so evaluators can pay the exact rail in XLM with no manual faucet. It is authenticated by the console session (or AWALL_ADMIN_TOKEN) — the console's Wallet tab is the easiest path and calls this route.",
        notes: [
          "network is always stellar:testnet: anywhere else the route refuses with 409 not_testnet before generating any key.",
          "secret returns only in this response (Cache-Control: no-store) — never to the database, logs, or SSE events; it is a testnet key with no real value.",
          "xlm is the native balance confirmed on Horizon before the route answers; without confirmation it returns 502 funding_unconfirmed.",
          "Faucet bounds: 5 wallets/hour per IP, 10/day per session, and 100/UTC day across the gateway — exceeding them returns 429 with Retry-After.",
        ],
        snippetTag: "200 OK",
      },
      agent: {
        title: "The autonomous agent loop",
        summary: "apps/agent-m2m is the reference agent: it calls the protected route in a loop, settles the exact rail by itself, and keeps spending the pack. It sends no x-api-key, so its identity is the network fingerprint (idt_f_…).",
        steps: [
          { step: "01", title: "200 inside the quota", detail: "The first call answers 200 and spends the identity's free credit." },
          { step: "02", title: "402 + PAYMENT-REQUIRED", detail: "The gateway records the offer in Postgres and returns base64 terms: exact XLM and pix in the same response." },
          { step: "03", title: "Signs and retries", detail: "The agent picks the exact rail with assetCode XLM, signs the Soroban auth entries, and resends with PAYMENT-SIGNATURE." },
          { step: "04", title: "Settles + debits", detail: "The facilitator confirms the transaction (sponsored fee), the pack lands once under the tx_hash key, and follow-up calls debit the balance until it runs out." },
        ],
        snippetTitle: "Point the agent at the playground",
        snippet: "export STELLAR_SECRET=\"S...\"      # the one-time secret from the Wallet tab\nexport STELLAR_PAY_ASSET=xlm      # the playground 402 advertises XLM only\nexport AWALL_GATEWAY_URL=\"https://awall.yield2pay.com\"\npnpm --filter @awall/agent-m2m start",
      },
      agentPrompt: {
        title: "Path 3 — hand this prompt to your own agent",
        body: "Paste the block into any network-capable agent (Claude, ChatGPT, Codex or your editor's agent), and let it walk the whole matrix: free quota, 402, offer, route costs, policy-denied 404, payment and refund. It reports back what it observed — and what it could not exercise. This is the English twin of the Caminho 3 prompt in docs/09-guia-avaliador.md.",
        snippetTitle: "Ready-to-paste prompt (en)",
        snippet: SNIPPET_AGENT_PROMPT_EN,
      },
      panels: [
        {
          index: "01",
          title: "Operator console",
          body: "At /login with the published read-only credential: the dashboard is shared across evaluators. Ao vivo streams each request over SSE and Fluxo correlates the 402 → payment → retry cycle by offerId; both tabs only show what arrives while the connection is open.",
        },
        {
          index: "02",
          title: "Evaluator guide",
          body: "docs/09-guia-avaliador.md is the guided tour: path 1 uses only curl and a browser on the assisted Pix rail, path 2 runs apps/agent-m2m on your machine over the exact rail.",
        },
        {
          index: "03",
          title: "settlement_pending reconciles",
          body: "When the facilitator cannot confirm in time, the payment stays pending with its tx_hash. The gateway reads Horizon and credits the pack when the client resends the same signature or polls the offer — a paid XLM transfer is never lost.",
        },
      ],
      callout: {
        title: "Everything runs on test environments",
        body: "The exact rail pays in friendbot testnet XLM, worthless and non-transferable to pubnet; Pix runs on the provider's Test Mode and only the operator settles the charge. Never paste a pubnet secret key into the playground.",
      },
    },
    footer: {
      summary: "x402 reverse proxy gateway turning rate limits into attributable revenue.",
      meta: "MIT License",
      appsTitle: "Applications",
      apps: [
        { label: "Operator Console", href: CONSOLE_URL },
        { label: "GitHub Repository", href: REPO_URL },
      ],
      docsTitle: "Documentation",
      docs: [
        { label: "specs/scheme_pix.md", href: `${REPO_URL}/blob/main/specs/scheme_pix.md` },
        { label: "docs/02-arquitetura.md", href: `${REPO_URL}/blob/main/docs/02-arquitetura.md` },
        { label: "docs/03-protocolo.md", href: `${REPO_URL}/blob/main/docs/03-protocolo.md` },
        { label: "docs/08-dashboard.md", href: `${REPO_URL}/blob/main/docs/08-dashboard.md` },
      ],
    },
    walletTutorial: {
      metaTitle: "AWall — Stellar wallet in your agent",
      backToDocs: "Back to technical documentation",
      kicker: "Hands-on tutorial · stellar:testnet · @x402/fetch",
      title: "Stellar wallet in your agent",
      lead: "From generating a funded testnet wallet in one click to signing Soroban auth entries, verifying offer credit and allow_credit resumption in the Flow panel, and handling settlement_pending.",
      openConsoleCta: "Open Console (/wallet)",
      warningsTitle: "Important notices before you start",
      warnings: [
        {
          tone: "warn",
          title: "Testnet-only wallet — funds have zero real value",
          body: "The playground wallet lives strictly on stellar:testnet and is funded by Friendbot. Its XLM balance has no real-world value and cannot be moved to mainnet.",
        },
        {
          tone: "warn",
          title: "Never paste a pubnet secret key into the playground",
          body: "Never enter a mainnet (stellar:pubnet) secret key in the console, a test .env file, or any demo tool. On pubnet, POST /awall/playground/wallet refuses with 409 not_testnet, the console hides the generate button, and the warning stays visible across tab switches for the session.",
        },
        {
          tone: "info",
          title: "Test Pix is the assisted alternative on the same offer",
          body: "If you prefer to test without a crypto wallet, the exact same 402 response advertises the pix scheme (network pix:bcb) bound to the same Postgres offer. Paying at /pay/:offerId credits the exact same identity.",
        },
        {
          tone: "info",
          title: "Outside the playground: USDC is also accepted (7 decimals)",
          body: "The playground selects awall.playground.yaml via AWALL_POLICY (exact_assets: [\"xlm\"]), offering native XLM only because Friendbot funds XLM in one click. To settle in SEP-41 USDC (always 7 decimal places on Stellar: 0.50 USDC = \"5000000\"), the gateway must advertise \"usdc\" in payment.exact_assets (such as under the default local policy awall.yaml) and be configured for the target network and asset contract; on the reference agent, STELLAR_PAY_ASSET=usdc only selects that rail when the gateway offers it.",
        },
      ],
      tocTitle: "7 steps in this walkthrough",
      steps: [
        {
          num: "01",
          id: "step-1-generate-wallet",
          title: "Generate a testnet wallet in the playground console in one click",
          summary:
            "The playground provisions and funds a Stellar testnet account ready to pay in XLM — no manual key generation or separate faucet step.",
          paragraphs: [
            "Sign in to the operator console (/console/login in dev, or /login in production build), open the Wallet tab (/wallet in the static bundle served by Caddy — including direct navigation or page reload through the edge while signed in — or /console/wallet in dev), and click \"Gerar carteira de testnet\".",
            "This triggers POST /awall/playground/wallet on the gateway. On stellar:testnet, the gateway generates an Ed25519 keypair, funds it via Friendbot, verifies the XLM balance on testnet Horizon, and returns the secret key (S...) once in the response body (with Cache-Control: no-store).",
          ],
          bullets: [
            "The secret key stays only in component memory and is never written to localStorage, sessionStorage, or the URL.",
            "After you leave or reload the page, the console restores only the public address (G...) and the last balance reading — the secret key never reappears.",
            "If Friendbot is unavailable the route responds with 503 funding_unavailable, and if a positive XLM balance is not yet confirmed on Horizon it responds with 502 funding_unconfirmed (never 200 with a presumed balance).",
            "On stellar:pubnet, the endpoint returns 409 not_testnet before generating any keypair; the console removes the generate button and preserves the notice across tab switches for the session.",
          ],
        },
        {
          num: "02",
          id: "step-2-stellar-secret-env",
          title: "Save STELLAR_SECRET in .env (and why it never enters the repository)",
          summary:
            "Copy the one-time secret key and store it as STELLAR_SECRET inside a local .env file.",
          paragraphs: [
            "Paste the secret copied in step 1 in place of S... inside a local .env file (for example apps/agent-m2m/.env for the reference agent, or your own agent's .env).",
            "Why it never goes into the repository: any S... key committed to Git stays exposed in history to everyone with repo access. Even on testnet someone can drain the account and break your runs; on pubnet it causes immediate loss of real funds.",
          ],
          bullets: [
            "The repository .gitignore excludes .env, .env.local, and .awall-pending.json (used in step 7 to persist pending attempts with mode 0600); only .env.example (with empty secrets) is tracked.",
            "AWall never writes secret keys to logs, SSE events, URLs, or the database — the ledger stores only public addresses and SHA-256 hashes of API keys.",
          ],
          blocks: [
            {
              title: ".env",
              lang: "env",
              note: "Replace S... with the one-time secret key copied from the Wallet tab.",
              code: SNIPPET_TUTORIAL_ENV,
            },
          ],
        },
        {
          num: "03",
          id: "step-3-confirm-xlm-balance",
          title: "Confirm the Friendbot XLM balance and select STELLAR_PAY_ASSET=xlm",
          summary:
            "Once funded by Friendbot, the wallet already holds native XLM to settle playground offers — no USDC trustline or Circle faucet required.",
          paragraphs: [
            "In the Wallet tab, the console displays the confirmed Horizon testnet XLM balance (10000.0000000 XLM on a fresh account) alongside a direct stellar.expert account link. You can also verify the native balance from the shell.",
            "There is no USDC trustline or manual Circle faucet step on this path: on the playground (selected via AWALL_POLICY pointing to awall.playground.yaml, with a 1-credit shared quota and exact_assets: [\"xlm\"]), the 402 already advertises only native XLM SAC (7 decimals) on the exact rail; in default local dev (awall.yaml), the 402 advertises the same 10,000-credit pack in both USDC and native XLM SAC, and STELLAR_PAY_ASSET=xlm tells the reference agent to pick the XLM rail funded by Friendbot.",
          ],
          callout: {
            tone: "info",
            title: "USDC remains available outside the fast path",
            body: "To settle in testnet USDC (STELLAR_PAY_ASSET=usdc) against a policy that includes usdc in payment.exact_assets (such as awall.yaml; the playground refuses USDC because exact_assets is [\"xlm\"]), the account needs a USDC trustline and manual funding from Circle's faucet (gated by reCAPTCHA).",
          },
          blocks: [
            {
              title: "Verify XLM balance on Horizon",
              lang: "bash",
              note: "Replace <PUBLIC_ADDRESS> with the G... public address shown in the console.",
              code: SNIPPET_TUTORIAL_HORIZON,
            },
            {
              title: "Run the reference agent with STELLAR_PAY_ASSET=xlm",
              lang: "bash",
              note: "With STELLAR_SECRET saved in apps/agent-m2m/.env.",
              code: SNIPPET_TUTORIAL_REF_AGENT,
            },
          ],
        },
        {
          num: "04",
          id: "step-4-x402-fetch-code",
          title: "Call the protected API with @x402/fetch and the Stellar signer",
          summary:
            "Wire createEd25519Signer and ExactStellarScheme into x402Client with wrapFetchWithPayment to handle 402 responses and retry with PAYMENT-SIGNATURE automatically.",
          paragraphs: [
            "In your own TypeScript/Node 24 agent, install @x402/fetch and @x402/stellar (the scoped v2 packages; do not use the unscoped legacy x402 package).",
            "Two practical details make XLM settlement work with an actual spending limit: (1) register a selector that picks scheme: \"exact\" with extra.assetCode === \"XLM\" from the 402 accepts array, and (2) configure .setSpendControls({ maxAmountPerPayment: \"$2\", allowedAssets: [{ network: \"stellar:testnet\", asset: XLM_TESTNET_SAC, maxAmountPerPayment: \"150000000\" }] }). The USD cap (maxAmountPerPayment: \"$2\") only caps recognized default assets such as USDC — passing allowedAssets: true would allow XLM uncapped. Listing the XLM SAC contract with an integer atomic maxAmountPerPayment (7 decimals: \"150000000\" = 15.0000000 XLM) covers the 5 XLM pack up to the 3.0× abuse multiplier and rejects any higher amount.",
            "Prerequisite for the sequence (#1 free quota → #2 402 → #3–#6 allow_credit): this order assumes a fresh identity with zero prior balance. A fixed x-api-key shares quota and balance across runs, so agent.ts generates a fresh key per execution (unless AWALL_API_KEY is set in the environment) and refuses to sign a new offer while .awall-pending.json exists.",
          ],
          blocks: [
            {
              title: "Install the v2 packages",
              lang: "bash",
              code: SNIPPET_TUTORIAL_INSTALL,
            },
            {
              title: "agent.ts — spends free quota, settles 402 in XLM, and continues on credits",
              lang: "ts",
              note: "Executed end-to-end against local gateway (:8402) with awall.playground.yaml (1-credit free tier; GET /v1/search costs 1 credit, so with a fresh identity #1 spends the free quota, #2 settles 402 in XLM, and #3–#6 continue on allow_credit; if .awall-pending.json exists, the script aborts before creating a new offer). Run against origin-demo (:8787), testnet Soroban RPC, and x402.org/facilitator.",
              code: SNIPPET_TUTORIAL_AGENT_TS,
            },
            {
              title: "Run the agent script with .env loaded",
              lang: "bash",
              code: SNIPPET_TUTORIAL_RUN,
            },
          ],
        },
        {
          num: "05",
          id: "step-5-auth-entries",
          title: "What the agent signs: Soroban invocation auth entries, not the whole transaction",
          summary:
            "On Stellar (x402 exact), the client authorizes only the SAC transfer(from, to, amount) call; the facilitator builds and sponsors the outer transaction.",
          paragraphs: [
            "After receiving 402 Payment Required, ExactStellarScheme simulates a single invokeHostFunction operation calling transfer(from, to, amount) on the chosen asset's Stellar Asset Contract (SAC) — always in integer atomic units with 7 decimals (e.g., 5.0000000 XLM = \"50000000\" or 0.5000000 USDC = \"5000000\").",
            "STELLAR_SECRET then signs only the auth entries (sorobanCredentialsAddress / sorobanCredentialsAddressV2) for that invocation, expiring at currentLedger + ceil(maxTimeoutSeconds / ~5s) — roughly 12 ledgers when maxTimeoutSeconds is 60.",
          ],
          bullets: [
            "The agent does not sign the outer transaction envelope and does not spend its account sequence number.",
            "The x402 facilitator (https://www.x402.org/facilitator) acts as the transaction source_account and pays network fees (extra.areFeesSponsored: true).",
            "In PAYMENT-SIGNATURE, the gateway revalidates every field of accepted against the stored Postgres offer — the amount charged always comes from the database, never from the client payload.",
          ],
        },
        {
          num: "06",
          id: "step-6-observe-flow-panel",
          title: "Verify the XLM settlement hash on testnet, offer credit, and allow_credit resumption in the Flow panel",
          summary:
            "Confirming a working integration means more than seeing HTTP 200: check the on-chain hash, the offer credit, and off-chain allow_credit debits on subsequent calls.",
          paragraphs: [
            "On the paid response, base64-decode PAYMENT-RESPONSE to read the 64-character hex transaction hash on stellar:testnet and the payer address. Open https://stellar.expert/explorer/testnet/tx/<hash> to confirm the native XLM SAC transfer and verify that fees were sponsored by the facilitator.",
            "In the operator console, open the Flow tab (/flow in production build, or /console/flow in dev, fed by the same live SSE stream as Live /live per docs/08-dashboard.md) BEFORE running the agent — SSE streams live events only and does not replay past events — to inspect the lifecycle correlated by requestId and offerId:",
          ],
          bullets: [
            "1. Free tier (allow_free): initial requests within the free quota appear as standalone trails without a payment stage.",
            "2. Offer trail (402 → settlement → retry): grouped by offerId, the trail connects the issued 402 (payment_required) to the confirmed settlement (exact or pix, linking to the validated 64-char hex hash on Stellar or validated pix:<chargeId> on Pix) and the origin-served retry. Any receipt from another network, malformed hash, or out-of-format Pix id is refused without crediting.",
            "3. Standalone balance debits (allow_credit): follow-up requests from the same identity (without PAYMENT-SIGNATURE) do not trigger a new 402 or Stellar transaction — they debit the aggregate credit_balance (backed by append-only credit_ledger entries) and appear as standalone balance-debit trails with no bound offer until the pack runs out.",
            "4. 5xx refunds & ledger views: if origin returns 5xx or is unreachable, the attempt is marked refunded and returns the reserved credits without charge. The Payments tab (/payments) lists issued offers (Offer ID, status, USDC/XLM/Pix prices, and pack credits) and the Identities tab (/identities) shows current balance, abuse multiplier, and credit_ledger delta entries (the UNIQUE tx_hash / pix:<chargeId> idempotency key is enforced in Postgres and the hash appears in PAYMENT-RESPONSE and live SSE events).",
          ],
        },
        {
          num: "07",
          id: "step-7-settlement-pending",
          title: "What to do when settlement returns settlement_pending",
          summary:
            "settlement_pending is non-terminal: the transaction may already be broadcast on Stellar and confirm in an upcoming ledger.",
          paragraphs: [
            "If the facilitator cannot confirm finality inside the synchronous /settle window, the gateway returns 402 with errorReason: \"settlement_pending\" and includes PAYMENT-RESPONSE carrying the transaction hash (when provided).",
            "The gateway does not grant credits prematurely: it records the payment row with status \"pending\" in Postgres keyed by tx_hash only when the receipt matches the offer's network and transaction matches that network's reconcilable hash format (64 hex characters on Stellar), keeping the offer open. When the receipt comes from another network or carries no reconcilable hash, the gateway refuses with unexpected_settle_error and stores no row — which does not mean nothing was debited.",
          ],
          bullets: [
            "Stop the loop immediately. agent.ts saves { apiKey, offerId, transaction, paymentSignature } to .awall-pending.json (mode 0600, ignored by .gitignore) on any failure after the PAYMENT-SIGNATURE left the process: settlement_pending with or without a hash, any other 402, a 5xx, a network error, or a 200 without a valid receipt (PAYMENT-RESPONSE missing, undecodable, without success: true, or without a usable hash). While the file exists, agent.ts refuses to sign any new offer. No error message prints the signature, the API key, or the raw exception: only fixed text and validated values (offerId and hash).",
            "A missing hash, or a missing pending row in the gateway database, does NOT prove nothing was debited: the facilitator may have settled the transfer while the response was lost. That is why the file is saved even without a hash and the block applies just the same. Deleting the file and running the agent again signs another offer and can debit twice.",
            "GET /awall/offers/:offerId only reads the stored offer state (and reconciles Pix via AbacatePay) — it does not settle Stellar. Resending the same signature (resend.ts to the protected route with the same x-api-key, or POST /awall/offers/:offerId/pay, always with raw fetch and no wrapFetchWithPayment) runs /verify and then /settle on the gateway. resend.ts deletes the file only when the response carries a PAYMENT-RESPONSE with success: true and a valid hash; a 200 without a receipt, a 402, a 5xx, or a network error keeps the file.",
            "Promotion depends on the facilitator: only if it accepts the replay in /verify and returns success: true in /settle with the same tx_hash and offerId (offer still pending within its 15-minute TTL in Postgres and auth entries not yet expired on-chain: currentLedger + ceil(maxTimeoutSeconds / ~5s)) does the gateway execute promotePendingPayment and grant the credit pack.",
            "With the public facilitator (https://www.x402.org/facilitator), once the transfer is already confirmed on-chain (or the auth entries have expired), resending the same signature fails in /verify with invalid_exact_stellar_payload_simulation_failed: the gateway returns 402 before calling /settle, and the offer stays pending in Postgres. This is a known gateway defect, out of scope for this tutorial.",
            "If resend.ts does not confirm, with or without a hash: keep .awall-pending.json, do not sign or pay again, compare the current XLM balance with the one from step 3 (same Horizon command), check the account history on stellar.expert, and contact the operator with the offerId, the hash (if any), and the wallet's G... address. Only the operator clears the way out: delete the file or pay again only after the operator confirms the offer was credited or that the wallet history shows no matching debit.",
            "In the console live stream, the pending attempt appears as payment_refused with errorReason: \"settlement_pending\" (no payment event emitted) until it is promoted or reconciled.",
          ],
          callout: {
            tone: "warn",
            title: "Practical rule for your agent loop",
            body: "Once you have signed, any response other than a confirmed success (HTTP 402, 5xx, network error, or a 200 without a valid receipt, with or without a hash) may mean money was debited: agent.ts saves .awall-pending.json (0600) and blocks new signatures, and resend.ts resends the same signature and deletes the file only on a success receipt. If it does not confirm, do not pay again or delete the file on your own: check the wallet balance and history and contact the operator.",
          },
          blocks: [
            {
              title: "resend.ts — resends the exact same PAYMENT-SIGNATURE without signing a new offer",
              lang: "ts",
              note: "Uses raw fetch (never wrapFetchWithPayment), reuses the stored x-api-key, validates every field's format before building headers, never prints the signature, the key, or a raw exception, and deletes .awall-pending.json only on a success PAYMENT-RESPONSE (success: true and a valid hash).",
              code: SNIPPET_TUTORIAL_RESEND_TS,
            },
            {
              title: "Resend the attempt saved in .awall-pending.json",
              lang: "bash",
              code: SNIPPET_TUTORIAL_RESEND_RUN,
            },
          ],
        },
      ],
    },
  },
};

export const SNIPPET_EXACT_STELLAR = `{
  "scheme": "exact",
  "network": "stellar:testnet",
  "amount": "6800000",
  "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "payTo": "GBHEGW3KWOY2OFH767EDALFGCUTBOEVBDQMCKU4APMDLQNBW5QV3W3KO",
  "maxTimeoutSeconds": 60,
  "extra": {
    "areFeesSponsored": true,
    "packCredits": 10000,
    "offerId": "ofr_01JDX7...",
    "assetCode": "USDC"
  }
}`;

export const SNIPPET_PIX = `{
  "scheme": "pix",
  "network": "pix:bcb",
  "amount": "394",
  "asset": "BRL",
  "payTo": "merchant",
  "maxTimeoutSeconds": 900,
  "extra": {
    "assetTransferMethod": "pixCharge",
    "paymentFlow": "upfront",
    "chargeId": "ofr_01JDX7...",
    "checkoutUrl": "https://awall.demo/pay/ofr_01JDX7...",
    "statusUrl": "https://api.awall.demo/awall/offers/ofr_01JDX7...",
    "packCredits": 10000,
    "offerId": "ofr_01JDX7..."
  }
}`;

export const SAMPLE_402_JSON = `{
  "x402Version": 2,
  "error": "Free quota exhausted. Pay to continue.",
  "accepts": [
    {
      "scheme": "exact",
      "network": "stellar:testnet",
      "amount": "6800000",
      "asset": "CBIELTK6...MXQDAMA",
      "extra": { "assetCode": "USDC", "areFeesSponsored": true, "offerId": "ofr_01JDX7..." }
    },
    {
      "scheme": "exact",
      "network": "stellar:testnet",
      "amount": "68000000",
      "asset": "CDLZFC3S...HHGCYSC",
      "extra": { "assetCode": "XLM", "areFeesSponsored": true, "offerId": "ofr_01JDX7..." }
    },
    {
      "scheme": "pix",
      "network": "pix:bcb",
      "amount": "394",
      "asset": "BRL",
      "payTo": "merchant",
      "extra": { "checkoutUrl": "https://awall.demo/pay/ofr_01JDX7...", "offerId": "ofr_01JDX7..." }
    }
  ]
}`;

export const SAMPLE_AWALL_YAML = `origin: http://localhost:8787

defaults:
  unmatched: deny
  credits: 1

free_tier:
  window_seconds: 60
  credits: 100
  burst: 30

pricing:
  pack_credits: 10000
  price_usdc: "0.50"
  price_xlm: "5.00"
  price_brl_cents: 290
  max_multiplier: 3.0

routes:
  - match: "GET /v1/health"
    free: true
  - match: "GET /v1/search"
    credits: 1
  - match: "POST /v1/completions"
    credits: 50
    metered: true
  - match: "GET /v1/reports/*"
    credits: 20
    free_tier:
      window_seconds: 3600
      credits: 100`;

export function initialLang(): Lang {
  if (typeof window === "undefined") return "pt";
  try {
    const saved = window.localStorage.getItem("awall_landing_lang");
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // Ignore storage access failures in restricted browsing contexts.
  }
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "pt";
}
