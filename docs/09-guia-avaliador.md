# 09 — Guia do avaliador: playground público

Esta página é a visita guiada ao playground público do AWall. Seguindo só ela,
você vê o ciclo inteiro: requisição dentro da cota gratuita, `402 Payment
Required` com os termos do x402, pagamento no trilho `exact` e a requisição
atendida de novo — no lugar do `429` que uma API comum devolveria. O 402
anuncia também o trilho `pix`, mas o Pix não está ativo no playground.

O endereço público oficial é `https://awall.yield2pay.com`; nos comandos ele é
a variável `BASE`. Há
três caminhos, independentes: o primeiro não instala nada
(curl + navegador: cota gratuita, 402 e termos, sem pagamento), o segundo roda
o agente autônomo na sua máquina (paga no trilho exact na stellar:testnet, em
XLM) e o terceiro é um prompt pronto para colar no agente que você já usa.

## O que o playground é

- **API protegida de exemplo** atrás do gateway, em `$BASE/v1/*`. Este guia usa
  `GET /v1/search`, que custa 1 crédito por requisição.
- **Console do operador** em `$BASE/login`, publicado em modo de leitura.
- **Checkout público** em `$BASE/pay/<offerId>` — o link que o 402 entrega.
  Mostra os termos da offer; sem o Pix ativo, não há QR Code para pagar.
- **Landing e documentação técnica** em `$BASE/` e `$BASE/documentacao/`.

## Sua identidade: uma `x-api-key` nova

Toda requisição à API carrega o header `x-api-key`. Use um valor **novo por
avaliação e o mesmo em todas as etapas** — `KEY="avaliacao-<seu-nome>"` serve.
É a chave que separa a sua cota e o seu saldo dos demais visitantes: o gateway
só persiste o hash SHA-256 dela (aparece como `idt_k_…` no header
`x-awall-identity` e no console), então uma chave nova é uma identidade nova,
com cota e saldo zerados. Trocar de chave no meio abandona a identidade paga:
o pacote credita a identidade que recebeu o 402.

O painel do console é **compartilhado**: todo mundo que entra com a credencial
publicada vê o mesmo dashboard, com as requisições, identidades e pagamentos de
todos os avaliadores. Não existe um painel privado por avaliador. As telas
mostram, por requisição, hora, rota, custo, status e latência; por identidade,
saldo, escore de abuso e multiplicador. Elas não exibem a chave de API (o
gateway só guarda o hash) nem o corpo das requisições — mas não use, na
`x-api-key`, nada que você não queira ver associado ao seu `idt_k_…` ali.

**Abra o console antes de gerar tráfego.** O Ao vivo e o Fluxo são alimentados
por uma conexão SSE que só mostra o que chega enquanto ela está aberta: o
gateway não reenvia eventos anteriores e essas duas abas não consultam o
histórico. Entre em `$BASE/login` com a credencial de leitura e deixe a aba
aberta antes do primeiro `curl`. O console abre essa conexão ao entrar, mas
nenhum indicador da tela prova que ela está aberta: **confirme com uma
chamada de teste** (o passo 1 do caminho 1 serve) e veja a linha chegar no Ao
vivo. Se não chegou, recarregue a aba. As demais abas (Requisições, Receita,
Identidades, Pagamentos) leem do banco e mostram o passado normalmente.

## Limites do ambiente, de propósito

- **Stellar testnet.** O trilho `exact` paga em XLM de teste, sem valor real.
  O playground não anuncia USDC: uma conta financiada pelo friendbot paga sem
  precisar de trustline.
- **Pix não está ativo no playground.** Sem provedor configurado, o 402
  continua anunciando a entrada `pix`, mas com `chargeId` `local_<offerId>` e
  sem `brCode`: não há QR Code nem como pagar por esse trilho.
- **Cota curta de propósito.** 1 crédito a cada ~60 segundos por identidade,
  para o 402 aparecer já na segunda chamada.
- **Dados apagados periodicamente.** Os eventos brutos têm retenção de sete
  dias e são expurgados em ciclo; nada aqui é um registro permanente.
- **Plano de controle em somente leitura.** A credencial publicada abre o
  dashboard inteiro, mas `PUT /awall/policy` e `POST /awall/maintenance/purge`
  respondem `403 control_plane_readonly`. O token de administrador nunca é
  publicado.

