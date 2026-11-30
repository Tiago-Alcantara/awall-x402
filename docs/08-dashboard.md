# 08 — Console: dashboard e gestão

O console está em `apps/console` (Vite, React, TypeScript, porta 4179). Este
documento fixa o contrato de API que o gateway expõe para ele.

## O que é

Uma aplicação **Vite + React + TypeScript** em `apps/console`, com três áreas,
mais a documentação técnica (outro app, servido pelo mesmo build):

| Área | Rota | Autenticação | Para quem |
| --- | --- | --- | --- |
| Console | `/console/` em dev e as abas (`/live`, `/requests`, …) no build | sessão (usuário e senha) | quem opera a API protegida |
| Checkout | `/pay/:offerId` | nenhuma | a pessoa que vai pagar por Pix ou na Stellar, vinda do `extra.checkoutUrl` do 402 |
| Landing | `/` em dev, na Vercel e no Docker, e `/landing` | nenhuma | quem chega ao projeto e ainda não sabe o que ele faz |
| Documentação técnica | `/documentacao/` | nenhuma | quem quer o detalhe de trilhos, arquitetura, preço e como rodar |

No checkout, o botão "Pagar com a carteira" abre um campo para colar o `PAYMENT-SIGNATURE`
que a carteira produziu a partir dos termos copiados ali do lado, e manda para
`POST /awall/offers/:id/pay`. O console não assina nada: a chave fica na
carteira, e o gateway revalida o payload contra a offer gravada antes de
creditar.

O checkout mostra o QR Code do Pix desenhado a partir do próprio BR Code — nunca
de uma imagem do provedor, que poderia divergir do código impresso logo abaixo —,
um botão de copia-e-cola para esse código e um botão que copia os termos Stellar
da offer para a carteira. O botão de copiar usa `navigator.clipboard` quando o
contexto é seguro e cai num `textarea` escondido com `execCommand` quando não é,
porque um checkout aberto por HTTP no celular não tem contexto seguro.

A landing é uma segunda entrada do mesmo build (`landing.html`), em TypeScript
sem React, com CSS próprio (`src/landing/landing.css`). Ela reproduz o protótipo
técnico v35. O scroll é livre e a página tem: o hero, com uma simulação que o
visitante comanda (enviar requisição, estourar a cota, pagar na Stellar ou por Pix,
ou rodar no automático); o manifesto; uma história de cena fixa, com quatro
passos (dentro da cota, 402, dois trilhos, origin cega); o protocolo, com o 402 linha por linha e abas por
trilho; os recursos, com o preço que reage ao tráfego e o estorno automático; e
o fechamento, com o banner `x402` em ASCII e a frase "Coloque um preço na sua
API sem tocar nela.".

A barra de cima e um índice fixo no rodapé listam todas as seções e marcam a
que está no meio da tela; dentro da história, o índice mostra o passo
(`2/4`). O índice aparece depois do hero. A landing é bilíngue: o português
fica no `landing.html`, e os elementos com `data-i18n` trocam para a entrada
em inglês de `src/landing/copy-en.ts` pelo seletor PT/EN da barra de cima. A
escolha fica em `localStorage.awall_lang`, a mesma chave da documentação e do
console.

O fundo é um campo de estrelas em WebGL (three.js, `src/landing/stars.ts`). As
estrelas formam, em sequência, o muro de tijolos e os desenhos de cada passo da
história, conforme o scroll. Por cima dele, uma camada 2D mais tênue
(`src/landing/dust.ts`) espalha pela página inteira a mesma poeira que deriva
no `liveflow.ts`: pontos cinza miúdos, de alfa baixo, andando devagar para a
direita. Com `prefers-reduced-motion` as duas camadas param: as cenas viram
quadros fixos e a poeira vira pontos parados. Se o navegador não tem WebGL, o
canvas das estrelas é removido e a página segue só com a poeira. Os blocos de
terminal do protocolo (`pre.term-big`, `src/landing/typing.ts`) digitam o
conteúdo uma vez quando entram na tela — a aba "accepts" digita na primeira vez
em que é aberta — reservando a altura final para não empurrar o layout; com
`prefers-reduced-motion` aparecem prontos.

Nada ali é medição. As cenas do hero, do preço e do estorno trazem o selo
EXEMPLO, e a cena da história é ilustrativa. O que é número de produto tem
fonte: o preço da seção de abuso usa as mesmas fórmulas do gateway
(`abuseMultiplier` e `applyMultiplier`, em `src/landing/sim.ts`), com dinheiro em
`bigint`. Os valores da política padrão (cota de 100 créditos por minuto, pacote
de 10.000 créditos a 0,50 USDC, o equivalente em XLM ou R$ 2,90) estão copiados nesse
arquivo e nos textos da página, e precisam acompanhar o `awall.yaml` à mão. A
landing não chama o gateway. O único dado de execução real é a liquidação
linkada no fechamento (`1193d51b…`, na testnet).

Os botões são pílulas do protótipo: o primário é branco com a seta em círculo, e o
secundário tem contorno. Não há vidro nem luz que siga o ponteiro: a textura é
uma grade com vinheta, e o brilho azul fica só atrás do fechamento. A landing
não mostra a Solana: trilho que não roda não aparece na tela (o plano para a Solana está em `docs/05-roadmap.md`).

