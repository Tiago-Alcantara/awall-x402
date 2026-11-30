# 09 — Guia do avaliador: playground público

Esta página é a visita guiada ao playground público do AWall. Seguindo só ela,
você vê o ciclo inteiro: requisição dentro da cota gratuita, `402 Payment
Required` com os termos do x402, pagamento por um dos dois trilhos e a
requisição atendida de novo — no lugar do `429` que uma API comum devolveria.

O endereço público oficial é `https://awall.yield2pay.com`; nos comandos ele é
a variável `BASE`. Há
três caminhos, independentes: o primeiro não instala nada
(curl + navegador, trilho Pix assistido), o segundo roda o agente autônomo na
sua máquina (trilho exact na stellar:testnet, em XLM) e o terceiro é um prompt pronto
para colar no agente que você já usa.

## O que o playground é

- **API protegida de exemplo** atrás do gateway, em `$BASE/v1/*`. Este guia usa
  `GET /v1/search`, que custa 1 crédito por requisição.
- **Console do operador** em `$BASE/login`, publicado em modo de leitura.
- **Checkout público** em `$BASE/pay/<offerId>` — o link que o 402 entrega.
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

## Caminho 1 — sem instalar nada (trilho assistido, Pix)

Só `curl`, um navegador e utilitários de linha de comando presentes em Linux e
macOS: `awk`, `tr`, `base64` e `python3`, que o passo 3 usa para ler o JSON
dos termos.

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
offer nova — e uma cobrança Pix nova no provedor — então os passos seguintes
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
  `extra.checkoutUrl` e `extra.statusUrl` (os dois terminam com o `ofr_…`), e
  a cobrança do provedor é o `extra.chargeId`, junto de `extra.brCode` e
  `extra.expiresAt`.

Qualquer um dos trilhos compra o mesmo pacote para a mesma identidade.

### 4. Status da offer → pendente

Leia o `offerId` do `extra` da entrada `exact` — na entrada Pix o mesmo id é
o último trecho de `statusUrl` e `checkoutUrl`:

```bash
OFFER=$(printf '%s' "$PAYREQ" | base64 -d \
  | python3 -c 'import json,sys; print([a["extra"]["offerId"] for a in json.load(sys.stdin)["accepts"] if a["scheme"]=="exact"][0])')
curl -s -w "\n<- %{http_code}\n" "$BASE/awall/offers/$OFFER"
```

Esperado: `202` com `{"status":"pending","amountCents":290,"packCredits":10000,...}`.
Este endpoint é público e é o polling do trilho assistido — e não é só
leitura: cada consulta confirma a cobrança com o provedor, então um webhook
perdido não trava a offer. Por isso ele também tem limite operacional: 60
consultas por minuto por offer (e 600 por minuto por endereço). Acima disso a
resposta é `429 {"error":"rate_limited"}` com `Retry-After` — um `429` de
limite de infraestrutura, não o `402` da cota.

### 5. Abrir o checkout e concluir o Pix em modo de teste

Abra o `extra.checkoutUrl` no navegador (`$BASE/pay/$OFFER`). A página
mostra o **QR Code do Pix** desenhado do próprio BR Code, o copia-e-cola, o
valor e os termos Stellar da mesma offer, e consulta o status sozinha a cada
2 segundos.

**QR e termos, sozinhos, não são pagamento.** Em Modo Teste nenhum Pix de
verdade circula: quem confirma a cobrança é o operador do playground, que
segura a chave de teste do provedor e chama o endpoint de simulação
(`POST https://api.abacatepay.com/v2/transparents/simulate-payment?id=<chargeId>`,
documentado em `packages/pix/README.md`). A credencial AbacatePay fica sempre
com o operador, **nunca é repassada ao avaliador**. Para pedir a quitação,
fale com o operador pelo mesmo canal que entregou a credencial de leitura e
passe o `chargeId` da sua cobrança — ele sai do `extra` da entrada Pix:

```bash
CHARGE=$(printf '%s' "$PAYREQ" | base64 -d \
  | python3 -c 'import json,sys; print([a["extra"]["chargeId"] for a in json.load(sys.stdin)["accepts"] if a["scheme"]=="pix"][0])')
echo "$CHARGE"
```

Se o `chargeId` começar com `local_`, o gateway não conseguiu criar a cobrança
no provedor (o 402 continua anunciando o Pix mesmo assim): não há o que o
operador quitar nessa offer. Peça outro `402` ou use o caminho 2.

Acompanhe pelo próprio checkout, que mostra **"Pagamento Confirmado!"** quando
o status devolve `paid`, ou consulte o `statusUrl` de tempos em tempos — a
página já pergunta a cada 2 segundos, então uma consulta manual a cada poucos
segundos basta. A resposta que vale é a do endpoint:

```bash
sleep 2; curl -s -w "\n<- %{http_code}\n" "$BASE/awall/offers/$OFFER"
# {"status":"paid","creditedCredits":10000}
```

Se uma consulta vier `429 rate_limited`, aguarde o `Retry-After` antes de
chamar de novo — e saiba que o checkout, nesse caso, **para de consultar
sozinho**: depois da espera, recarregue a página para o polling voltar.

