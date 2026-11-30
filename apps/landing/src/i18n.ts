export type Lang = "pt" | "en";

export const REPO_URL = "https://github.com/veetin/awall-x402";
export const CONSOLE_URL =
  typeof import.meta.env.VITE_CONSOLE_URL === "string" && import.meta.env.VITE_CONSOLE_URL.length > 0
    ? import.meta.env.VITE_CONSOLE_URL
    : "http://localhost:4179";

export type Copy = {
  metaTitle: string;
  nav: {
    top: string;
    rails: string;
    architecture: string;
    pricing: string;
    quickstart: string;
    consolePreview: string;
    playground: string;
    playgroundCta: string;
    backToDocs: string;
    home: string;
    github: string;
    menuTitle: string;
    menuDesc: string;
    menuOpen: string;
    menuClose: string;
  };
  hero: {
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    ctaConsole: string;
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
};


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
- Carteira, ANTES de qualquer request: gere a sua com uma chamada
  pública — POST $BASE/awall/playground/wallet → a resposta traz o
  address G…, o secret S… (uma única vez: guarde) e o saldo XLM já
  confirmado. Se responder 429 rate_limited (caps do faucet), peça ao
  usuário para gerar a carteira no painel ($BASE/wallet, aba Carteira) e
  lhe entregar a S…. Não tente financiar carteira por conta própria.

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
   extra.checkoutUrl, extra.chargeId e extra.expiresAt). O Pix não está
   ativo no playground: o chargeId vem como local_<offerId> e sem
   extra.brCode, então essa entrada não pode ser paga. Anote o offerId
   (ofr_…) e o checkoutUrl. Atenção: cada 402 cria uma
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
   b) Sem carteira: não simule pagamento. O Pix não está ativo no
      playground, então não há trilho para um humano concluir: registre
      o pagamento como "não exercitado — sem carteira; Pix inativo no
      playground".
8. Cobrança metered real — só se o pacote foi creditado no passo 7:
   chame POST $BASE/v1/completions com a KEY duas vezes, com prompts de
   tamanhos bem diferentes — um curto (ex.: {"prompt":"oi"}) e um longo
   (300+ caracteres). Esperado 200 nas duas, com decisão allow_credit: o
   gateway reserva 50 créditos antes e, depois da resposta, cobra o uso
   real que a origin reporta em usage.outputTokens no corpo, estornando ou
   debitando a diferença. Confira em cada uma que x-awall-cost-credits é
   igual a usage.outputTokens (não um 50 fixo) e que
   x-awall-credits-remaining caiu exatamente esse valor em relação à
   resposta anterior; o prompt curto deve custar menos de 50 e o longo,
   mais. Sem saldo, registre como não exercitado.
9. Estorno — só se o pacote foi creditado no passo 7: GET
   $BASE/v1/flaky?fail=1 com a KEY força a origin a responder 500. O
   gateway repassa o 5xx, mas com x-awall-cost-credits: 0 e o saldo
   (x-awall-credits-remaining) intacto: os créditos debitados foram
   estornados. Sem saldo, registre como não exercitado.
10. Relatório final: uma linha por requisição — método, rota, status,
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
- Wallet, BEFORE any request: mint your own with a public call —
  POST $BASE/awall/playground/wallet → the response carries the G…
  address, the S… secret (shown once: store it) and the confirmed XLM
  balance. If it answers 429 rate_limited (faucet caps), ask the user to
  generate the wallet in the panel ($BASE/wallet, Carteira tab) and hand
  you the S…. Do not try to fund a wallet yourself.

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
   (network pix:bcb, with extra.checkoutUrl, extra.chargeId and
   extra.expiresAt). Pix is not active in the playground: the chargeId
   comes as local_<offerId> with no extra.brCode, so that entry cannot be
   paid. Record the offerId (ofr_…) and the checkoutUrl.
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
   b) Without a wallet: do not simulate a payment. Pix is not active in
      the playground, so there is no rail for a human to finish: record
      the payment as "not exercised — no wallet; Pix inactive in the
      playground".
8. Real metered billing — only if the pack was credited in step 7: call
   POST $BASE/v1/completions with the KEY twice, with prompts of very
   different lengths — a short one (e.g. {"prompt":"hi"}) and a long one
   (300+ characters). Expect 200 on both, with decision allow_credit: the
   gateway reserves 50 credits up front and, after the response, charges
   the real usage the origin reports in usage.outputTokens in the body,
   refunding or debiting the difference. Check on each that
   x-awall-cost-credits equals usage.outputTokens (not a fixed 50) and
   that x-awall-credits-remaining dropped by exactly that amount from the
   previous response; the short prompt should cost less than 50 and the
   long one more. Without balance, record it as not exercised.