**Identidade visual.** Console e checkout compartilham `src/theme.css` (cores,
fontes e movimento) e a mesma linguagem da prévia do console embutida na
documentação (`apps/landing/src/ConsolePreview.tsx`): o console usa o shell
lateral da prévia — barra lateral com marca, navegação por abas com ícones e
selos de trilho no rodapé, topbar com selos de estado e sessão — e as classes
`console-*`/`cp-*` são compartilhadas para que os dois fiquem visualmente
idênticos, e as duas áreas compartilham a linguagem visual da landing
(`src/landing/landing.css`): fundo quase preto, bordas em fio de cabelo
branco, superfícies de vidro translúcido, botões pílula com rótulo mono e
eyebrows em maiúsculas com ponto luminoso. Cada cor
tem um significado só: verde é cota gratuita, azul é Stellar e verde-água
(teal) é Pix, nas colunas de receita, nos selos de trilho e nos painéis do
checkout — a mesma atribuição que a landing faz nos botões `.st`/`.px`. A cena
de partículas desenha só o trilho Stellar. Verde, âmbar e vermelho nos selos de
status (`allow_free`, `waiting`, `refunded`) indicam só estado.

A landing **não** importa o `theme.css`: tem o CSS próprio do protótipo v35, e
é o `theme.css` que espelha os tokens dela — nunca o contrário.

**Documentação técnica.** A landing é a página principal do projeto. O detalhe
técnico fica numa página à parte, aberta pelo botão "Documentação e playground" (na
barra de cima e no fechamento da landing): trilhos do 402, arquitetura, preço
dinâmico com calculadora, como rodar localmente e uma prévia do console. É o app
`apps/landing` (Vite + React, bilíngue PT e EN, abre em português a menos que o
navegador esteja em inglês), servido sob `/documentacao/`. Em produção, o build
do console roda `pnpm --filter @awall/landing build:embed`, que grava o
resultado em `dist/documentacao`. Em desenvolvimento, o servidor do console
(`:4179`) encaminha `/documentacao` para o dev server do app (`:4180`), então
as duas páginas ficam na mesma origem.

**Barras laterais retráteis.** A documentação e o console têm o mesmo botão de
menu hambúrguer flutuante no canto superior (`src/SideMenu.tsx` em cada app) —
não há barra de topo: idioma, GitHub e página inicial (na documentação) e os
pills de status, idioma e sessão (no console) ficam no fim da própria barra
lateral, depois de uma linha horizontal sutil. No desktop o botão não esconde
a coluna: ela encolhe para um trilho de 64px só com ícones — o hambúrguer no
topo, a marca e os itens de navegação; os rótulos e os blocos sem ícone (links,
rodapé) saem de cena, e cada ícone mostra o rótulo no `title`. O conteúdo se
reajusta para conviver com o trilho, a abertura desliza a coluna e a escolha
fica em
`localStorage.awall_side_collapsed`. Abaixo de 960px não há espaço para os
dois: a barra vira um painel fechado por padrão que desce do topo por cima da
página, com os itens um embaixo do outro, e por isso ganha um botão de fechar
(`×`) no canto superior — também fecha em `Esc`, no pano de fundo, ou ao
escolher uma seção.
 O fundo é o mesmo campo de poeira da landing
(`src/dust.ts`, montado pelo componente `src/Dust.tsx`), num canvas fixo atrás
de todo o conteúdo. A página usa o mesmo shell do console: barra lateral com o
bloco de marca, navegação por ícones com a seção ativa destacada conforme a
rolagem e os selos dos trilhos no rodapé (`docs-side`/`docs-nav`, no desenho de
`.console-side`/`.console-nav`). O conteúdo fica na coluna principal sob uma
faixa de topbar no padrão do console (`docs-topbar`, igual a
`.console-topbar`), que segura o seletor de idioma e os links externos — o
botão "Página inicial" volta para `/landing` e o GitHub para o repositório. No
mobile a barra lateral colapsa numa faixa horizontal fixa sem marca, descrição
ou selos, e a topbar rola junto com o conteúdo. Os terminais da página — o
`wire-pre` do hero e os `CodeBlock` marcados com `type` — digitam o conteúdo
uma vez quando entram na tela, pela mesma utilidade da landing
(`src/typing.ts`), e aparecem prontos com `prefers-reduced-motion`. A página do tutorial de
carteira usa o mesmo shell e mantém o sumário próprio (`.tutorial-toc`) dentro
do conteúdo. O texto dela ainda diz "Stellar" onde
descreve a implementação, e não passou pela troca para "Stellar". A prévia
do console (`src/ConsolePreview.tsx`) repete o que o console real mostra: a aba
Ao vivo embute a mesma cena de partículas `CLIENTE → AWALL → ORIGIN`
(`src/liveflow.ts`, cópia mantida em sincronia com a do console porque os dois
apps são bundles separados) alimentada pelos eventos mocados — inclusive os que
o botão de simulação produz, cujas linhas esperam a partícula chegar à parede
como no console real — e a mesma paginação `Página N de M` da tabela.
Dentro do quadro, a mesma poeira do fundo da página cobre a área principal,
como no console real, onde o campo de poeira (`src/Dust.tsx`, sobre
`src/landing/dust.ts`) deriva atrás do shell inteiro.