Siga para o passo 6 só quando a consulta devolver `200` com `"status":"paid"`.

A cobrança vive ~15 minutos (`extra.expiresAt`). Se o status vier `410`
(`expired` ou `canceled`), o gateway considera a offer encerrada — mas isso
**não prova que nada foi pago**. Ele ainda confirma a cobrança com o provedor
por até 24 horas depois do vencimento, e uma falha momentânea nessa consulta
também aparece como `410`: a mesma offer pode responder `200 paid` minutos
depois. Consulte o mesmo `$OFFER` de novo e, se o operador já tinha sido
acionado para quitar o `$CHARGE`, pergunte a ele se a cobrança foi quitada.
Só gere outra offer (repetindo a requisição até um novo `402` e refazendo os
passos a partir da captura do passo 2) depois que o operador confirmar que a
cobrança não foi paga ou se você nunca pediu a quitação.

### 6. Repetir a requisição → 200 de novo

```bash
curl -i -H "x-api-key: $KEY" "$BASE/v1/search?q=camera"
```

Esperado: `200 OK` — a requisição que numa API comum seria `429` foi atendida
depois do pagamento. Esta chamada não leva `PAYMENT-SIGNATURE`, então o gateway
não a liga à offer: no Fluxo ela aparece como uma trilha `REQ` da sua
identidade, e o cartão `OFFER` fica em `liquidado` (veja "O que conferir no
console"). Se passaram mais de ~60 s desde o 402, a cota gratuita já
recarregou e a primeira repetição volta a gastar cota (decisão `allow_free`,
header `x-awall-free-remaining-credits`). Consuma-a e repita mais uma vez até
uma resposta mostrar `x-awall-credits-remaining` decaindo de `10000`: é ela a
requisição que debita o pacote (`allow_credit`).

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
confirmação que não vem ou chega tarde é falha, nunca passa. As credenciais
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
- **Pix**: a liquidação (webhook ou consulta de status) chega com o
  `offerId` e leva o cartão a `liquidado`. O `curl` que você repete depois de
  pagar não leva assinatura, então **não move o cartão** para `atendido`: ele
  é uma trilha `REQ` à parte.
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
- **Política**: a política efetiva em leitura — a cota de 1 crédito por 60 s e
  o preço do pacote (5 XLM ou 290 centavos por 10000 créditos). O botão de
  aplicar não aparece: o plano de controle está em somente leitura.
- **Carteira**: a geração de carteira do caminho 2.
- **Saúde**: o diagnóstico em JSON — facilitator `ok` anunciando `exact` em
  `stellar:testnet`, banco `ok`, provedor Pix `configured` (o literal `ok`
  não vale para ele: os únicos valores são `configured` e
  `not_configured`), `decisionMs` com a latência da decisão.

## O que confirmar antes de dar por avaliado

Nos caminhos que chegam ao pagamento, o mesmo trio fecha o ciclo:

1. **Offer paga** — `GET /awall/offers/<id>` responde
   `200 {"status":"paid","creditedCredits":10000}`.
2. **Um único crédito do pacote** — um lançamento `grant` de +10000 no extrato
   da identidade, nunca dois pelo mesmo pagamento: a chave de idempotência
   (`tx_hash` ou `pix:<chargeId>`) impede crédito duplicado.
3. **Requisição `allow_credit` da mesma identidade** — a repetição depois do
   pagamento é decidida `allow_credit` para a `idt_…` que recebeu o 402. A
   prova é a identidade e o saldo: `x-awall-credits-remaining` caindo na
   resposta e o lançamento de −1 no extrato do detalhe da identidade. Se a
   aba estava aberta, a linha aparece no Ao vivo; no Fluxo ela só se liga à
   offer quando carregou a assinatura (o agente `exact`), e o `curl` do Pix
   fica como `REQ` "Sem offer atribuída". Se a cota gratuita recarregou antes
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
  chamadas anônimas juntas (os agentes) e 100 por dia UTC no gateway inteiro,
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
- **Offer `410`**: encerrada para o gateway (`expired` ou `canceled`), o que
  não prova que a cobrança Pix ficou sem pagamento: consulte a mesma offer de
  novo e confirme com o operador se a cobrança foi quitada antes de gerar
  outra (veja o passo 5 do caminho 1).
- **A página de checkout não mostra QR**: o QR só aparece no `202 pending`;
  `200 paid`, `410`, `429` e o carregamento também vêm sem código, então a
  ausência sozinha não diz se existe cobrança. Quem diz é o `extra.chargeId`
  da entrada Pix do seu 402: com prefixo `local_` o gateway não criou
  cobrança no provedor (falha na criação ou Pix não configurado) e essa
  offer não tem o que quitar — repetir a requisição até outra offer é
  seguro, e o caminho 2 (`exact`) não depende do Pix. Com um `chargeId`
  `pix_char_…` a cobrança existe no provedor e pode já estar paga — um Pix
  quitado ainda responde `410` antes da reconciliação: mantenha o mesmo
  `chargeId` e confirme o status como no passo 5 antes de gerar outra offer.
