export type Lang = "pt" | "en";

/** Shared with apps/landing so one PT/EN choice holds across `/`, `/documentacao/` and the console. */
export const STORAGE_KEY = "awall_lang";

/** Key the landing page used before the shared `awall_lang`; read once as fallback. */
const LEGACY_STORAGE_KEY = "awall_landing_lang";

type OfferStatusKey =
  | "waiting_payment"
  | "pending_settlement"
  | "refused"
  | "paid"
  | "completed"
  | "refunded";

export type Copy = {
  lang: Lang;
  locale: string;
  common: {
    loading: string;
    previous: string;
    next: string;
    copied: string;
    copyManually: string;
    pageOf: (page: number, total: number) => string;
    langAria: string;
    requestFailed: string;
    gatewayDown: string;
    filterIdentityPlaceholder: string;
    filterIdentityAria: string;
  };
  login: {
    demoLede: string;
    demoButton: string;
    operatorLede: string;
    username: string;
    password: string;
    submit: string;
    busy: string;
    badCredentials: string;
  };
  shell: {
    brandAria: string;
    navAria: string;
    railsAria: string;
    stellarRail: string;
    pixRail: string;
    sseLive: string;
    sseReconnecting: string;
    readOnly: string;
    sessionOf: (username: string) => string;
    signOut: string;
    menuOpen: string;
    menuClose: string;
  };
  tabs: Record<
    | "live"
    | "flow"
    | "requests"
    | "revenue"
    | "identities"
    | "payments"
    | "policy"
    | "wallet"
    | "health"
    | "tutorial",
    string
  >;
  live: {
    title: string;
    lede: string;
    howTo: string;
    filterDecisionAria: string;
    allDecisions: string;
    empty: string;
    colWhen: string;
    colIdentity: string;
    colRoute: string;
    colDecision: string;
    colCredits: string;
    colStatus: string;
    colLatency: string;
    paymentPill: (rail: string) => string;
    streamDropped: string;
    streamOpenFailed: string;
  };
  scene: {
    rail: string;
    names: [string, string, string];
    subs: [string, string, string];
  };
  tutorial: {
    title: string;
    lede: string;
    featuredTitle: string;
    featuredBody: string;
    featuredPoints: [string, string, string];
    featuredCta: string;
    screensTitle: string;
    screens: { title: string; body: string }[];
    promptTitle: string;
    promptBody: string;
    promptSnippetTitle: string;
    copyPrompt: string;
  };
  onboarding: {
    title: string;
    body: string;
    go: string;
    dismiss: string;
  };
  flow: {
    title: string;
    ledePre: string;
    ledeMid: string;
    ledePost: string;
    filterStatusAria: string;
    statusAll: string;
    statusWaiting: string;
    statusPaid: string;
    statusFree: string;
    statusCredit: string;
    statusRefused: string;
    statusRefunded: string;
    clear: string;
    empty: string;
    statusLabels: Record<OfferStatusKey, string>;
    stepAttempt: string;
    stepRefused: string;
    stepOrigin: string;
    stepRefund: string;
    stepBalance: string;
    stepFree: string;
    noOffer: string;
    creditsCharged: (credits: number) => string;
    creditsShort: (credits: number) => string;
    originUnreachable: string;
    offerCreated: string;
    offerReferenced: string;
    historyLimited: string;
    omittedBefore: (count: number) => string;
    settlementPending: string;
    settlement: string;
    waitingPayment: string;
    creditsAdded: (credits: number) => string;
    paymentFallback: string;
    refundStep: string;
    retryServed: string;
  };
  requests: {
    title: string;
    lede: string;
    loading: string;
    empty: string;
    colHour: string;
    colIdentity: string;
    colRoute: string;
    colRequests: string;
    colCredits: string;
    colPaid: string;
  };
  revenue: {
    title: string;
    lede: string;
    loading: string;
    cardRecovered: string;
    cardVolume: string;
    cardCredits: string;
    cardUsdc: string;
    cardNative: string;
    cardPix: string;
    cardInfra: string;
    abuseAvg: string;
  };
  identities: {
    title: string;
    lede: string;
    loading: string;
    empty: string;
    colId: string;
    colKind: string;
    colBalance: string;
    colAbuse: string;
    colMultiplier: string;
    colSeen: string;
    rowsRange: (from: number, to: number) => string;
  };
  identityDetail: {
    back: string;
    titlePrefix: string;
    loading: string;
    cardBalance: string;
    creditsUnit: string;
    cardMultiplier: string;
    cardKind: string;
    ledgerEmpty: string;
    colWhen: string;
    colReason: string;
    colDelta: string;
    entriesRange: (from: number, to: number) => string;
    next: string;
  };
  payments: {
    title: string;
    lede: string;
    loading: string;
    empty: string;
    colOfferId: string;
    colStatus: string;
    colUsdc: string;
    colNative: string;
    colPix: string;
    colPack: string;
  };
  policy: {
    title: string;
    ledePre: string;
    ledePost: string;
    loading: string;
    editorAria: string;
    readOnlyBanner: string;
    review: string;
    diffTitle: string;
    diffHint: string;
    diffCurrent: string;
    diffNew: string;
    confirm: string;
    cancel: string;
    rejected: (status: number) => string;
    applied: (version: string) => string;
    historyTitle: string;
    historyEmpty: string;
    colVersion: string;
    colAppliedBy: string;
    colDate: string;
    cardOrigin: string;
    cardFreeTier: string;
    freeTierValue: (credits: number, seconds: number) => string;
    burst: (burst: number) => string;
    cardPack: string;
    creditsUnit: string;
    cardUsdc: string;
    cardXlm: string;
    cardPix: string;
    cardMultiplier: string;
    multiplierHint: string;
    cardUnmatched: string;
    unmatched: { deny: string; free: string; charge: (credits: number) => string };
    cardAssets: string;
    routesTitle: string;
    colRoute: string;
    colCost: string;
    colKind: string;
    colQuota: string;
    kindFree: string;
    kindMetered: string;
    kindCharged: string;
    quotaShared: string;
    editTitle: string;
  };
  wallet: {
    title: string;
    pillOffTestnet: string;
    pillTestnet: string;
    lede: string;
    generating: string;
    generateNew: string;
    generate: string;
    createFailed: string;
    secretAria: string;
    secretPill: string;
    hideSecret: string;
    warnPre: string;
    warnStrong1: string;
    warnMid: string;
    warnStrong2: string;
    warnPost: string;
    copySecret: string;
    hintPre: string;
    hintMid: string;
    hintPost: string;
    recovered: string;
    balanceConfirmed: string;
    confirmedAt: (when: string) => string;
    balanceLastRead: string;
    balanceLoading: string;
    balanceSavedAt: (when: string) => string;
    networkCard: string;
    networkHint: string;
    balanceErrorTitle: string;
    checkAgain: string;
    checking: string;
    addressLabel: string;
    copyAddress: string;
    expertLink: string;
    forget: string;
    emptyPre: string;
    emptyStrong: string;
    emptyPost: string;
    errors: {
      notTestnet: string;
      fundingUnavailable: string;
      fundingUnconfirmed: string;
      rateLimited: (wait: string | null) => string;
      unauthorized: string;
      networkError: string;
      unexpected: (status: string) => string;
      balanceNotFound: string;
      balanceRateLimited: string;
      balanceHorizonError: (status: string) => string;
      balanceNetworkError: string;
    };
  };
  health: {
    title: string;
    lede: string;
    loading: string;
    cardDecision: string;
    decisionHint: (probe: string, kind: string) => string;
    cardDatabase: string;
    cardRoutes: string;
    routesHint: string;
    checksTitle: string;
    colCheck: string;
    colStatus: string;
    colDetail: string;
    checkFacilitator: string;
    checkDatabase: string;
    checkPix: string;
    checkPayTo: string;
    latency: (ms: number) => string;
    errorCode: (code: string) => string;
    status: Record<string, string>;
  };
  checkout: {
    loading: string;
    commFailed: string;
    paidTitle: string;
    paidDetail: (credits: string) => string;
    expired: string;
    stellarRail: (asset: string) => string;
    autonomous: string;
    packPrefix: string;
    creditsWord: string;
    payPrefix: string;
    hintOneOf: (count: number) => string;
    hintIn: (asset: string) => string;
    hintWallet: string;
    stellarPending: string;
    colAsset: string;
    colAmount: string;
    colContract: string;
    copyTerms: string;
    payWithWallet: string;
    signaturePre: string;
    signaturePost: string;
    sending: string;
    sendSigned: string;
    accepted: string;
    payError: string;
    genericError: (status: number) => string;
    pixRail: string;
    humanInLoop: string;
    pixPending: string;
    amountLabel: string;
    offerNotFound: string;
    gatewayLine: (url: string) => string;
    qrFailed: string;
    qrGenerating: string;
    qrAlt: string;
    copyPix: string;
  };
};