**Publicação da landing.** Ela pode ir sozinha para a Vercel, sem gateway.
O projeto usa `apps/console` como diretório raiz, e `apps/console/vercel.json`
serve `landing.html` na raiz (`/`), mantém `/landing`, serve a documentação
técnica em `/documentacao/` e deixa o resto dar 404. O arquivo usa `routes`, e
não `rewrites`, de propósito: o build também gera o `dist/index.html` do console,
e um `rewrite` só roda depois de o arquivo ser procurado, então `/` abriria o
console em vez da landing. As `routes` vêm antes do filesystem. Não há
fallback para o console: console e checkout dependem do gateway e não
existem nesse deploy. Por isso os botões da landing apontam para o repositório
e para a liquidação na testnet, e não para `/login`. A variável de projeto
`ENABLE_EXPERIMENTAL_COREPACK=1` faz a Vercel usar o `pnpm` fixado em
`packageManager`, e o Node do projeto precisa ser 24. Esse deploy não foi
executado ainda: só o roteamento foi conferido, com um servidor estático local.
O build do console agora também constrói o `apps/landing`, então o deploy
precisa enxergar o workspace inteiro: na Vercel, a opção de incluir arquivos
fora do diretório raiz tem de ficar ligada (é o padrão). Isso também não foi
conferido na Vercel.

Uma aplicação só, porque as três áreas consomem os mesmos dados e o mesmo
deploy. O checkout é público e precisa carregar rápido num celular; o console é
interno.

## Para que serve

Duas coisas, nesta ordem de prioridade:

1. **Observabilidade**: o que está acontecendo no gateway agora e no período.
2. **Gestão**: mudar a política sem editar YAML no servidor e sem reiniciar.

## Telas

### Login

`/login`: usuário e senha. Enquanto não há sessão, as telas do dashboard
mandam para cá. É a única tela do console que não exige autenticação.
O botão «Sair» não para aqui: depois de revogar a sessão ele navega para
`/documentacao/`, que é outro app (`apps/landing`) — navegação completa do
navegador, não uma rota interna do SPA.

Para uma demonstração, `VITE_DEMO_USERNAME` e `VITE_DEMO_PASSWORD`, definidas
na build do console, trocam o formulário por um único botão "Entrar na
demonstração", que entra com as credenciais embutidas em um clique — nesse
modo a tela mostra só a marca, uma linha de apresentação e o botão, sem campo
de usuário ou senha. Sem as duas variáveis aparece o formulário normal, vazio.
Os valores entram no bundle público,
então precisam ser de um usuário descartável numa implantação de testnet, e a
sessão dele edita a política como qualquer outra. Isso é escolha de hackathon,
não de produção.

### Ao vivo

Fluxo de requisições em tempo real, via SSE. Uma linha por requisição:
horário, identidade, rota, decisão (`allow_free`, `allow_credit`,
`payment_required`, `refunded`), custo em créditos, status da origin, latência.
Filtro por identidade e por decisão. A tabela pagina de 10 em 10 linhas, com o
controle `‹ Página N de M ›` sempre visível. É a tela que fica aberta durante a
demonstração. As demais tabelas do console — Requisições, Pagamentos, Política
(rotas e histórico de versões) e Saúde — usam o mesmo paginador, só que de 20
em 20 linhas. Identidades e o extrato do ledger paginam no servidor via
`limit`/`offset` com 20 linhas por página. Cada evento traz `requestId`, e `offerId` quando a tentativa cria
ou referencia uma offer, então a linha do tempo consegue ligar o 402 ao
pagamento que o liberou e à requisição que voltou 200.

Acima da tabela, a mesma cena de partículas da landing mostra o pipeline
`CLIENTE → AWALL → ORIGIN`, só que alimentada pelos eventos reais do SSE — sem
tráfego simulado: chamada atendida atravessa a parede em verde — cota livre ou
débito de saldo, a mesma cor do selo da decisão —,
`payment_required`/`payment_refused` volta vermelha com o flash do 402,
`refunded` atravessa e pulsa a origin, e cada evento `payment` sobe pelo único
trilho que a cena desenha, o Stellar (`exact`), em arco azul; um `payment` que
informe outro trilho ainda é desenhado nesse arco. Ao abrir a aba, os eventos
que chegaram em outra aba restauram o
estado sem reanimar: a cena só ganha partículas dos eventos que chegam depois
da montagem, um a um, na cadência da fila da cena. A linha de um evento novo
também espera a sua partícula: ela só entra na tabela quando o pacote chega
à parede (`onLand` da cena), então a decisão aparece junto com a animação e
não antes dela. Evento que a cena não consegue animar — sem canvas, com
`prefers-reduced-motion`, ou decisão sem pacote — libera a linha na hora: a
animação nunca bloqueia o dado. Rajada também cede à linha: quando a fila da
cena acumula mais eventos do que ela consegue drenar em uma batida ou duas
(`SATURATED_PENDING` em `src/liveflow.ts`), o evento novo não ganha partícula
e a linha entra na hora — sob carga sustentada os eventos mais novos são
sempre os últimos da fila, e segurá-los pelo compasso esvaziava a tabela
inteira enquanto o stream tinha dados. As linhas presentes na montagem entram
direto, como histórico, e a ordem do SSE é sempre a do stream.

### Fluxo

Ciclo de vida desenhado ao vivo, alimentado pela mesma conexão SSE da aba Ao
vivo, agrupando tentativas por `requestId` e unindo a criação da offer, o
pagamento e a retentativa atendida por `offerId`:

- **Cota livre (`allow_free`)**: aparece como trilha curta (tentativa → decisão →
  origin), sem etapa de pagamento.