## Caminho 1 — sem instalar nada (402 e termos)

Só `curl`, um navegador e utilitários de linha de comando presentes em Linux e
macOS: `awk`, `tr`, `base64` e `python3`, que o passo 3 usa para ler o JSON
dos termos.

Este caminho mostra a cota gratuita, o `402` e os termos, mas não chega ao
pagamento. O Pix, o trilho que um humano pagaria pelo navegador, não está
ativo no playground, e o trilho `exact` exige um cliente x402 que assine a
autorização Soroban, coisa que `curl` e navegador não fazem. Para ver o
pagamento e a requisição atendida depois dele, siga o caminho 2 ou o 3.

### 1. Requisição dentro da cota → 200

```bash
BASE="https://awall.yield2pay.com"
KEY="avaliacao-<seu-nome>"
curl -i -H "x-api-key: $KEY" "$BASE/v1/search?q=camera"
```

Esperado: `200 OK` com o corpo da busca, `x-awall-identity: idt_k_…`,
`x-awall-cost-credits: 1` e `x-awall-free-remaining-credits: 0`. Anote o seu
`idt_k_…`: é assim que a sua identidade aparece no console.

### 2. Segunda requisição → 402 com os termos

```bash
RESP=$(curl -si -H "x-api-key: $KEY" "$BASE/v1/search?q=camera")
printf '%s\n' "$RESP"
```

Esperado: `402 Payment Required` — nunca `429` — com `Retry-After: 2` e o
header `PAYMENT-REQUIRED` em base64. O corpo repete os mesmos termos em JSON.

**Guarde a resposta na variável `RESP`**: cada chamada sem saldo cria uma
offer nova, então os passos seguintes
leem os termos desta captura. Repetir a requisição para "ver o 402 de novo"
gera outra offer e deixa esta para trás.

### 3. Ler os termos

```bash
PAYREQ=$(printf '%s\n' "$RESP" \
  | awk 'tolower($1)=="payment-required:" {print $2}' | tr -d '\r')
printf '%s' "$PAYREQ" | base64 -d | python3 -m json.tool
```

O objeto `PaymentRequired` traz os dois trilhos em `accepts`, uma entrada por
trilho — e os campos não moram todos na mesma entrada:

- Entrada `scheme: "exact"` (`stellar:testnet`): `5.00` XLM — `amount` é um
  inteiro em unidades atômicas de 7 decimais (`"50000000"`) — com
  `extra.areFeesSponsored: true` (a taxa de rede é do facilitator). **É o
  `extra` desta entrada que traz `offerId` e `packCredits: 10000`.**
- Entrada `scheme: "pix"` (`pix:bcb`): `290` centavos de BRL. O `extra` dela
  não repete `offerId` nem `packCredits`: a mesma offer aparece nos URLs
  `extra.checkoutUrl` e `extra.statusUrl` (os dois terminam com o `ofr_…`),
  junto de `extra.chargeId` e `extra.expiresAt`. Como o Pix não está ativo no
  playground, o `chargeId` vem como `local_<offerId>` e não há
  `extra.brCode`: o gateway não criou cobrança no provedor e essa entrada não
  pode ser paga.

Com os dois trilhos ativos, qualquer um compraria o mesmo pacote para a mesma
identidade. No playground, só o `exact`.

### 4. Status da offer → pendente

Leia o `offerId` do `extra` da entrada `exact` — na entrada Pix o mesmo id é
o último trecho de `statusUrl` e `checkoutUrl`:

```bash
OFFER=$(printf '%s' "$PAYREQ" | base64 -d \
  | python3 -c 'import json,sys; print([a["extra"]["offerId"] for a in json.load(sys.stdin)["accepts"] if a["scheme"]=="exact"][0])')
curl -s -w "\n<- %{http_code}\n" "$BASE/awall/offers/$OFFER"
```

