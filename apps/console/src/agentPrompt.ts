/**
 * The same agent prompt ships in docs/09-guia-avaliador.md (Caminho 3) and in
 * the docs app (apps/landing/src/i18n.ts, SNIPPET_AGENT_PROMPT_*). Keep the
 * three copies — and the route names, credit costs and decision names — in
 * sync with awall.playground.yaml when any of them changes.
 */
export const AGENT_PROMPT_PT = `Você vai avaliar o AWall, um gateway reverse proxy que responde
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


export const AGENT_PROMPT_EN = `You are going to evaluate AWall, a reverse proxy gateway that answers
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