- **Saldo agregado (`allow_credit` sem `offerId`)**: mostra o débito na
  identidade sem atribuir o consumo a uma offer específica.
- **Ciclo x402 (`402` → liquidação → `200`)**: liga o `payment_required` que
  criou a offer, o evento `payment` (com trilho `exact` + ativo observado em
  USDC/XLM e hash da rede da offer com link para o `stellar.expert` apenas em
  `exact`, ou `pix` com `pix:<chargeId>` validado sem link externo; valores
  formatados por inteiro/centavos sem float) e a retentativa que a liberou. Duas
  offers da mesma identidade ficam separadas pelo `offerId`, e webhook e polling
  da mesma cobrança Pix não duplicam a liquidação na trilha.
- **Estados de falha**: tentativas `payment_refused` exibem o `errorReason`
  (destacando `settlement_pending` como pendência de liquidação), e falhas da
  origin (`5xx` ou `originStatus: null` quando inalcançável) mostram a etapa de
  estorno (`refunded`). Estado e horários derivam da ordem temporal dos eventos
  (uma liquidação confirmada não regride para recusa ou pendência), e quando a
  retentativa que carregava `PAYMENT-SIGNATURE` é atendida por cota livre já
  reposta (`allow_free`), a trilha também fecha como atendida. O histórico por
  offer mantém até 20 recusas e 20 retentativas atendidas mais recentes sem
  descartar a liquidação nem o estado final.