Esperado: `202` com `{"status":"pending","amountCents":290,"packCredits":10000,...}`.
Este endpoint é público e é o polling do checkout. Com o Pix ativo ele não
é só leitura: cada consulta confirma a cobrança com o provedor, então um
webhook perdido não trava a offer. Ele também tem limite operacional: 60
consultas por minuto por offer (e 600 por minuto por endereço). Acima disso a
resposta é `429 {"error":"rate_limited"}` com `Retry-After` — um `429` de
limite de infraestrutura, não o `402` da cota.

### 5. Abrir o checkout

Abra o `extra.checkoutUrl` no navegador (`$BASE/pay/$OFFER`). A página mostra
o valor, o pacote e os termos Stellar da mesma offer, e consulta o status
sozinha a cada 2 segundos. Não há QR Code do Pix: sem o Pix ativo, a offer não
tem BR Code.

O botão de pagar com carteira aceita um `PAYMENT-SIGNATURE` já assinado e o
envia a `POST /awall/offers/:id/pay`. Montar essa assinatura exige um cliente
x402 com a chave da carteira, que é o que o agente do caminho 2 faz. É aqui
que o caminho 1 termina: a offer continua `pending` até expirar, em ~15
minutos (`extra.expiresAt`), e o status passa a `410`.

## Caminho 2 — com o agente local (trilho autônomo, XLM)

Requer Node 24 e pnpm. Aqui quem paga é um programa: `apps/agent-m2m` chama a
rota protegida em laço, toma o 402, lê os termos, assina a autorização x402 em
XLM e repete a requisição sozinho, sem humano no circuito.

### 1. Clonar e instalar

```bash
git clone https://github.com/veetin/awall-x402.git && cd awall-x402
corepack enable pnpm && pnpm install
```

### 2. Gerar a carteira de testnet

No console, aba **Carteira** (`$BASE/wallet`), clique em gerar carteira. A tela
mostra o endereço `G…`, o **saldo XLM confirmado** na testnet, o link da conta
no stellar.expert e a **chave secreta uma única vez** — copie-a ali, porque o
gateway a devolve só nessa resposta e a tela não a mostra de novo ao sair ou
recarregar. O gateway só entrega a carteira depois de ler um saldo XLM na
testnet; confira esse saldo na tela antes de seguir. Como o trilho `exact` do
playground paga em XLM, não há trustline nem faucet de USDC a preparar.

É esta a carteira patrocinada — financiada pelo friendbot da testnet — que
o agente usa no passo 3. A rota `POST /awall/playground/wallet` é pública,
então um agente também se autoprovisiona com uma chamada (o prompt do
caminho 3 manda fazer isso antes de qualquer request); a aba é o caminho
visual para quem prefere clicar.

### 3. Apontar o agente ao playground

```bash
export STELLAR_SECRET="S..."      # a secreta copiada no passo 2
export STELLAR_PAY_ASSET=xlm      # o 402 do playground só anuncia XLM
export AWALL_GATEWAY_URL="https://awall.yield2pay.com"
pnpm --filter @awall/agent-m2m start
```

Saída esperada — este trecho é de uma execução real do fluxo:

```
[01]  200  cost 1 credits  credits left 0  identity idt_f_…
[02]  402  cost 1 credits  credits left 0  identity idt_f_…
     rail exact stellar:testnet 5.0000000 XLM (50000000)  …  pack 10000 credits
     rail pix   pix:bcb        R$ 2,90 (290)  …
     signed exact on stellar:testnet: 5.0000000 XLM, auth entries valid for ~12 ledgers
     settled tx 0a656e84…29b0fdcc
     https://stellar.expert/explorer/testnet/tx/0a656e84…
[02]  200  (paid)  cost 1 credits  credits left 9999
[03]  200  cost 1 credits  credits left 9998
```

O agente paga a offer que a **própria** identidade recebeu: ele não manda
`x-api-key`, então a identidade dele é `idt_f_…` (fingerprint de rede), outra
que a sua chave do caminho 1. No console, procure pelas duas.

### 4. Conferir a transação na testnet

Abra o link stellar.expert que a saída imprimiu, ou consulte o Horizon:

```bash
curl -s "https://horizon-testnet.stellar.org/transactions/<hash>" \
  | python3 -m json.tool | grep -E 'successful|ledger|source_account'
```

Esperado: `"successful": true` e o número do ledger. O 402 anuncia a taxa como
patrocinada (`extra.areFeesSponsored: true`); o `source_account` aparece no
filtro só para você ver quem enviou a transação.