9. Refund — only if the pack was credited in step 7: GET
   $BASE/v1/flaky?fail=1 with the KEY forces the origin to answer 500. The
   gateway relays the 5xx, but with x-awall-cost-credits: 0 and the
   balance (x-awall-credits-remaining) untouched: the debited credits are
   refunded. Without balance, record it as not exercised.
10. Final report: one line per request — method, route, status, observed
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
      top: "Início",
      rails: "Trilhos 402",
      architecture: "Arquitetura",
      pricing: "Preço dinâmico",
      quickstart: "Rodar local",
      consolePreview: "Prévia Console",
      playground: "Playground",
      playgroundCta: "Ir ao playground",
      backToDocs: "Voltar à documentação",
      home: "Página inicial",
      github: "GitHub",
      menuTitle: "Documentação",
      menuDesc: "Seções do guia técnico e playground",
      menuOpen: "Abrir menu",
      menuClose: "Fechar menu",
    },
    hero: {
      title: "402 Payment Required no lugar do 429.",
      subtitle:
        "AWall é um gateway reverse proxy que preserva a cota gratuita da sua API e cobra apenas o excedente via protocolo x402. Agentes autônomos liquidam em USDC ou XLM na Stellar com taxa patrocinada; pessoas no circuito pagam por Pix ou cripto, no checkout — tudo na mesma resposta HTTP.",
      ctaPrimary: "Explorar fluxo 402",
      ctaSecondary: "Rodar localmente",
      ctaConsole: "Abrir Console",
      meta: [
        { label: "Protocolo", value: "x402 · HTTP" },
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
        title: "Scheme pix especificado para x402",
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
          "O mesmo 402 anuncia dois trilhos: exact em XLM (o agente paga sozinho) e pix (um humano conclui no checkout /pay/<offerId>) — qualquer um credita o pacote de 10.000 créditos na identidade que recebeu o 402. No playground o Pix não está ativo: só o exact pode ser pago.",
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
        body: "Provisiona uma conta Stellar de testnet já financiada pelo friendbot, para pagar o trilho exact em XLM sem faucet manual. Endpoint público: o agente se autoprovisiona com uma chamada, sem sessão nem token — a aba Carteira do console é o caminho visual para quem prefere clicar.",
        notes: [
          "network é sempre stellar:testnet: fora dela a rota recusa com 409 not_testnet antes de gerar qualquer chave.",
          "secret volta só nesta resposta (Cache-Control: no-store) — não vai para o banco, para o log nem para evento SSE; é chave de testnet, sem valor real.",
          "xlm é o saldo nativo confirmado no Horizon antes de a resposta sair; sem confirmação, 502 funding_unconfirmed.",
          "Limites do faucet: 20 carteiras/hora por IP, 30/dia por sessão do console, 50/dia para todas as chamadas anônimas juntas e 200/dia UTC no gateway — o estouro devolve 429 com Retry-After.",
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
        snippet: "# a carteira de testnet é uma chamada pública — o secret S… só volta nela:\ncurl -s -X POST https://awall.yield2pay.com/awall/playground/wallet\nexport STELLAR_SECRET=\"S...\"      # o secret da resposta acima\nexport STELLAR_PAY_ASSET=xlm      # o 402 do playground só anuncia XLM\nexport AWALL_GATEWAY_URL=\"https://awall.yield2pay.com\"\npnpm --filter @awall/agent-m2m start",
      },
      agentPrompt: {
        title: "Caminho 3 — dê este prompt a um agente seu",
        body: "Cole o bloco em qualquer agente com acesso à rede (Claude, ChatGPT, Codex ou o agente do seu editor), e deixe ele percorrer a matriz inteira: cota gratuita, 402, offer, matriz de rotas, 404 de rota fora da política, pagamento e estorno. No fim ele devolve um relatório do que observou — e do que não conseguiu exercitar. O prompt é uma sugestão: use como base, adapte ao que quer testar ou escreva um próprio. É o mesmo prompt do Caminho 3 em docs/09-guia-avaliador.md.",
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
          body: "docs/09-guia-avaliador.md é a visita guiada: o caminho 1 usa só curl e navegador para ver a cota, o 402 e os termos, o caminho 2 roda apps/agent-m2m na sua máquina e paga no trilho exact.",
        },
        {
          index: "03",
          title: "settlement_pending reconcilia",
          body: "Se o facilitator não confirma a tempo, o pagamento fica pending com o tx_hash. O gateway lê o Horizon e credita o pacote quando o cliente reenvia a mesma assinatura ou consulta a offer — um XLM pago não se perde.",
        },
      ],
      callout: {
        title: "Tudo em ambiente de teste",
        body: "O trilho exact paga em XLM de testnet do friendbot, sem valor real e sem migração para pubnet; o Pix não está ativo no playground: a entrada pix ainda aparece no 402, mas sem QR Code e sem como ser paga. Nunca cole uma chave secreta de pubnet no playground.",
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
  },
  en: {
    metaTitle: "AWall — Technical documentation",
    nav: {
      top: "Top",
      rails: "402 Rails",
      architecture: "Architecture",
      pricing: "Dynamic pricing",
      quickstart: "Quickstart",
      consolePreview: "Console Preview",
      playground: "Playground",
      playgroundCta: "Go to playground",
      backToDocs: "Back to docs",
      home: "Home",
      github: "GitHub",
      menuTitle: "Documentation",
      menuDesc: "Technical guide sections and playground",
      menuOpen: "Open menu",
      menuClose: "Close menu",
    },
    hero: {
      title: "402 Payment Required instead of 429.",
      subtitle:
        "AWall is a reverse proxy gateway that preserves your API's free tier and turns overage traffic into attributable revenue via x402. Autonomous agents settle in Stellar USDC or XLM with sponsored fees; humans in the loop pay via Pix or crypto at the checkout — both inside the same HTTP 402.",
      ctaPrimary: "Explore 402 flow",
      ctaSecondary: "Run locally",
      ctaConsole: "Open Console",
      meta: [
        { label: "Protocol", value: "x402 · HTTP" },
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
        title: "First-class pix scheme for x402",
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
          "The same 402 advertises two rails: exact in XLM (the agent pays on its own) and pix (a human finishes at the /pay/<offerId> checkout) — either one credits the 10,000-credit pack to the identity that got the 402. In the playground Pix is not active: only exact can be paid.",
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
        body: "Provisions a friendbot-funded Stellar testnet account to pay the exact rail in XLM with no manual faucet. Public endpoint: an agent self-provisions with one call, no session or token — the console's Wallet tab is the visual path for humans.",
        notes: [
          "network is always stellar:testnet: anywhere else the route refuses with 409 not_testnet before generating any key.",
          "secret returns only in this response (Cache-Control: no-store) — never to the database, logs, or SSE events; it is a testnet key with no real value.",
          "xlm is the native balance confirmed on Horizon before the route answers; without confirmation it returns 502 funding_unconfirmed.",
          "Faucet bounds: 20 wallets/hour per IP, 30/day per console session, 50/day for all anonymous calls together, and 200/UTC day across the gateway — exceeding them returns 429 with Retry-After.",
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
        snippet: "# the testnet wallet is one public call — the S… secret only returns there:\ncurl -s -X POST https://awall.yield2pay.com/awall/playground/wallet\nexport STELLAR_SECRET=\"S...\"      # the secret from the response above\nexport STELLAR_PAY_ASSET=xlm      # the playground 402 advertises XLM only\nexport AWALL_GATEWAY_URL=\"https://awall.yield2pay.com\"\npnpm --filter @awall/agent-m2m start",
      },
      agentPrompt: {
        title: "Path 3 — hand this prompt to your own agent",
        body: "Paste the block into any network-capable agent (Claude, ChatGPT, Codex or your editor's agent), and let it walk the whole matrix: free quota, 402, offer, route costs, policy-denied 404, payment and refund. It reports back what it observed — and what it could not exercise. The prompt is a suggestion: use it as a starting point, adapt it to what you want to test, or write your own. This is the English twin of the Caminho 3 prompt in docs/09-guia-avaliador.md.",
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
          body: "docs/09-guia-avaliador.md is the guided tour: path 1 uses only curl and a browser to see the quota, the 402 and the terms, path 2 runs apps/agent-m2m on your machine and pays over the exact rail.",
        },
        {
          index: "03",
          title: "settlement_pending reconciles",
          body: "When the facilitator cannot confirm in time, the payment stays pending with its tx_hash. The gateway reads Horizon and credits the pack when the client resends the same signature or polls the offer — a paid XLM transfer is never lost.",
        },
      ],
      callout: {
        title: "Everything runs on test environments",
        body: "The exact rail pays in friendbot testnet XLM, worthless and non-transferable to pubnet; Pix is not active in the playground: the pix entry still shows up in the 402, but with no QR code and no way to pay it. Never paste a pubnet secret key into the playground.",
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
    // `awall_lang` is shared with the console; `awall_landing_lang` is the key
    // this app wrote before the rename, read once as fallback.
    const saved =
      window.localStorage.getItem("awall_lang") ??
      window.localStorage.getItem("awall_landing_lang");
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // Ignore storage access failures in restricted browsing contexts.
  }
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "pt";
}