- **Sem dados inventados e validação na entrada**: frames SSE inválidos têm os
  campos malformados descartados na entrada (dinheiro só em string de inteiro ou
  inteiro, e `transaction` só no formato esperado pelo trilho), sem quebrar a
  renderização nem exibir hash inválido em texto ou tooltip; campos ausentes
  permanecem vazios, nunca zerados nem inferidos (`asset` ausente em Pix não
  presume `BRL`, e `originStatus` omitido fica vazio em vez de "Origin
  inalcançável").

### Requisições

A mesma informação em janela histórica, agregada por hora: volume, taxa de 402,
taxa de erro, latência p50 e p95, rotas mais caras. Serve para responder "quem
está consumindo o quê".

### Receita

- Requisições recuperadas: quantas teriam sido `429` e foram atendidas após
  pagamento. É a métrica central do projeto.
- Receita por ativo: total em USDC e em XLM (ambos no trilho `exact`) e em BRL
  (Pix), com a contagem de liquidações. Cada ativo tem seu próprio total; somar
  unidades atômicas de USDC com as de XLM daria um número sem significado, mesmo
  tendo os dois 7 decimais. `GET /awall/stats/summary` devolve `rail`, `asset` e
  o `code` legível (`USDC`, `XLM`, `BRL`) por linha.
- Custo de infraestrutura coberto: estimativa de custo por crédito consumido
  contra a receita do período.
- Ticket médio e multiplicador de abuso médio.

### Identidades

Lista com tipo (chave de API, carteira, fingerprint), saldo de créditos, escore de
abuso, multiplicador de preço vigente, primeira e última requisição. Detalhe da
identidade: extrato do ledger e recibos, com link para a transação no
stellar.expert ou para o recibo do Pix.

### Pagamentos

Offers e pagamentos: status, trilho, valor, chave de idempotência, hash da
transação, motivo de falha quando houver. É a tela de auditoria: todo crédito
concedido tem que ter um pagamento rastreável aqui.

### Política

Fase 1: visualização da política efetiva — rotas, custo em créditos, rotas
isentas, cotas próprias, preço do pacote.

Fase 2: edição. Alterar custo de rota, cota, preço do pacote e `defaults`, com
validação pelo mesmo schema Zod do `@awall/policy` **antes** de aplicar, histórico
de versões e quem aplicou. O YAML continua sendo o estado inicial; a edição grava
uma versão no banco que passa a valer por cima dele. A versão é gravada como
enviada: os defaults do schema (`free` e `metered` de cada rota, por exemplo)
entram só na política em vigor, e o hash é do documento gravado. A política em
vigor também recebe `AWALL_ORIGIN` por cima do `origin` do documento quando a
variável está definida, igual ao boot; a resposta do `PUT` traz
`originPinned: true` quando isso acontece. O log `policy applied` publica só
host e porta da origem (`originHost`), nunca caminho nem query.

### Saúde

Checagens que explicam falha de pagamento antes de o cliente reclamar: o
`/supported` do facilitator ainda anuncia o par `(exact, stellar:testnet)`, a
conta de recebimento tem trustline de USDC, o provedor de Pix responde, e a
latência da decisão do gateway.

### Carteira

Aba para gerar uma carteira efêmera de `stellar:testnet` pelo endpoint
`POST /awall/playground/wallet`:

- A chave secreta é exibida uma única vez, apenas em memória de componente, com
  botão de copiar e aviso de que serve somente para testnet e não reaparece ao
  sair ou recarregar.
- A chave secreta nunca vai para `localStorage`, `sessionStorage` nem URL; o
  navegador guarda apenas o endereço público e a última leitura de XLM, sem
  associar ao usuário compartilhado do login.
- Ao recarregar, a tela recupera apenas o endereço público, consulta o saldo XLM
  atual no Horizon da testnet (ou rotula o valor salvo como última leitura em
  caso de falha) e oferece link para a conta no stellar.expert, sem campos de
  USDC, trustline ou Circle.
- Quando o endpoint responde `409 not_testnet`, o botão de geração deixa de ser
  exibido. Falhas do Friendbot (`503`), confirmação pendente (`502`), limite de
  taxa (`429`) e erro de consulta ao Horizon exibem orientação explícita de nova
  tentativa.

### Tutorial

`/tutorial`: tour do playground dentro do próprio console. Abre com a tela Ao
vivo em destaque — explica que as requisições do agente do usuário aparecem ali
em tempo real via SSE, com a partícula e o selo de decisão — seguida de um
cartão por tela restante, cada um com uma miniatura estilizada do layout
(`tut-shot`, barras e selos abstratos, `aria-hidden`: decoração, não dado) e um
parágrafo de explicação. No fim, o prompt de agente pronto para colar — o mesmo
do Caminho 3 de `docs/09-guia-avaliador.md` e da documentação
(`SNIPPET_AGENT_PROMPT_*` em `apps/landing/src/i18n.ts`), copiado para
`src/agentPrompt.ts` do console porque os apps são bundles separados; as três
cópias precisam acompanhar o `awall.playground.yaml` à mão.

O acesso é por três portas: o item Tutorial na navegação lateral, o botão "Como
funciona?" no título da tela Ao vivo, e o modal de boas-vindas — exibido uma vez
por login (só o handler de sign-in o abre, então recarregar com sessão viva não
o repete), com "Ver o tutorial" levando à aba e "Explorar sozinho" fechando
(também em `Esc` ou no pano de fundo).

## Contrato de API que o gateway precisa expor

Endpoints de leitura do console, todos sob o prefixo de controle:

| Método e rota | Resposta |
| --- | --- |
| `POST /awall/auth/login` | sem autenticação: recebe `username` e `password`, devolve cookie de sessão |
| `POST /awall/auth/logout` | revoga a sessão atual e limpa o cookie |
| `GET /awall/auth/me` | o usuário da sessão, ou `{"auth":"bearer","user":null}`; `readOnlyControl` diz se o plano de controle está em leitura |
| `POST /awall/stats/stream-ticket` | ticket de uso único para abrir o SSE |
| `GET /awall/stats/stream?ticket=` | SSE com um evento por requisição e por pagamento |
| `GET /awall/stats/summary?window=1h` | contadores, receita por trilho, requisições recuperadas |
| `GET /awall/usage?from&to&identityId&decision` | eventos paginados |
| `GET /awall/identities` | lista com saldo, escore e multiplicador |
| `GET /awall/identities/:id` | detalhe, extrato do ledger e recibos |
| `GET /awall/payments?status` | offers e pagamentos |
| `GET /awall/policy` | política efetiva, com a origem de cada valor (YAML ou override) |
| `GET /awall/health/checks` | resultado das checagens da tela Saúde |
| `PUT /awall/policy` | **fase 2**: aplica uma nova versão da política |
| `POST /awall/maintenance/purge` | apaga os eventos brutos fora da retenção de 7 dias |
| `POST /awall/playground/wallet` | gera e financia uma carteira de testnet pronta para pagar |

A retenção dos eventos brutos não depende do endpoint HTTP: o gateway aplica a
mesma operação em processo uma vez por hora, e `pnpm --filter @awall/gateway
purge-usage` a aplica sob demanda — é o comando que uma tarefa agendada
(Scheduled Task no serviço do gateway, no Coolify, ou cron) deve rodar. As
duas vias falam direto com o Postgres, então funcionam com o plano de controle
em leitura, sem desbloquear o `POST` protegido.

### Login de console: sessão em cookie

`POST /awall/auth/login` recebe `username` e `password` em JSON e devolve um
cookie `awall_session`, `HttpOnly`, `SameSite=Strict`, e `Secure` quando a
requisição chega por HTTPS — direto, ou com `X-Forwarded-Proto: https` posto
pela borda. O token da sessão existe no cookie e em nenhum outro lugar: o banco
guarda só o SHA-256 (ver `docs/04-modelo-dados.md`). A sessão dura 12 horas
(`SESSION_TTL_MS`).

Credencial errada devolve `401` com `{"error":"invalid_credentials"}`, e é a
**mesma** resposta para usuário inexistente, senha errada e usuário
desabilitado: mesmo corpo, mesmo status e mesmo custo, porque o argon2id roda
também quando o usuário não existe. Sem isso, o tempo de resposta diria quais
usuários existem. Corpo que não é um par de strings devolve `400`
(`invalid_body`): é erro de cliente, não credencial recusada.

Senha não entra em log, em mensagem de erro nem em URL. O log de uma tentativa
recusada não traz nem o `username`, porque um log de recusas enumeraria os
usuários do mesmo jeito.

`POST /awall/auth/logout` preenche `revoked_at` e limpa o cookie; chamado com
bearer, devolve `401` (`no_session`), porque não há sessão para encerrar.

### Sessão ou bearer, nessa ordem

O middleware de autorização aceita **sessão ou** `AWALL_ADMIN_TOKEN`, nessa
ordem. A sessão vem primeiro porque nomeia uma pessoa. O bearer continua
valendo: `scripts/demo.sh` e os exemplos de `deploy/README.md` dependem dele, e
quebrá-los custaria mais do que a mudança vale. Depreciar o token é assunto de
issue própria.

O log de auditoria passa a gravar o usuário da sessão. `X-AWall-Actor` só é
lido quando não há sessão, isto é, no caminho do bearer — o header é escolhido
pelo cliente e nunca foi verificado por ninguém.

### Primeiro usuário

Sem usuário cadastrado ninguém entra pela tela de login. O primeiro vem de
`pnpm --filter @awall/gateway create-user`, que lê a senha da entrada padrão e
nunca de argumento de linha de comando: argumento vai para o histórico do shell
e aparece na lista de processos.

Revogar acesso é preencher `disabled_at` no usuário, o que também mata as
sessões vivas dele. Não existe tela para isso ainda.

### Cookie e origem

`SameSite=Strict` quer dizer que o cookie só viaja em requisição do mesmo site.
No `docker compose`, o Caddy serve console e gateway no mesmo host, então isso
já vale. Em desenvolvimento, o console chama o gateway pelo proxy do Vite, no
mesmo origin de `pnpm --filter @awall/console dev`; `VITE_AWALL_URL` continua
existindo para apontar o console para outro host. O CORS do plano de controle
responde `Access-Control-Allow-Credentials: true` e devolve a origem exata da
allowlist, nunca `*`.

### Carteira de testnet do playground

`POST /awall/playground/wallet` existe para o avaliador não precisar preparar
uma conta com XLM à mão: uma chamada pública — sem sessão nem bearer, para o
agente se autoprovisionar — gera um par de chaves Stellar, financia a conta
via Friendbot, lê a conta de volta na rede e devolve endereço, saldo XLM
confirmado e o segredo — uma única vez:

```json
{ "network": "stellar:testnet", "address": "G…", "xlm": "9999.9999900", "secret": "S…" }
```

A resposta leva `Cache-Control: no-store` e a conta sai pronta para pagar uma
offer do playground em XLM: sem trustline, sem Circle, sem USDC. O trilho Pix
continua como alternativa assistida na mesma offer.

**O segredo aparece uma vez, no corpo dessa resposta, e em nenhum outro
lugar.** O banco guarda só a chave pública e o instante de criação
(`playground_wallets`, ver `docs/04-modelo-dados.md`); a chave secreta não entra
em log, não sai em evento SSE e não aparece em mensagem de erro.

A rota só existe em `stellar:testnet`: fora dela responde `409` com
`{"error":"not_testnet"}` antes de gerar qualquer par de chaves, porque o mesmo
código em pubnet criaria carteira de verdade com saldo de verdade.

Antes de acionar o Friendbot a rota aplica três limites, inclusive sob chamadas
concorrentes, e estourar qualquer um responde `429` com `{"error":"rate_limited"}`
e `Retry-After`:

| Limite | Valor | Onde vive |
| --- | --- | --- |
| Por endereço de IP | 20 por hora | memória do processo |
| Por sessão do console | 30 por dia | memória do processo |
| Token de admin (bearer) | 30 por dia, um balde só | memória do processo |
| Chamadas anônimas | 50 por dia, um balde só | memória do processo |
| Por instância | 200 por dia UTC | `playground_wallets` (Postgres) |

O teto diário é contado nas linhas persistidas, então sobrevive a restart, e a
reserva é gravada antes de chamar o faucet — uma tentativa que falha também
consome a cota. Os limites por IP e por balde diário são em memória, como o token
bucket: o gateway é uma instância só, e o corte está registrado em
`docs/07-producao.md`. Cada sessão do console tem o seu balde. As chamadas
com `AWALL_ADMIN_TOKEN` dividem um balde só, porque o token não nomeia
ninguém. As anônimas dividem outro, separado e maior, porque é por ele que
todos os agentes avaliadores se autoprovisionam. Assim os agentes não gastam o
balde do operador, nem o contrário. `X-Forwarded-For` só é
acreditado com `AWALL_TRUST_PROXY=1`, senão qualquer cliente forjaria o próprio
limite.

Friendbot fora do ar responde `503` com `{"error":"funding_unavailable"}`;
conta criada sem saldo XLM positivo confirmado na rede responde `502` com
`{"error":"funding_unconfirmed"}`. Nunca `200` com saldo presumido, nunca `500`
genérico. Os endpoints `STELLAR_HORIZON_URL` e `STELLAR_FRIENDBOT_URL` têm
defaults de testnet e só são lidos por esta rota.

### Token de admin: só no header

O `AWALL_ADMIN_TOKEN` viaja em `Authorization: Bearer`, nunca na query string:
uma URL vai para o log de acesso do gateway, para o log de todo proxy na frente
dele e para o histórico do navegador. O `EventSource` do navegador não manda
header, então o console primeiro chama `POST /awall/stats/stream-ticket` com o
header e recebe um ticket de uso único, válido por 30 segundos
(`STREAM_TICKET_TTL_MS`), que é o que aparece na URL do SSE. Ticket gasto ou
vencido devolve `401`; como ele vale uma vez, reconectar exige emitir outro.

O stream (`GET /awall/stats/stream`) faz fan-out em memória pelo `LiveBus` do
gateway, sem buffer nem replay de eventos: eventos emitidos entre a queda da
conexão e a abertura da próxima com um novo ticket não são reenviados pelo SSE.
O console preserva em memória as trilhas já recebidas durante a reconexão, e o
histórico persistido continua consultável nas abas Requisições e Pagamentos.

### Paginação

`GET /awall/usage`, `GET /awall/identities`, `GET /awall/payments` e o extrato
de `GET /awall/identities/:id` aceitam `limit` e `offset`. O padrão é 50 linhas
e o teto é 200 (`DEFAULT_PAGE_LIMIT` e `MAX_PAGE_LIMIT`). Valor inválido cai no
padrão em vez de devolver `400`. Cada resposta traz um descritor:

```json
{ "limit": 50, "offset": 0, "hasMore": true, "nextOffset": 50 }
```

`hasMore` vem de ler uma linha além da página, não de contar a tabela. Números
que descrevem o locatário inteiro — a média do escore de abuso, por exemplo —
são agregados em SQL sobre toda a tabela, nunca a média da página.

### Saúde

`GET /awall/health/checks` não imprime número que não mediu. `database` é o
resultado de um `select 1` de verdade, com a latência e, na falha, o código do
erro do driver (nunca a mensagem, que pode conter a string de conexão).
`decisionMs` cronometra uma chamada real a `decide`, sobre a primeira rota da
política vigente, e a resposta diz qual requisição foi medida.

Formato do evento SSE (estável, porque o console depende dele; campos novos só
entram, nenhum existente muda de nome ou de tipo):

```json
{
  "type": "request",
  "at": "2026-11-15T03:21:44.102Z",
  "requestId": "req_kV9a…",
  "offerId": "ofr_3f9Q…",
  "identityId": "idt_k_2a97516c354b6884",
  "route": "GET /v1/search",
  "decision": "payment_required",
  "credits": 1,
  "originStatus": null,
  "latencyMs": 2,
  "quotaScope": "shared"
}
```

```json
{
  "type": "payment",
  "at": "2026-11-15T03:22:01.880Z",
  "requestId": "req_a41X…",
  "offerId": "ofr_3f9Q…",
  "identityId": "idt_k_2a97516c354b6884",
  "rail": "exact",
  "amount": "5000000",
  "asset": "USDC",
  "creditedCredits": 10000,
  "transaction": "a1b2c3…"
}
```

`route` é o padrão configurado na política (`GET /v1/search`). Quando nenhuma
rota tem match e `defaults.unmatched` decide `free` ou `charge`, o campo sai
com o rótulo fixo `"(unmatched)"`: o caminho recebido pode carregar parâmetros
e dado pessoal, e nunca é publicado no feed nem gravado em `usage_events`.

`transaction`, no evento `payment`, é a chave de idempotência do pagamento
(regra 4 do `AGENTS.md`), e o formato depende de `rail`. Nos dois trilhos o
valor foi validado antes do crédito; texto livre de facilitador ou de provedor
nunca chega ao feed:

| `rail` | `transaction` | Validação antes de creditar |
| --- | --- | --- |
| `exact` | hash da transação, hex de 64 caracteres na Stellar | a rede do recibo é a rede da offer, e o hash segue o formato dessa rede |
| `pix` | `pix:<chargeId>` | `chargeId` segue o formato da AbacatePay (`pix_char_` + 1 a 64 letras e dígitos) e a consulta de status ao provedor responde pelo mesmo id |

Um recibo `exact` de sucesso cujo `transaction` não é reconciliável, ou cuja
`network` difere da rede da offer (um hash EVM em `eip155:1` para uma offer em
`stellar:testnet`, por exemplo), não é resposta de protocolo: o gateway trata
como corpo malformado do facilitator, recusa com `unexpected_settle_error`, não
credita e não grava linha de pagamento. No Pix, um id fora do formato devolvido
na criação deixa a offer sem cobrança; num webhook, a entrega é ignorada
(`202`); numa offer já gravada com id inválido, o poll não consulta o provedor
nem credita. Sem identificador confiável não existe chave de idempotência, e
sem ela não há crédito.

Correlação:

- `requestId` identifica **uma tentativa HTTP**. Uma repetição da mesma chamada
  recebe outro `requestId`; o mesmo id aparece no evento `request` e, quando a
  tentativa liquida um pagamento, no `payment` que ela confirmou.
- `offerId` aparece no `request` de decisão `payment_required` — a offer que o
  402 acabou de criar — e nas tentativas que referenciam uma offer pelo
  `PAYMENT-SIGNATURE`. Um débito avulso consome o saldo agregado da identidade
  e **não** traz `offerId`: horário e identidade nunca implicam offer.
- O `payment` traz o `offerId` da offer efetivamente paga e o `requestId` da
  tentativa que a confirmou: a requisição com `PAYMENT-SIGNATURE`, o
  `POST /awall/offers/:id/pay` do checkout, o webhook da AbacatePay ou o poll
  de `GET /awall/offers/:id`.

O `payment` é a **confirmação de crédito**, emitida uma única vez por
pagamento, qualquer que seja o caminho que confirmou (agente, checkout,
webhook ou poll). Uma assinatura repetida, um webhook duplicado ou um poll
concorrendo com o webhook não repetem o evento nem o crédito — a chave de
idempotência (`tx_hash`, `pix:<chargeId>`) decide.

Três estados que não se confundem:

- **Pendência**: `settlement_pending` é um `request` de decisão
  `payment_refused` com `errorReason: "settlement_pending"` — nenhum `payment`
  saiu e nenhum crédito caiu. O pagamento aparece como `pending` na tela
  Pagamentos **somente quando a resposta do facilitador é reconciliável**, isto
  é, traz um `transaction` no formato de hash da rede declarada; um
  `settlement_pending` sem hash — ou com texto que não é hash — é só recusa e
  não grava linha de pagamento.
- **Recusa**: toda tentativa cujo `PAYMENT-SIGNATURE` é rejeitado — na rota
  protegida ou no `POST /awall/offers/:id/pay` do checkout — gera um `request`
  de decisão `payment_refused`, com `errorReason` (ex.:
  `invalid_payment_requirements`) e `offerId` quando o payload nomeava uma
  offer. É publicado no stream mas não gravado em `usage_events`, que conta só
  requisições atendidas. O `offerId` é sempre o id canônico de uma offer que
  existe no banco: um id que o cliente inventou e não resolve para nenhuma
  offer não é publicado. O `errorReason` é sempre um código do catálogo
  conhecido (`KNOWN_ERROR_REASONS` do `@awall/settlement`): texto livre que o
  facilitador devolver é mapeado para `unexpected_verify_error` ou
  `unexpected_settle_error`, e o corpo cru continua só em
  `payments.settle_response`.
- **Estorno**: origin 5xx ou inalcançável gera `request` de decisão
  `refunded`, com `credits: 0`. Quando a tentativa gastou saldo, o evento sai
  **depois** do lançamento de estorno existir no `credit_ledger` — é o estorno
  efetivado, não um pedido de estorno. Quando a tentativa gastou só cota
  gratuita, o que volta é o bucket em memória: o frame sai do mesmo jeito, com
  zero créditos e nenhum lançamento no ledger.

Nenhum evento carrega chave de API, segredo, corpo de requisição ou dado
pessoal: só ids gerados pelo gateway, a decisão, custos e status.

## Autenticação e exposição

- Quem opera entra com usuário e senha na tela `/login`. O gateway devolve um
  cookie de sessão; o detalhe está em *Login de console: sessão em cookie*.
  Sem sessão e sem token, os endpoints do console respondem `401` — inclusive
  os de leitura, porque eles expõem consumo por cliente.
- Token de administrador em `AWALL_ADMIN_TOKEN`, enviado como
  `Authorization: Bearer`, continua valendo para chamada de linha de comando.
  O middleware tenta a sessão primeiro e o token depois.
- O campo de token saiu da interface. O console não guarda mais segredo em
  `sessionStorage`: o cookie é `HttpOnly` e o JavaScript da página não o lê.
- `GET /awall/offers/:id` continua público: é o endpoint que o agente e a página
  de checkout consultam. Ele devolve só status e créditos creditados, nunca dados
  da identidade. Ele e `POST /awall/offers/:id/pay` têm limites operacionais
  por cliente e por offer (`429 rate_limited`), detalhados em
  `docs/03-protocolo.md` — o polling legítimo do checkout cabe neles, e o
  webhook do provedor não passa por eles.
- CORS com allowlist de origens em `AWALL_CONSOLE_ORIGIN`, nunca `*`.
- `AWALL_READONLY_CONTROL=1` coloca o plano de controle em leitura: `PUT
  /awall/policy` e `POST /awall/maintenance/purge` respondem `403
  {"error":"control_plane_readonly"}` para sessão e bearer, antes de ler o
  corpo — a resposta é idêntica para um corpo válido e um inválido. Login,
  logout, ticket de SSE e todas as leituras continuam funcionando. É o modo do
  playground público: a credencial de demonstração publicada assiste ao
  dashboard sem poder mudar preço nem apagar eventos. `GET /awall/auth/me`
  devolve `readOnlyControl` e o console esconde o botão de aplicar política
  quando ele vem ligado.
- O prefixo `/awall` é **reservado**: o proxy nunca o encaminha para a origin. Se
  a API protegida já usa esse caminho, mude o prefixo em `AWALL_CONTROL_PREFIX`.
- Recomendado em produção: servir o plano de controle numa porta separada
  (`AWALL_ADMIN_PORT`), sem exposição pública, e deixar só o proxy na porta de
  entrada. Assim a superfície administrativa não depende de acertar regra de
  roteamento na borda.

## O que a fase 2 adiciona ao modelo de dados

Duas tabelas, a especificar em `docs/04-modelo-dados.md` quando a fase 2
começar:

- `policy_versions`: id, YAML ou JSON aplicado, hash, quem aplicou, quando, e se
  está ativa. A política vigente é a última ativa.
- `admin_audit`: append-only, uma linha por ação administrativa (ação, ator,
  payload, resultado). Mudar preço é ação com consequência financeira; precisa de
  rastro.

## Fases e corte

| Fase | Conteúdo | Quando |
| --- | --- | --- |
| 1 | Ao vivo, Receita, Requisições, Identidades, Pagamentos, Política em leitura | depois que o fluxo pago funciona ponta a ponta |
| 2 | Edição de política com versionamento e auditoria, Saúde | se houver tempo antes da submissão |
| 3 | Exportação CSV, regras de alerta, comparação de períodos | pós-hackathon |

Corte, se o prazo apertar: a fase 1 vira uma tela só — tabela ao vivo por SSE mais
os três números de receita. É o que a demonstração precisa. A edição de política
(fase 2) é a primeira coisa a sair, porque YAML no servidor já resolve.

## O que o console não é

- Não é APM: latência e erro aqui existem para explicar cobrança, não para
  substituir tracing.
- Não é BI: janela curta, agregação por hora, retenção de 7 dias nos eventos
  brutos.
- Não é painel de cliente final. Quem consome a API vê o próprio consumo pelos
  headers `X-AWall-*` e pelo recibo; o console é do operador.