export const COPY: Record<Lang, Copy> = {
  pt: {
    lang: "pt",
    locale: "pt-BR",
    common: {
      loading: "Carregando…",
      previous: "Anteriores",
      next: "Próximas",
      copied: "Copiado!",
      copyManually: "Copie à mão",
      pageOf: (page, total) => `Página ${page} de ${total}`,
      langAria: "Idioma",
      requestFailed: "falha",
      gatewayDown: "Não consegui falar com o gateway. Confira se ele está no ar.",
      filterIdentityPlaceholder: "Filtrar por identidade…",
      filterIdentityAria: "Filtrar identidade",
    },
    login: {
      demoLede: "Demonstração pública. Um clique e você está dentro.",
      demoButton: "Entrar na demonstração",
      operatorLede: "Console do operador. Entre com usuário e senha.",
      username: "Usuário",
      password: "Senha",
      submit: "Entrar",
      busy: "Entrando…",
      badCredentials: "Usuário ou senha incorretos.",
    },
    shell: {
      brandAria: "AWall, ao vivo",
      menuOpen: "Abrir menu",
      menuClose: "Fechar menu",
      navAria: "Seções do console",
      railsAria: "Trilhos de pagamento",
      stellarRail: "STELLAR",
      pixRail: "PIX RAIL",
      sseLive: "SSE AO VIVO",
      sseReconnecting: "SSE RECONECTANDO",
      readOnly: "CONTROLE SOMENTE LEITURA",
      sessionOf: (username) => `Sessão de ${username}`,
      signOut: "Sair",
    },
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
      tutorial: "Tutorial",
    },
    live: {
      title: "Ao vivo",
      lede: "Veja de forma interativa o seu agente usando uma API com o gateway aplicado.",
      howTo: "Como funciona?",
      filterDecisionAria: "Filtrar decisão",
      allDecisions: "Todas as decisões",
      empty:
        "Nenhuma requisição recebida ainda. Faça uma chamada no gateway utilizando o seu agente.",
      colWhen: "Quando",
      colIdentity: "Identidade",
      colRoute: "Rota",
      colDecision: "Decisão",
      colCredits: "Créditos",
      colStatus: "Status",
      colLatency: "Latência",
      paymentPill: (rail) => `pagamento ${rail}`,
      streamDropped: "A conexão ao vivo caiu. Reconectando…",
      streamOpenFailed: "Não consegui abrir o fluxo. Confira se o gateway está no ar.",
    },
    scene: {
      rail: "exact · Stellar",
      names: ["CLIENTE", "AWALL", "ORIGIN"],
      subs: ["agente / app", "gateway x402", "sua API"],
    },
    tutorial: {
      title: "Como funciona o playground",
      lede: "Um tour pelo console: o que cada tela mostra e onde acompanhar as requisições do seu agente em tempo real.",
      featuredTitle: "Ao vivo — onde o seu agente aparece",
      featuredBody:
        "É a tela para deixar aberta durante o teste. Assim que o seu agente chamar o gateway, cada requisição aparece aqui em tempo real pelo stream SSE: a partícula atravessa a cena CLIENTE → AWALL → ORIGIN e a linha entra na tabela no momento em que o pacote chega à parede — a decisão aparece junto com a animação, nunca antes.",
      featuredPoints: [
        "A decisão de cada requisição vem no selo: allow_free (cota livre), payment_required (o 402), allow_credit (saldo pago) ou refunded (estorno).",
        "Pagamentos sobem pela cena no trilho exact (Stellar) e entram na tabela com o selo do trilho.",
        "Filtre por identidade ou por decisão; a tabela pagina de 10 em 10 linhas.",
      ],
      featuredCta: "Abrir o Ao vivo",
      screensTitle: "As outras telas",
      screens: [
        {
          title: "Fluxo",
          body: "O ciclo 402 → pagamento → retentativa desenhado por offerId, alimentado pelo mesmo stream do Ao vivo.",
        },
        {
          title: "Requisições",
          body: "Agregado histórico por identidade, rota e hora: quem consumiu o quê.",
        },
        {
          title: "Receita",
          body: "Requisições recuperadas, volume por ativo e custo de infraestrutura das últimas 24 horas.",
        },
        {
          title: "Identidades",
          body: "Saldo de créditos, escore de abuso e multiplicador por cliente; o detalhe mostra o extrato do ledger.",
        },
        {
          title: "Pagamentos",
          body: "Auditoria de offers e liquidações: status, trilho, valor e chave de idempotência.",
        },
        {
          title: "Política",
          body: "A política em vigor — rotas, custos, cotas e preço do pacote — e a edição versionada.",
        },
        {
          title: "Carteira",
          body: "Gera uma carteira Stellar de testnet financiada pelo Friendbot para o seu agente pagar em XLM.",
        },
        {
          title: "Saúde",
          body: "Checagens do facilitator, do banco e do provedor Pix em tempo real.",
        },
      ],
      promptTitle: "Dê este prompt a um agente",
      promptBody:
        "Cole o bloco em qualquer agente com acesso à rede e ele percorre o playground inteiro: cota gratuita, 402, matriz de rotas, pagamento e estorno. É o mesmo prompt do Caminho 3 da documentação do playground.",
      promptSnippetTitle: "Prompt pronto para colar",
      copyPrompt: "Copiar prompt",
    },
    onboarding: {
      title: "Primeira vez no playground?",
      body: "Um tour rápido mostra o que cada tela faz — e onde as requisições do seu agente aparecem em tempo real. Você pode reabrir depois pelo item Tutorial no menu lateral.",
      go: "Ver o tutorial",
      dismiss: "Explorar sozinho",
    },
    flow: {
      title: "Fluxo",
      ledePre: "Ciclo de vida ao vivo de cada requisição: tentativa por ",
      ledeMid: ", oferta e liquidação unidas por ",
      ledePost: ", e resposta final.",
      filterStatusAria: "Filtrar estado do fluxo",
      statusAll: "Todos os fluxos",
      statusWaiting: "402 aguardando pagamento",
      statusPaid: "Liquidados / atendidos",
      statusFree: "Cota livre",
      statusCredit: "Saldo da identidade",
      statusRefused: "Recusados / pendentes",
      statusRefunded: "Estornados (5xx)",
      clear: "Limpar",
      empty:
        "Nenhum fluxo observado ainda. Dispare requisições pelo gateway para acompanhar a trilha ao vivo.",
      statusLabels: {
        waiting_payment: "402 · aguardando",
        pending_settlement: "settlement_pending",
        refused: "payment_refused",
        paid: "liquidado",
        completed: "atendido",
        refunded: "estornado",
      },
      stepAttempt: "Tentativa",
      stepRefused: "Pagamento recusado",
      stepOrigin: "Origin",
      stepRefund: "Estorno",
      stepBalance: "Saldo da identidade",
      stepFree: "Cota livre",
      noOffer: "Sem offer atribuída",
      creditsCharged: (credits) => `${credits} cr cobrados`,
      creditsShort: (credits) => `${credits} cr`,
      originUnreachable: "Origin inalcançável",
      offerCreated: "402 Offer criada",
      offerReferenced: "Offer referenciada",
      historyLimited: "Histórico limitado",
      omittedBefore: (count) => `+${count} anteriores`,
      settlementPending: "Liquidação pendente",
      settlement: "Liquidação",
      waitingPayment: "Aguardando pagamento",
      creditsAdded: (credits) => `+${credits} créditos`,
      paymentFallback: "pagamento",
      refundStep: "Origin 5xx → Estorno",
      retryServed: "Retentativa atendida",
    },
    requests: {
      title: "Requisições",
      lede: "Agregado histórico por identidade, rota e hora. Métricas de consumo do gateway.",
      loading: "Carregando telemetria…",
      empty: "Nenhum agregado nesta janela.",
      colHour: "Hora",
      colIdentity: "Identidade",
      colRoute: "Rota",
      colRequests: "Pedidos",
      colCredits: "Créditos",
      colPaid: "Pagos",
    },
    revenue: {
      title: "Receita & Telemetria",
      lede: "Últimas 24 horas. Requisição recuperada é a que teria sido 429 e foi atendida após liquidação x402.",
      loading: "Calculando métricas financeiras…",
      cardRecovered: "Requisições Recuperadas",
      cardVolume: "Volume Total",
      cardCredits: "Créditos Consumidos",
      cardUsdc: "USDC liquidado (Stellar)",
      cardNative: "Moeda nativa liquidada (Stellar)",
      cardPix: "Pix Liquidado (BRL)",
      cardInfra: "Infraestrutura Estimada",
      abuseAvg: "Multiplicador médio de abuso de tráfego:",
    },
    identities: {
      title: "Identidades",
      lede: "Saldos de créditos, índices de abuso e multiplicador de preço por cliente.",
      loading: "Consultando identidades…",
      empty: "Ninguém passou pelo gateway ainda.",
      colId: "Id",
      colKind: "Tipo",
      colBalance: "Saldo de Créditos",
      colAbuse: "Escore de Abuso",
      colMultiplier: "Multiplicador",
      colSeen: "Visto em",
      rowsRange: (from, to) => `Linhas ${from}–${to}`,
    },
    identityDetail: {
      back: "← Voltar para lista de identidades",
      titlePrefix: "Identidade:",
      loading: "Carregando detalhes do cliente…",
      cardBalance: "Saldo Atual",
      creditsUnit: "créditos",
      cardMultiplier: "Multiplicador de Abuso",
      cardKind: "Tipo de Credencial",
      ledgerEmpty: "Extrato do ledger vazio.",
      colWhen: "Quando",
      colReason: "Motivo do Lançamento",
      colDelta: "Delta de Créditos",
      entriesRange: (from, to) => `Lançamentos ${from}–${to}`,
      next: "Próximos",
    },
    payments: {
      title: "Pagamentos & Offers",
      lede: "Todo crédito concedido no gateway possui liquidação e idempotência auditável.",
      loading: "Consultando liquidações…",
      empty: "Nenhuma offer emitida ainda.",
      colOfferId: "Offer ID",
      colStatus: "Status",
      colUsdc: "USDC (Stellar)",
      colNative: "Moeda nativa (Stellar)",
      colPix: "Pix (BRL)",
      colPack: "Pacote de Créditos",
    },
    policy: {
      title: "Política do Gateway",
      ledePre: "Origem atual: ",
      ledePost: ". As alterações são dinâmicas sem reinicialização.",
      loading: "Carregando política…",
      editorAria: "Política em JSON",
      readOnlyBanner:
        "Plano de controle em modo somente leitura (AWALL_READONLY_CONTROL).",
      review: "Revisar Alteração",
      diffTitle: "Comparativo de Alterações (Diff)",
      diffHint:
        "Confira a política anterior à esquerda e a nova proposta à direita antes de cometer.",
      diffCurrent: "POLÍTICA ATUAL",
      diffNew: "NOVA VERSÃO",
      confirm: "Confirmar e Aplicar",
      cancel: "Cancelar",
      rejected: (status) =>
        `Recusado (${status}). O schema da política não aceitou a configuração JSON.`,
      applied: (version) => `Política aplicada com sucesso. Versão ${version}.`,
      historyTitle: "Histórico de Versões",
      historyEmpty: "Nenhuma versão gravada. O arquivo YAML inicial ainda é a fonte ativa.",
      cardOrigin: "Origin",
      cardFreeTier: "Cota gratuita",
      freeTierValue: (credits, seconds) => `${credits} ${credits === 1 ? "crédito" : "créditos"} / ${seconds}s`,
      burst: (burst) => `burst de ${burst}`,
      cardPack: "Pacote",
      creditsUnit: "créditos por pagamento",
      cardUsdc: "Preço USDC",
      cardXlm: "Preço XLM",
      cardPix: "Preço Pix",
      cardMultiplier: "Multiplicador máx.",
      multiplierHint: "teto do preço por abuso",
      cardUnmatched: "Rota não listada",
      unmatched: {
        deny: "404, nunca chega à origin",
        free: "passa sem cobrar",
        charge: (credits) => `cobra ${credits} créditos`,
      },
      cardAssets: "Ativos no exact",
      routesTitle: "Rotas",
      colRoute: "Rota",
      colCost: "Créditos",
      colKind: "Cobrança",
      colQuota: "Cota",
      kindFree: "gratuita",
      kindMetered: "medida",
      kindCharged: "cobrada",
      quotaShared: "compartilhada",
      editTitle: "Editar política (JSON)",
      colVersion: "Versão",
      colAppliedBy: "Aplicado por",
      colDate: "Data",
    },
    wallet: {
      title: "Carteira de testnet",
      pillOffTestnet: "FORA DA TESTNET",
      pillTestnet: "STELLAR TESTNET · XLM",
      lede: "Gere uma carteira Stellar de testnet já financiada pelo Friendbot para testar pagamentos em XLM no agente M2M contra o playground.",
      generating: "Gerando e financiando na testnet…",
      generateNew: "Gerar nova carteira de testnet",
      generate: "Gerar carteira de testnet",
      createFailed: "Não foi possível gerar a carteira.",
      secretAria: "Chave secreta exibida uma única vez",
      secretPill: "EXIBIDA UMA ÚNICA VEZ · SOMENTE TESTNET",
      hideSecret: "Ocultar chave",
      warnPre: "Copie e guarde esta chave secreta agora. Ela ",
      warnStrong1: "não será mostrada novamente",
      warnMid: " depois que você sair ou recarregar esta página, e serve ",
      warnStrong2: "apenas para a testnet Stellar",
      warnPost: " (nunca envie fundos reais).",
      copySecret: "Copiar chave secreta",
      hintPre: "Use o valor copiado em ",
      hintMid: " ao executar o ",
      hintPost: " para liquidar pagamentos em XLM na testnet.",
      recovered:
        "Endereço público recuperado neste navegador. A chave secreta é exibida apenas uma vez na criação e não reaparece após recarregar.",
      balanceConfirmed: "Saldo XLM confirmado",
      confirmedAt: (when) => `Confirmado na rede · ${when}`,
      balanceLastRead: "Saldo XLM · Última leitura",
      balanceLoading: "Consultando saldo atual no Horizon da testnet…",
      balanceSavedAt: (when) => `Última leitura salva em ${when}`,
      networkCard: "Rede",
      networkHint: "Conta pronta para pagar em XLM no playground.",
      balanceErrorTitle: "Falha ao consultar saldo no Horizon",
      checkAgain: "Consultar saldo novamente",
      checking: "Consultando saldo…",
      addressLabel: "Endereço público da carteira",
      copyAddress: "Copiar endereço público",
      expertLink: "Ver conta no stellar.expert ↗",
      forget: "Limpar endereço salvo",
      emptyPre: "Nenhuma carteira gerada neste navegador ainda. Clique em ",
      emptyStrong: "Gerar carteira de testnet",
      emptyPost: " para criar e financiar uma conta XLM.",
      errors: {
        notTestnet:
          "O gateway não está operando em stellar:testnet. A geração automática de carteira de playground fica desativada fora da testnet.",
        fundingUnavailable:
          "O Friendbot da testnet Stellar não conseguiu financiar a carteira no momento (serviço indisponível ou sobrecarregado). Aguarde alguns segundos e clique em \"Gerar carteira de testnet\" para tentar novamente.",
        fundingUnconfirmed:
          "A conta foi enviada ao Friendbot, mas o saldo XLM ainda não foi confirmado na rede Stellar testnet. Aguarde alguns segundos e clique em \"Gerar carteira de testnet\" para tentar novamente.",
        rateLimited: (wait) =>
          wait !== null
            ? `Limite de geração de carteiras do playground atingido. Aguarde ${wait} e tente novamente.`
            : "Limite de geração de carteiras do playground atingido. Aguarde alguns minutos e tente novamente.",
        unauthorized:
          "Sua sessão no console expirou. Recarregue a página para entrar novamente e tente gerar a carteira.",
        networkError:
          "Não foi possível falar com o gateway para gerar a carteira. Confira se o gateway está no ar e tente novamente.",
        unexpected: (status) =>
          `O gateway retornou uma resposta inesperada (HTTP ${status}) ao tentar financiar a carteira. Aguarde alguns instantes e tente novamente.`,
        balanceNotFound:
          "Conta ainda não localizada no Horizon da testnet Stellar (404). Se ela acabou de ser criada ou a testnet foi reiniciada, aguarde alguns segundos e clique em \"Consultar saldo novamente\".",
        balanceRateLimited:
          "O Horizon da testnet Stellar limitou temporariamente as consultas (429). Aguarde alguns segundos e clique em \"Consultar saldo novamente\".",
        balanceHorizonError: (status) =>
          `O Horizon da testnet Stellar respondeu com erro (HTTP ${status}) ao consultar o saldo. Aguarde alguns segundos e clique em "Consultar saldo novamente".`,
        balanceNetworkError:
          "Não foi possível consultar o saldo atual no Horizon da testnet Stellar. Verifique a conexão e clique em \"Consultar saldo novamente\".",
      },
    },
    health: {
      title: "Diagnóstico de Saúde",
      lede: "Facilitator x402, provedores Pix e conectividade de recebimento em tempo real.",
      loading: "Executando verificações no gateway…",
      cardDecision: "Decisão do gateway",
      decisionHint: (probe, kind) => `${probe} → ${kind}`,
      cardDatabase: "Banco de dados",
      cardRoutes: "Rotas",
      routesHint: "na política vigente",
      checksTitle: "Checagens",
      colCheck: "Checagem",
      colStatus: "Status",
      colDetail: "Detalhe",
      checkFacilitator: "Facilitator x402",
      checkDatabase: "Postgres",
      checkPix: "Provedor Pix",
      checkPayTo: "Conta de recebimento",
      latency: (ms) => `${ms} ms`,
      errorCode: (code) => `código ${code}`,
      status: {
        ok: "ok",
        configured: "configurado",
        not_configured: "não configurado",
        missing: "ausente",
        unreachable: "inacessível",
        unsupported: "sem suporte",
        error: "erro",
      },
    },
    checkout: {
      loading: "Consultando liquidação no gateway…",
      commFailed: "Não consegui estabelecer comunicação com o gateway.",
      paidTitle: "Pagamento Confirmado!",
      paidDetail: (credits) =>
        `${credits} créditos creditados com sucesso. O agente autônomo já pode retomar a requisição.`,
      expired:
        "Essa cobrança expirou. Por favor, reenvie a chamada para obter uma nova oferta x402.",
      stellarRail: (asset) => (asset ? `Trilho Stellar (${asset})` : "Trilho Stellar"),
      autonomous: "AUTÔNOMO",
      packPrefix: "Pacote de ",
      creditsWord: "créditos",
      payPrefix: ". Pague diretamente com a carteira ",
      hintOneOf: (count) => `em um dos ${count} ativos`,
      hintIn: (asset) => `em ${asset}`,
      hintWallet: "com a carteira",
      stellarPending: "Termos Stellar ainda não sincronizados.",
      colAsset: "Ativo",
      colAmount: "Valor",
      colContract: "Contrato",
      copyTerms: "Copiar termos Stellar para carteira",
      payWithWallet: "Pagar com a Carteira",
      signaturePre: "Assine os termos acima na sua carteira Stellar e cole aqui o header",
      signaturePost: ":",
      sending: "Enviando assinatura…",
      sendSigned: "Enviar Pagamento Assinado",
      accepted: "✓ Pagamento aceito pelo gateway. Atualizando status…",
      payError: "Não consegui falar com o gateway.",
      genericError: (status) => `erro ${status}`,
      pixRail: "Pix Rail (Instantâneo BR)",
      humanInLoop: "HUMANO NO CIRCUITO",
      pixPending: "O código Pix aparecerá aqui assim que gerado pelo provedor.",
      amountLabel: "Valor:",
      offerNotFound: "Offer desconhecida ou não encontrada.",
      gatewayLine: (url) => `GATEWAY: ${url}`,
      qrFailed: "Não consegui desenhar o QR. Use o código Pix abaixo.",
      qrGenerating: "Gerando QR Code Pix…",
      qrAlt: "QR Code do Pix",
      copyPix: "Copiar Código Pix (Copia e Cola)",
    },
  },
  en: {
    lang: "en",
    locale: "en-US",
    common: {
      loading: "Loading…",
      previous: "Previous",
      next: "Next",
      copied: "Copied!",
      copyManually: "Copy by hand",
      pageOf: (page, total) => `Page ${page} of ${total}`,
      langAria: "Language",
      requestFailed: "request failed",
      gatewayDown: "Could not reach the gateway. Check that it is up.",
      filterIdentityPlaceholder: "Filter by identity…",
      filterIdentityAria: "Filter identity",
    },
    login: {
      demoLede: "Public demo. One click and you are in.",
      demoButton: "Enter the demo",
      operatorLede: "Operator console. Sign in with username and password.",
      username: "Username",
      password: "Password",
      submit: "Sign in",
      busy: "Signing in…",
      badCredentials: "Incorrect username or password.",
    },
    shell: {
      brandAria: "AWall, live",
      menuOpen: "Open menu",
      menuClose: "Close menu",
      navAria: "Console sections",
      railsAria: "Payment rails",
      stellarRail: "STELLAR",
      pixRail: "PIX RAIL",
      sseLive: "SSE LIVE",
      sseReconnecting: "SSE RECONNECTING",
      readOnly: "READ-ONLY CONTROL",
      sessionOf: (username) => `Signed in as ${username}`,
      signOut: "Sign out",
    },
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
      tutorial: "Tutorial",
    },
    live: {
      title: "Live",
      lede: "See your agent using an API with the gateway applied, live.",
      howTo: "How does it work?",
      filterDecisionAria: "Filter decision",
      allDecisions: "All decisions",
      empty:
        "No requests received yet. Make a call to the gateway using your agent.",
      colWhen: "When",
      colIdentity: "Identity",
      colRoute: "Route",
      colDecision: "Decision",
      colCredits: "Credits",
      colStatus: "Status",
      colLatency: "Latency",
      paymentPill: (rail) => `payment ${rail}`,
      streamDropped: "The live connection dropped. Reconnecting…",
      streamOpenFailed: "Could not open the stream. Check that the gateway is up.",
    },
    scene: {
      rail: "exact · Stellar",
      names: ["CLIENT", "AWALL", "ORIGIN"],
      subs: ["agent / app", "x402 gateway", "your API"],
    },
    tutorial: {
      title: "How the playground works",
      lede: "A tour of the console: what each screen shows and where to watch your agent's requests in real time.",
      featuredTitle: "Live — where your agent shows up",
      featuredBody:
        "This is the screen to keep open while you test. As soon as your agent calls the gateway, every request appears here in real time over the SSE stream: the particle crosses the CLIENT → AWALL → ORIGIN scene and the row lands in the table the moment the packet reaches the wall — the decision shows with the animation, never before it.",
      featuredPoints: [
        "Each request's decision comes on the pill: allow_free (free quota), payment_required (the 402), allow_credit (paid balance) or refunded (refund).",
        "Payments ride up the scene on the exact rail (Stellar) and land in the table with the rail pill.",
        "Filter by identity or decision; the table paginates 10 rows at a time.",
      ],
      featuredCta: "Open Live",
      screensTitle: "The other screens",
      screens: [
        {
          title: "Flow",
          body: "The 402 → payment → retry cycle drawn per offerId, fed by the same stream as Live.",
        },
        {
          title: "Requests",
          body: "Historical rollup by identity, route and hour: who consumed what.",
        },
        {
          title: "Revenue",
          body: "Recovered requests, volume per asset and infrastructure cost over the last 24 hours.",
        },
        {
          title: "Identities",
          body: "Credit balance, abuse score and multiplier per client; the detail shows the ledger statement.",
        },
        {
          title: "Payments",
          body: "Audit of offers and settlements: status, rail, amount and idempotency key.",
        },
        {
          title: "Policy",
          body: "The policy in force — routes, costs, quotas and pack price — and the versioned editor.",
        },
        {
          title: "Wallet",
          body: "Generates a Friendbot-funded Stellar testnet wallet so your agent can pay in XLM.",
        },
        {
          title: "Health",
          body: "Live checks of the facilitator, the database and the Pix provider.",
        },
      ],
      promptTitle: "Give this prompt to an agent",
      promptBody:
        "Paste the block into any agent with network access and it walks the whole playground: free quota, 402, the route matrix, payment and refund. It is the same prompt as Path 3 in the playground documentation.",
      promptSnippetTitle: "Ready-to-paste prompt",
      copyPrompt: "Copy prompt",
    },
    onboarding: {
      title: "First time on the playground?",
      body: "A quick tour shows what each screen does — and where your agent's requests appear in real time. You can reopen it later from the Tutorial item in the side menu.",
      go: "Take the tour",
      dismiss: "Explore on my own",
    },
    flow: {
      title: "Flow",
      ledePre: "Live lifecycle of every request: attempt by ",
      ledeMid: ", offer and settlement joined by ",
      ledePost: ", and the final response.",
      filterStatusAria: "Filter flow state",
      statusAll: "All flows",
      statusWaiting: "402 awaiting payment",
      statusPaid: "Settled / served",
      statusFree: "Free quota",
      statusCredit: "Identity balance",
      statusRefused: "Refused / pending",
      statusRefunded: "Refunded (5xx)",
      clear: "Clear",
      empty:
        "No flows observed yet. Send requests through the gateway to watch the live trail.",
      statusLabels: {
        waiting_payment: "402 · waiting",
        pending_settlement: "settlement_pending",
        refused: "payment_refused",
        paid: "settled",
        completed: "served",
        refunded: "refunded",
      },
      stepAttempt: "Attempt",
      stepRefused: "Payment refused",
      stepOrigin: "Origin",
      stepRefund: "Refund",
      stepBalance: "Identity balance",
      stepFree: "Free quota",
      noOffer: "No offer assigned",
      creditsCharged: (credits) => `${credits} cr charged`,
      creditsShort: (credits) => `${credits} cr`,
      originUnreachable: "Origin unreachable",
      offerCreated: "402 offer created",
      offerReferenced: "Offer referenced",
      historyLimited: "History capped",
      omittedBefore: (count) => `+${count} earlier`,
      settlementPending: "Settlement pending",
      settlement: "Settlement",
      waitingPayment: "Waiting for payment",
      creditsAdded: (credits) => `+${credits} credits`,
      paymentFallback: "payment",
      refundStep: "Origin 5xx → Refund",
      retryServed: "Retry served",
    },
    requests: {
      title: "Requests",
      lede: "Historical rollup by identity, route and hour. Gateway consumption metrics.",
      loading: "Loading telemetry…",
      empty: "No rollups in this window.",
      colHour: "Hour",
      colIdentity: "Identity",
      colRoute: "Route",
      colRequests: "Requests",
      colCredits: "Credits",
      colPaid: "Paid",
    },
    revenue: {
      title: "Revenue & Telemetry",
      lede: "Last 24 hours. A recovered request is one that would have been a 429 and was served after x402 settlement.",
      loading: "Crunching financial metrics…",
      cardRecovered: "Recovered Requests",
      cardVolume: "Total Volume",
      cardCredits: "Credits Consumed",
      cardUsdc: "USDC settled (Stellar)",
      cardNative: "Native coin settled (Stellar)",
      cardPix: "Pix Settled (BRL)",
      cardInfra: "Estimated Infrastructure",
      abuseAvg: "Average traffic-abuse multiplier:",
    },
    identities: {
      title: "Identities",
      lede: "Credit balances, abuse scores and price multiplier per client.",
      loading: "Fetching identities…",
      empty: "No one has come through the gateway yet.",
      colId: "Id",
      colKind: "Kind",
      colBalance: "Credit Balance",
      colAbuse: "Abuse Score",
      colMultiplier: "Multiplier",
      colSeen: "Last Seen",
      rowsRange: (from, to) => `Rows ${from}–${to}`,
    },
    identityDetail: {
      back: "← Back to identities list",
      titlePrefix: "Identity:",
      loading: "Loading client details…",
      cardBalance: "Current Balance",
      creditsUnit: "credits",
      cardMultiplier: "Abuse Multiplier",
      cardKind: "Credential Type",
      ledgerEmpty: "Ledger statement empty.",
      colWhen: "When",
      colReason: "Entry Reason",
      colDelta: "Credits Delta",
      entriesRange: (from, to) => `Entries ${from}–${to}`,
      next: "Next",
    },
    payments: {
      title: "Payments & Offers",
      lede: "Every credit granted by the gateway has auditable settlement and idempotency.",
      loading: "Fetching settlements…",
      empty: "No offers issued yet.",
      colOfferId: "Offer ID",
      colStatus: "Status",
      colUsdc: "USDC (Stellar)",
      colNative: "Native coin (Stellar)",
      colPix: "Pix (BRL)",
      colPack: "Credit Pack",
    },
    policy: {
      title: "Gateway Policy",
      ledePre: "Current source: ",
      ledePost: ". Changes apply dynamically, no restart needed.",
      loading: "Loading policy…",
      editorAria: "Policy JSON",
      readOnlyBanner:
        "Control plane in read-only mode (AWALL_READONLY_CONTROL).",
      review: "Review Changes",
      diffTitle: "Changes Diff",
      diffHint:
        "Check the previous policy on the left and the proposed one on the right before committing.",
      diffCurrent: "CURRENT POLICY",
      diffNew: "NEW VERSION",
      confirm: "Confirm & Apply",
      cancel: "Cancel",
      rejected: (status) =>
        `Rejected (${status}). The policy schema refused the JSON configuration.`,
      applied: (version) => `Policy applied successfully. Version ${version}.`,
      historyTitle: "Version History",
      historyEmpty: "No version recorded. The initial YAML file is still the active source.",
      cardOrigin: "Origin",
      cardFreeTier: "Free tier",
      freeTierValue: (credits, seconds) => `${credits} ${credits === 1 ? "credit" : "credits"} / ${seconds}s`,
      burst: (burst) => `burst of ${burst}`,
      cardPack: "Pack",
      creditsUnit: "credits per payment",
      cardUsdc: "USDC price",
      cardXlm: "XLM price",
      cardPix: "Pix price",
      cardMultiplier: "Max multiplier",
      multiplierHint: "abuse price ceiling",
      cardUnmatched: "Unlisted route",
      unmatched: {
        deny: "404, never reaches the origin",
        free: "proxied without charge",
        charge: (credits) => `charges ${credits} credits`,
      },
      cardAssets: "Exact assets",
      routesTitle: "Routes",
      colRoute: "Route",
      colCost: "Credits",
      colKind: "Billing",
      colQuota: "Quota",
      kindFree: "free",
      kindMetered: "metered",
      kindCharged: "charged",
      quotaShared: "shared",
      editTitle: "Edit policy (JSON)",
      colVersion: "Version",
      colAppliedBy: "Applied by",
      colDate: "Date",
    },
    wallet: {
      title: "Testnet wallet",
      pillOffTestnet: "OFF TESTNET",
      pillTestnet: "STELLAR TESTNET · XLM",
      lede: "Generate a Stellar testnet wallet already funded by Friendbot to try XLM payments with the M2M agent against the playground.",
      generating: "Generating and funding on testnet…",
      generateNew: "Generate a new testnet wallet",
      generate: "Generate testnet wallet",
      createFailed: "Could not generate the wallet.",
      secretAria: "Secret key shown only once",
      secretPill: "SHOWN ONLY ONCE · TESTNET ONLY",
      hideSecret: "Hide key",
      warnPre: "Copy and store this secret key now. It ",
      warnStrong1: "will not be shown again",
      warnMid: " once you leave or reload this page, and works ",
      warnStrong2: "on the Stellar testnet only",
      warnPost: " (never send real funds).",
      copySecret: "Copy secret key",
      hintPre: "Use the copied value as ",
      hintMid: " when running ",
      hintPost: " to settle XLM payments on testnet.",
      recovered:
        "Public address recovered in this browser. The secret key is shown only once at creation and never reappears after reload.",
      balanceConfirmed: "Confirmed XLM balance",
      confirmedAt: (when) => `Confirmed on-chain · ${when}`,
      balanceLastRead: "XLM balance · Last reading",
      balanceLoading: "Checking the current balance on testnet Horizon…",
      balanceSavedAt: (when) => `Last reading saved at ${when}`,
      networkCard: "Network",
      networkHint: "Account ready to pay in XLM on the playground.",
      balanceErrorTitle: "Failed to check balance on Horizon",
      checkAgain: "Check balance again",
      checking: "Checking balance…",
      addressLabel: "Wallet public address",
      copyAddress: "Copy public address",
      expertLink: "View account on stellar.expert ↗",
      forget: "Clear saved address",
      emptyPre: "No wallet generated in this browser yet. Click ",
      emptyStrong: "Generate testnet wallet",
      emptyPost: " to create and fund an XLM account.",
      errors: {
        notTestnet:
          "The gateway is not running on stellar:testnet. Automatic playground wallet generation is disabled outside testnet.",
        fundingUnavailable:
          "The Stellar testnet Friendbot could not fund the wallet right now (service unavailable or overloaded). Wait a few seconds and click \"Generate testnet wallet\" to try again.",
        fundingUnconfirmed:
          "The account was submitted to Friendbot, but the XLM balance is not yet confirmed on the Stellar testnet. Wait a few seconds and click \"Generate testnet wallet\" to try again.",
        rateLimited: (wait) =>
          wait !== null
            ? `Playground wallet generation limit reached. Wait ${wait} and try again.`
            : "Playground wallet generation limit reached. Wait a few minutes and try again.",
        unauthorized:
          "Your console session expired. Reload the page to sign in again, then retry generating the wallet.",
        networkError:
          "Could not reach the gateway to generate the wallet. Check that the gateway is up and try again.",
        unexpected: (status) =>
          `The gateway returned an unexpected response (HTTP ${status}) while funding the wallet. Wait a moment and try again.`,
        balanceNotFound:
          "Account not yet found on Stellar testnet Horizon (404). If it was just created or the testnet was reset, wait a few seconds and click \"Check balance again\".",
        balanceRateLimited:
          "Stellar testnet Horizon temporarily rate-limited lookups (429). Wait a few seconds and click \"Check balance again\".",
        balanceHorizonError: (status) =>
          `Stellar testnet Horizon answered with an error (HTTP ${status}) while checking the balance. Wait a few seconds and click "Check balance again".`,
        balanceNetworkError:
          "Could not check the current balance on Stellar testnet Horizon. Check the connection and click \"Check balance again\".",
      },
    },
    health: {
      title: "Health Diagnostics",
      lede: "x402 facilitator, Pix providers and inbound connectivity in real time.",
      loading: "Running checks on the gateway…",
      cardDecision: "Gateway decision",
      decisionHint: (probe, kind) => `${probe} → ${kind}`,
      cardDatabase: "Database",
      cardRoutes: "Routes",
      routesHint: "in the policy in force",
      checksTitle: "Checks",
      colCheck: "Check",
      colStatus: "Status",
      colDetail: "Detail",
      checkFacilitator: "x402 facilitator",
      checkDatabase: "Postgres",
      checkPix: "Pix provider",
      checkPayTo: "Receiving account",
      latency: (ms) => `${ms} ms`,
      errorCode: (code) => `code ${code}`,
      status: {
        ok: "ok",
        configured: "configured",
        not_configured: "not configured",
        missing: "missing",
        unreachable: "unreachable",
        unsupported: "unsupported",
        error: "error",
      },
    },
    checkout: {
      loading: "Checking settlement on the gateway…",
      commFailed: "Could not establish communication with the gateway.",
      paidTitle: "Payment Confirmed!",
      paidDetail: (credits) =>
        `${credits} credits credited successfully. The autonomous agent can now resume the request.`,
      expired:
        "This charge expired. Please resend the call to get a new x402 offer.",
      stellarRail: (asset) => (asset ? `Stellar rail (${asset})` : "Stellar rail"),
      autonomous: "AUTONOMOUS",
      packPrefix: "Pack of ",
      creditsWord: "credits",
      payPrefix: ". Pay directly ",
      hintOneOf: (count) => `in one of ${count} assets`,
      hintIn: (asset) => `in ${asset}`,
      hintWallet: "with your wallet",
      stellarPending: "Stellar terms not yet synced.",
      colAsset: "Asset",
      colAmount: "Amount",
      colContract: "Contract",
      copyTerms: "Copy Stellar terms for wallet",
      payWithWallet: "Pay with Wallet",
      signaturePre: "Sign the terms above in your Stellar wallet and paste the",
      signaturePost: " header here:",
      sending: "Sending signature…",
      sendSigned: "Send Signed Payment",
      accepted: "✓ Payment accepted by the gateway. Refreshing status…",
      payError: "Could not reach the gateway.",
      genericError: (status) => `error ${status}`,
      pixRail: "Pix Rail (Instant BR)",
      humanInLoop: "HUMAN IN THE LOOP",
      pixPending: "The Pix code will appear here as soon as the provider generates it.",
      amountLabel: "Amount:",
      offerNotFound: "Unknown offer or not found.",
      gatewayLine: (url) => `GATEWAY: ${url}`,
      qrFailed: "Could not draw the QR. Use the Pix code below.",
      qrGenerating: "Generating Pix QR Code…",
      qrAlt: "Pix QR Code",
      copyPix: "Copy Pix Code (Copia e Cola)",
    },
  },
};

export function initialLang(): Lang {
  if (typeof window === "undefined") return "pt";
  try {
    const saved =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // Ignore storage access failures in restricted browsing contexts.
  }
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "pt";
}