## Caminho 3 — dê este prompt a um agente seu

Cole o bloco abaixo em qualquer agente com acesso à rede (Claude, ChatGPT,
Codex ou o agente do seu editor) e deixe-o percorrer a matriz inteira — cota gratuita, 402, offer, matriz
de rotas, 404 de rota fora da política, pagamento e estorno. No fim ele
devolve um relatório do que observou e do que não conseguiu exercitar. O
prompt é autossuficiente: o agente não precisa conhecer o AWall.

O prompt é uma sugestão, não um roteiro obrigatório: use-o como base, adapte
ao que quer testar ou escreva um próprio.

```text
Você vai avaliar o AWall, um gateway reverse proxy que responde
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
ter pago ou recebido um status que não viu.
```

## Para o operador: prova do deploy em um comando

Não é passo do avaliador — é o operador conferindo, antes de entregar a URL e
depois de cada redeploy, que o playground inteiro responde. `scripts/demo.sh`
prova o fluxo local; `scripts/playground.sh` prova o mesmo fluxo contra a URL
publicada, com duas identidades novas, uma por trilho:

```bash
AWALL_BASE_URL="https://awall.yield2pay.com" \
AWALL_ADMIN_TOKEN="<token-de-admin>" \
STELLAR_SECRET="S..." \
./scripts/playground.sh
```

O trecho `exact` esgota a cota gratuita (`200` → `402`), lê a offer, assina o
pagamento em XLM de testnet com a conta de `STELLAR_SECRET` e prova que o
pacote caiu — offer `paid`, um único `grant` no extrato da identidade e a
requisição seguinte decidida `allow_credit`. O trecho `pix` repete o ciclo no
trilho assistido com a segunda identidade. `ABACATEPAY_API_KEY` é **opcional
e nunca vai ao avaliador**: com a chave da loja (escopos `TRANSPARENT:READ` e
`TRANSPARENT:CREATE`) o script prova que a cobrança é de Modo Teste e ele
mesmo simula a quitação; sem ela ele mostra o checkout e espera, dentro de
`PIX_WAIT_SECONDS` (600 s por padrão), que quem segura a chave simule — uma
confirmação que não vem ou chega tarde é falha, nunca passa. Enquanto o Pix
não estiver ativo no playground, o trecho `pix` falha logo de início (a offer
não tem cobrança no provedor) e o script termina com exit code não-zero mesmo
com o trecho `exact` aprovado: leia a saída por trecho. As credenciais
saem do ambiente e chegam ao processo por descritores de arquivo, nunca por
argumento ou arquivo em disco; a saída diz qual passo falhou e o exit code é
não-zero em qualquer falha. Requer o repositório com `pnpm install` já
rodado, `node` e `python3`.

## O que conferir no console

Entre em `$BASE/login` com a **credencial de leitura publicada** — o usuário e
a senha de demonstração entregues junto do deploy. No console construído para
o playground a tela mostra um único botão, "Entrar na demonstração", que entra
em um clique com essa credencial embutida na build.

Comece pelo painel **Fluxo** (`$BASE/flow`), que amarra a vida de cada
tentativa pelos ids do protocolo. O pill `STREAM SSE CONECTADO` no título só
diz que a tela não tem erro a mostrar: não prova que a conexão está aberta nem
que eventos estão chegando. Quem prova é uma linha nova depois de uma chamada
de teste — e vale o aviso lá de cima: o que aconteceu antes da sua conexão não
aparece aqui.

A trilha da offer (`OFFER ofr_…`) junta o `402 payment_required` que a criou,
as tentativas de pagamento recusadas com o `errorReason` e a liquidação — pill
`exact · XLM` ou `pix · BRL`, `+10000 créditos`, hash clicável para o
stellar.expert no `exact`, `pix:<chargeId>` no Pix. O pill de status do
cartão resume o estado (`402 · aguardando` → `liquidado` → `atendido`;
`estornado` para origem 5xx, `payment_refused` e `settlement_pending` nas
falhas). O que leva o cartão a `atendido` depende do trilho, porque só uma
chamada que carrega a assinatura x402 é ligada à offer:

- **`exact` (agente)**: a retentativa assinada que liquida e devolve `200`
  carrega o `offerId`, então o cartão `OFFER` chega a `atendido`. As chamadas
  seguintes, sem assinatura, são débitos avulsos do pacote (abaixo).
- **Pix** (quando ativo; não no playground): a liquidação (webhook ou
  consulta de status) chega com o `offerId` e leva o cartão a `liquidado`. A
  requisição repetida depois de pagar não leva assinatura, então **não move o
  cartão** para `atendido`: ela é uma trilha `REQ` à parte.
- **Débitos avulsos do pacote** (qualquer trilho): são trilhas `REQ` de
  `allow_credit` da mesma identidade, marcadas "Sem offer atribuída". Confira
  pela `idt_…` e pelo saldo caindo, não por vínculo a uma offer; o filtro de
  identidade no topo isola a sua chave.

Se a aba não estava aberta quando o evento passou, ele não é recuperado —
mas um evento posterior da mesma offer ainda cria o cartão: um `payment`
que chega sem o `402` abre um `OFFER` parcial já em `liquidado`, com "Offer
referenciada" no lugar de "402 Offer criada". Trate esse cartão como
incompleto e confirme a vida da offer nas abas que leem do banco.

Depois, por aba:

- **Ao vivo**: a tabela linha a linha alimentada por SSE, com hora, rota,
  decisão, custo em créditos, status da origin e latência. A sua requisição
  aparece quando o evento chega — desde que passe pelos filtros de decisão
  e identidade do topo, e a tabela só retém as 80 linhas mais recentes. Se
  uma linha não aparecer, zere os filtros e leve o volume em conta antes de
  concluir que a conexão não estava aberta; só então recarregue a aba.
- **Requisições**: o agregado por hora, lido do banco — a tabela cruza `Hora`,
  `Identidade` e `Rota` com os totais `Pedidos`, `Créditos` e `Pagos`. **Não é
  o consumo**: `Pedidos` conta as requisições registradas, inclusive os `402`;
  `Créditos` soma o custo de todas elas, **incluindo o custo cotado num `402`
  que não debitou nada**; só `Pagos` é a parte debitada do saldo do pacote.
  Exemplo: numa mesma hora, uma chamada gratuita de 1 crédito, um `402`
  cotando 1 e uma chamada de 1 debitada do pacote aparecem como `Pedidos=3`,
  `Créditos=3`, `Pagos=1`, embora só 2 créditos tenham sido consumidos.
- **Receita**: janela fixa das últimas 24 horas. "Requisições Recuperadas" é a
  contagem das decisões `allow_credit` nessa janela, de todas as identidades —
  isto é, as atendidas com saldo do pacote, não só a primeira depois do
  pagamento. Mostra também o volume, a receita liquidada por trilho (XLM e BRL
  em totais separados) e a infraestrutura estimada.
- **Identidades**: a sua chave como `idt_k_…`, o agente como `idt_f_…`, com
  saldo de créditos, escore de abuso e multiplicador vigente. No detalhe, o
  extrato do ledger (paginado): **um único lançamento `grant` de +10000 por
  offer paga**, débitos (`debit`) de −1 por requisição de 1 crédito atendida
  com saldo do pacote e, se a origin falhar com 5xx, o lançamento de estorno
  (`refund`) — o saldo é a soma do extrato.
- **Pagamentos**: a tabela de offers — ID, status, o preço de cada trilho
  (USDC, XLM e BRL) e o tamanho do pacote. Confirme que a sua offer
  saiu de `pending` para `paid`. O trilho pago e a chave de idempotência não
  aparecem nesta tabela: é o evento `payment` que os mostra, na trilha da
  offer no Fluxo (hash clicável no `exact`, `pix:<chargeId>` no Pix) e como
  linha `pagamento <trilho>` no Ao vivo.
- **Política**: a política efetiva em leitura, em cards e numa tabela de
  rotas — a cota de 1 crédito por 60 s, o preço do pacote (5 XLM ou 290
  centavos por 10000 créditos), o custo e o tipo de cobrança de cada rota. O
  editor não aparece: o plano de controle está em somente leitura.
- **Carteira**: a geração de carteira do caminho 2.
- **Saúde**: cards com a latência da decisão e do banco e uma tabela de
  checagens — facilitator `ok` anunciando `exact` em `stellar:testnet`,
  Postgres `ok` e provedor Pix **não configurado**, porque o Pix não está
  ativo no playground (os únicos valores dele são configurado e não
  configurado).

## O que confirmar antes de dar por avaliado

Nos caminhos que chegam ao pagamento, o mesmo trio fecha o ciclo:

1. **Offer paga** — `GET /awall/offers/<id>` responde
   `200 {"status":"paid","creditedCredits":10000}`.
2. **Um único crédito do pacote** — um lançamento `grant` de +10000 no extrato
   da identidade, nunca dois pelo mesmo pagamento: a chave de idempotência
   (`tx_hash` no `exact`, `pix:<chargeId>` no Pix) impede crédito duplicado.
3. **Requisição `allow_credit` da mesma identidade** — a repetição depois do
   pagamento é decidida `allow_credit` para a `idt_…` que recebeu o 402. A
   prova é a identidade e o saldo: `x-awall-credits-remaining` caindo na
   resposta e o lançamento de −1 no extrato do detalhe da identidade. Se a
   aba estava aberta, a linha aparece no Ao vivo; no Fluxo ela só se liga à
   offer quando carregou a assinatura (o agente `exact`); as chamadas
   seguintes ficam como `REQ` "Sem offer atribuída". Se a cota gratuita recarregou antes
   da confirmação, consuma-a primeiro — é a primeira resposta depois de
   ~60 s — e confira o débito na requisição seguinte.

## Se algo falhar

- **A segunda chamada respondeu 200**: a cota ainda não esgotou — chame de
  novo. Ela recarrega 1 crédito a cada ~60 s, então esperar demais também
  devolve 200 de graça.
- **`409 not_testnet` ao gerar carteira**: o deploy não está em
  `stellar:testnet`. Avise o operador — fora da testnet a rota se recusa a
  criar carteira com saldo de verdade.
- **`429 rate_limited` consultando a offer ou postando pagamento**: polling
  rápido demais — `GET /awall/offers/:id` aceita 60 consultas por minuto por
  offer e o POST de pagamento 10 por minuto por offer. Aguarde o `Retry-After`
  e retome com calma; se foi a página de checkout que recebeu o `429`,
  recarregue-a — ela não volta a consultar sozinha.
- **`429` em `POST /awall/playground/wallet`**: limites do faucet — 20 carteiras
  por hora por IP, 30 por dia por sessão do console, 50 por dia para todas as
  chamadas anônimas juntas (os agentes) e 200 por dia UTC no gateway inteiro,
  compartilhado entre todos os avaliadores. O `Retry-After` da resposta diz
  quando tentar de novo. Gerar pelo console só resolve se o limite estourado
  foi o das chamadas anônimas: o limite por IP vale também para o navegador
  na mesma rede, e o teto diário vale para todos.
- **`502 funding_unconfirmed` ou `503 funding_unavailable` ao gerar carteira**:
  não dá para concluir que o friendbot está fora do ar. No `502`, o friendbot
  aceitou o pedido e o saldo só não apareceu no Horizon a tempo: a conta pode
  estar financiada, mas a resposta não traz a chave secreta, então aquela
  carteira não é utilizável por você. O `503` vem de uma falha ao financiar
  **ou** na leitura inicial da conta. Em ambos, a tentativa já contou nos
  limites acima; espere alguns segundos e gere outra carteira.
- **`payment_refused` no Fluxo**: o evento traz o `errorReason` do catálogo
  (ex.: `invalid_payment_requirements` quando o `accepted` diverge da offer
  gravada — o valor cobrado vem do banco, nunca do payload do cliente).
- **Offer `410`**: encerrada para o gateway (`expired` ou `canceled`). No
  playground, sem Pix, é o fim esperado de uma offer que ninguém pagou no
  `exact`: gere outra repetindo a requisição até um novo `402`.
- **A página de checkout não mostra QR**: esperado no playground. O Pix não
  está ativo, então a entrada `pix` do 402 traz `chargeId` `local_<offerId>`
  e nenhum BR Code. Pague pelo caminho 2 (`exact`), que não depende do Pix.
