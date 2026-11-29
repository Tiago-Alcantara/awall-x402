#!/usr/bin/env bash
# End-to-end check of the reviewer path against a deployed AWall playground.
#
# scripts/demo.sh proves the flow locally; this script proves the same flow
# against a URL someone else deployed, before the evaluation and after every
# redeploy. Two fresh identities run two cycles each:
#
#   exact  - spend the free quota (200 then 402), read the offer, pay on the
#            Stellar `exact` rail with an operator-funded testnet account,
#            and prove the pack landed: paid offer, one credit grant and a
#            later request decided `allow_credit`.
#   pix    - a second identity repeats the cycle on the assisted rail. The
#            script prints the human step (checkout link, or the dev-mode
#            simulate call) and polls the offer until the sandbox confirms,
#            inside a bounded deadline. A skipped payment is a failure, never
#            a pass.
#
# Inputs come from the environment only; nothing is embedded and no secret is
# ever printed:
#
#   AWALL_BASE_URL       base URL of the deployment (required)
#   AWALL_ADMIN_TOKEN    control-plane bearer, for the identity/usage reads
#   STELLAR_SECRET       testnet secret of the paying account (required)
#   ABACATEPAY_API_KEY   dev-mode provider key, required by the assisted leg.
#                        The script asks the provider for the charge, refuses
#                        to continue unless devMode proves it is a test charge,
#                        and only then prints the human step and simulates it.
#   ABACATEPAY_BASE_URL  provider API for the simulate call
#                        (default https://api.abacatepay.com/v2)
#   PIX_WAIT_SECONDS     deadline for the assisted confirmation (default 600)
#   PIX_POLL_SECONDS     poll interval (default 5)
#   PROTECTED_PATH       charged route to exercise (default /v1/search?q=camera)
#   MAX_QUOTA_REQUESTS   cap on spending the free quota (default 150)
#   STELLAR_NETWORK, SOROBAN_RPC_URL, STELLAR_PAY_ASSET, AGENT_MAX_PAYMENT_USD
#                        forwarded to the signer (testnet defaults)
#
# Output says which step failed; the exit code is non-zero on any failure.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK_PY="$ROOT/scripts/playground_check.py"
SIGN_TS="$ROOT/scripts/playground-sign.ts"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PROTECTED_PATH="${PROTECTED_PATH:-/v1/search?q=camera}"
MAX_QUOTA_REQUESTS="${MAX_QUOTA_REQUESTS:-150}"
PIX_WAIT_SECONDS="${PIX_WAIT_SECONDS:-600}"
PIX_POLL_SECONDS="${PIX_POLL_SECONDS:-5}"
ABACATEPAY_BASE_URL="${ABACATEPAY_BASE_URL:-https://api.abacatepay.com/v2}"

# redact <text> — strip every credential this script holds and any URL
# userinfo, so nothing printed can carry a secret a provider echoed back.
redact() {
  local text="$1" secret pat
  for secret in "${AWALL_ADMIN_TOKEN:-}" "${ABACATEPAY_API_KEY:-}" "${STELLAR_SECRET:-}"; do
    if [ -n "$secret" ]; then
      pat="${secret//\\/\\\\}"
      pat="${pat//\*/\\*}"
      pat="${pat//\?/\\?}"
      pat="${pat//\[/\\[}"
      text="${text//$pat/[redacted]}"
    fi
  done
  printf '%s' "$text" | sed -E 's#(://)[^/@[:space:]]+@#\1***@#g'
}

step() { printf '\n== %s\n' "$(redact "$*")"; }
note() { printf '   %s\n' "$(redact "$*")"; }
fail() { printf 'FAIL %s: %s\n' "$(redact "$1")" "$(redact "$2")" >&2; exit 1; }

# http <slug> [curl args...] -> CODE; body -> $TMP/<slug>.body, headers -> .hdr
# curl's own diagnostic goes to a file and is echoed back only after redact().
http() {
  local slug="$1"
  shift
  if ! CODE="$(curl -sS -o "$TMP/$slug.body" -D "$TMP/$slug.hdr" -w '%{http_code}' "$@" 2>"$TMP/$slug.cerr")"; then
    CODE=000
    local err
    err="$(redact "$(tail -n 2 "$TMP/$slug.cerr" 2>/dev/null)")"
    [ -n "$err" ] && printf '   %s\n' "$err" >&2
  fi
}

# provider_error <slug> — one line of known fields from a provider error body,
# never the raw body: a failing provider may echo the bearer back.
provider_error() {
  python3 "$CHECK_PY" provider-error "$TMP/$1.body" 2>/dev/null || printf 'provider body unreadable'
}

# hdr <slug> <header-name> -> value of the first matching response header
hdr() {
  awk -v name="$2" '
    { sub(/\r$/, "") }
    tolower($0) ~ "^" tolower(name) ":" { sub(/^[^:]*:[[:space:]]*/, ""); print; exit }
  ' "$TMP/$1.hdr"
}

# check <step-label> <subcommand> [args...] -> evals the emitted assignments
check() {
  local label="$1"
  shift
  local out
  if ! out="$(python3 "$CHECK_PY" "$@" 2>"$TMP/check.err")"; then
    fail "$label" "$(head -2 "$TMP/check.err")"
  fi
  eval "$out"
}

# fresh_identity <key> -> sets IDENTITY (expected idt_k_ id)
fresh_identity() {
  check "identity derivation" identity "$1"
  IDENTITY="$identity_id"
}

# request_in_quota <leg> <key> — first request must be a 200 from AWall itself.
request_in_quota() {
  local leg="$1" key="$2"
  step "[$leg] within-quota request"
  http "$leg-q1" -H "x-api-key: $key" "$BASE$PROTECTED_PATH"
  if [ "$CODE" = "000" ]; then
    fail "[$leg] within-quota request" "GET $BASE$PROTECTED_PATH did not connect"
  fi
  if [ "$CODE" != "200" ]; then
    fail "[$leg] within-quota request" \
      "GET $BASE$PROTECTED_PATH answered $CODE, not 200 — is the free quota and the playground policy in force?"
  fi
  local seen
  seen="$(hdr "$leg-q1" "x-awall-identity")"
  if [ -z "$seen" ]; then
    fail "[$leg] within-quota request" \
      "200 but no X-AWall-Identity header — $BASE is not an AWall gateway"
  fi
  if [ "$seen" != "$IDENTITY" ]; then
    fail "[$leg] within-quota request" "identity $seen, expected $IDENTITY for this x-api-key"
  fi
  note "200, identity $seen, free credits left $(hdr "$leg-q1" "x-awall-free-remaining-credits")"
}

# spend_quota <leg> <key> — request until the 402; the playground answers on #2.
spend_quota() {
  local leg="$1" key="$2" i
  step "[$leg] quota exhausted -> 402"
  for ((i = 2; i <= MAX_QUOTA_REQUESTS + 1; i++)); do
    http "$leg-402" -H "x-api-key: $key" "$BASE$PROTECTED_PATH"
    if [ "$CODE" = "402" ]; then
      note "request $i answered 402 (never 429)"
      [ -n "$(hdr "$leg-402" "payment-required")" ] \
        || fail "[$leg] 402 terms" "402 without the PAYMENT-REQUIRED header"
      return 0
    fi
    if [ "$CODE" != "200" ]; then
      fail "[$leg] quota spend" "request $i answered $CODE, not 200 or 402"
    fi
  done
  fail "[$leg] quota spend" \
    "no 402 after $MAX_QUOTA_REQUESTS requests — is the one-request playground quota in force?"
}

# read_terms <leg> — validate the 402 rails and the public offer status.
read_terms() {
  local leg="$1"
  step "[$leg] 402 terms and offer"
  check "[$leg] 402 terms" terms "$TMP/$leg-402.body"
  OFFER="$offer_id"
  note "exact stellar:testnet  $xlm_amount ($xlm_asset)"
  note "pix   pix:bcb          $brl_cents centavos  ->  $checkout_url"
  http "$leg-offer" "$BASE/awall/offers/$OFFER"
  if [ "$CODE" != "202" ]; then
    fail "[$leg] offer read" \
      "GET /awall/offers/$OFFER answered $CODE ($(cat "$TMP/$leg-offer.body" 2>/dev/null)), not 202 pending"
  fi
  check "[$leg] offer read" offer "$TMP/$leg-offer.body"
  PACK="$pack_credits"
  if [ "$pix_attached" = "1" ]; then
    note "offer $OFFER pending — pack $pack_credits, provider Pix charge attached"
  else
    note "offer $OFFER pending — pack $pack_credits, pix rail advertised, no provider charge attached"
  fi
}

# verify_paid <leg> <key> <pack> <min-allow-credit> — paid offer, a single credit
# grant, then a later request decided allow_credit (a 200 alone proves nothing:
# the free quota may have refilled).
verify_paid() {
  local leg="$1" key="$2" pack="$3" min_credit="$4"
  step "[$leg] offer paid"
  http "$leg-offer2" "$BASE/awall/offers/$OFFER"
  if [ "$CODE" != "200" ]; then
    fail "[$leg] offer paid" \
      "GET /awall/offers/$OFFER answered $CODE ($(cat "$TMP/$leg-offer2.body")), not 200 paid"
  fi
  check "[$leg] offer paid" offer-paid "$TMP/$leg-offer2.body"
  [ "$credited_credits" = "$pack" ] \
    || fail "[$leg] offer paid" "credited $credited_credits credits, expected the $pack pack"
  note "offer $OFFER paid, $credited_credits credits credited"

  step "[$leg] ledger grant"
  http "$leg-id" -H "Authorization: Bearer $AWALL_ADMIN_TOKEN" "$BASE/awall/identities/$IDENTITY"
  if [ "$CODE" != "200" ]; then
    fail "[$leg] ledger grant" \
      "GET /awall/identities/$IDENTITY answered $CODE — is AWALL_ADMIN_TOKEN valid?"
  fi
  check "[$leg] ledger grant" grants "$TMP/$leg-id.body" "$OFFER" "$pack" "$IDENTITY"
  note "one grant of $grant_delta credits on rail $rail, payment $tx, balance $balance"

  step "[$leg] paid-credit request"
  local prev="$balance" i cost left
  for ((i = 1; i <= 3; i++)); do
    http "$leg-after$i" -H "x-api-key: $key" "$BASE$PROTECTED_PATH"
    [ "$CODE" = "200" ] || fail "[$leg] paid-credit request" "request answered $CODE, not 200"
    cost="$(hdr "$leg-after$i" "x-awall-cost-credits")"
    left="$(hdr "$leg-after$i" "x-awall-credits-remaining")"
    if [[ "$cost" =~ ^[0-9]+$ && "$left" =~ ^[0-9]+$ && "$prev" =~ ^[0-9]+$ ]] && [ "$((prev - cost))" = "$left" ]; then
      note "200 — balance $prev -> $left (paid credit, not a refilled quota)"
      break
    fi
    prev="$left"
    [ "$i" -lt 3 ] || fail "[$leg] paid-credit request" \
      "three requests and the paid balance never moved — the 200s came from the free quota"
  done
  http "$leg-usage" -H "Authorization: Bearer $AWALL_ADMIN_TOKEN" \
    "$BASE/awall/usage?identityId=$IDENTITY&decision=allow_credit"
  [ "$CODE" = "200" ] || fail "[$leg] paid-credit request" "GET /awall/usage answered $CODE"
  check "[$leg] paid-credit request" allow-credit "$TMP/$leg-usage.body" "$IDENTITY"
  [ "$allow_credit" -ge "$min_credit" ] \
    || fail "[$leg] paid-credit request" \
      "$allow_credit allow_credit event(s) for $IDENTITY, expected at least $min_credit"
  note "$allow_credit allow_credit event(s) for $IDENTITY"
}

# read_summary <leg> — the operator read that closes a cycle.
read_summary() {
  local leg="$1"
  step "[$leg] stats summary"
  http "$leg-summary" -H "Authorization: Bearer $AWALL_ADMIN_TOKEN" "$BASE/awall/stats/summary?window=1h"
  [ "$CODE" = "200" ] || fail "[$leg] stats summary" "GET /awall/stats/summary answered $CODE"
  python3 "$CHECK_PY" summary "$TMP/$leg-summary.body" || fail "[$leg] stats summary" "summary body did not parse"
}

# --- preflight ---------------------------------------------------------------

step "preflight"
for cmd in curl python3; do
  command -v "$cmd" >/dev/null || fail "preflight" "$cmd not found"
done
[ -n "${AWALL_BASE_URL:-}" ] \
  || fail "preflight" "AWALL_BASE_URL is not set — export the deployment URL first"
[ -n "${AWALL_ADMIN_TOKEN:-}" ] \
  || fail "preflight" "AWALL_ADMIN_TOKEN is not set — the verification reads need the admin bearer"
[ -n "${STELLAR_SECRET:-}" ] \
  || fail "preflight" "STELLAR_SECRET is not set — the exact leg pays from a funded testnet account"
[ -x "$ROOT/node_modules/.bin/tsx" ] \
  || fail "preflight" "dependencies are not installed — run pnpm install"
for var in MAX_QUOTA_REQUESTS PIX_WAIT_SECONDS PIX_POLL_SECONDS; do
  [[ "${!var}" =~ ^[0-9]+$ ]] || fail "preflight" "$var must be a positive integer, got '${!var}'"
done
BASE="${AWALL_BASE_URL%/}"
http "health" "$BASE/healthz"
if [ "$CODE" != "200" ] || ! grep -q '"ok":true' "$TMP/health.body" 2>/dev/null; then
  fail "preflight" "GET $BASE/healthz answered $CODE — is this an AWall deployment?"
fi
note "gateway healthy: $(cat "$TMP/health.body")"

RUN_ID="pg-$(date +%s)-$(head -c4 /dev/urandom | od -An -tx1 | tr -d ' \n')"
KEY_EXACT="$RUN_ID-x"
KEY_PIX="$RUN_ID-p"

# --- leg 1: the autonomous agent pays in testnet XLM -------------------------

fresh_identity "$KEY_EXACT"
request_in_quota "exact" "$KEY_EXACT"
spend_quota "exact" "$KEY_EXACT"
read_terms "exact"

step "[exact] sign and pay (agent wallet)"
if ! SIG="$("$ROOT/node_modules/.bin/tsx" "$SIGN_TS" "$TMP/exact-402.body" 2>"$TMP/sign.err")"; then
  fail "[exact] sign" "$(head -2 "$TMP/sign.err")"
fi
note "PAYMENT-SIGNATURE produced (${#SIG} base64 chars, secret never printed)"
http "exact-paid" -H "x-api-key: $KEY_EXACT" -H "PAYMENT-SIGNATURE: $SIG" "$BASE$PROTECTED_PATH"
RESPONSE_HDR="$(hdr "exact-paid" "payment-response")"
if [ "$CODE" != "200" ]; then
  reason="$(cat "$TMP/exact-paid.body" 2>/dev/null | head -c 300)"
  fail "[exact] paid request" "paid request answered $CODE: $reason"
fi
if [ -n "$RESPONSE_HDR" ]; then
  check "[exact] paid request" payment-response "$RESPONSE_HDR"
  [ "$success" = "true" ] \
    || fail "[exact] paid request" "settlement reported $error_reason"
  note "200 — settled tx $transaction on $network, payer $payer"
else
  note "200 — no PAYMENT-RESPONSE header (already-settled offer?)"
fi
verify_paid "exact" "$KEY_EXACT" "$PACK" 2
read_summary "exact"
IDENTITY_EXACT="$IDENTITY"
OFFER_EXACT="$OFFER"
TX_EXACT="$tx"

# --- leg 2: the assisted agent hands Pix to a human ---------------------------

fresh_identity "$KEY_PIX"
request_in_quota "pix" "$KEY_PIX"
spend_quota "pix" "$KEY_PIX"
read_terms "pix"

step "[pix] assisted payment (human step)"
if [ "$pix_attached" != "1" ]; then
  fail "[pix] assisted payment" \
    "offer $OFFER carries charge $charge_id with no provider charge attached — the deployment needs an AbacatePay dev-mode key for the assisted leg"
fi
if [ -z "${ABACATEPAY_API_KEY:-}" ]; then
  fail "[pix] assisted payment" \
    "ABACATEPAY_API_KEY is not set — the assisted leg is a test and must prove charge $charge_id is a devMode charge before anyone is asked to pay it"
fi
http "pix-check" -H "Authorization: Bearer $ABACATEPAY_API_KEY" \
  "$ABACATEPAY_BASE_URL/transparents/check?id=$charge_id"
[ "$CODE" = "200" ] \
  || fail "[pix] assisted payment" \
    "charge check answered $CODE ($(provider_error pix-check)) — cannot prove $charge_id is a test charge"
check "[pix] assisted payment" pix-charge "$TMP/pix-check.body" "$charge_id"
note "charge $charge_id is a devMode charge (status $charge_status)"

note "offer $OFFER — $amount_cents centavos, charge $charge_id, expires $expires_at"
note "HUMAN STEP: open $checkout_url and pay the test Pix,"
note "or simulate it with the dev-mode provider key:"
note "  curl -X POST '$ABACATEPAY_BASE_URL/transparents/simulate-payment?id=$charge_id' -H 'Authorization: Bearer <dev-mode key>'"
http "pix-sim" -X POST -H "Authorization: Bearer $ABACATEPAY_API_KEY" \
  "$ABACATEPAY_BASE_URL/transparents/simulate-payment?id=$charge_id"
[ "$CODE" = "200" ] \
  || fail "[pix] assisted payment" \
    "simulate-payment answered $CODE ($(provider_error pix-sim)) — check the dev-mode key and the provider base URL"
note "sandbox payment simulated for $charge_id"

deadline=$((SECONDS + PIX_WAIT_SECONDS))
while :; do
  remaining=$((deadline - SECONDS))
  if [ "$remaining" -le 0 ]; then
    fail "[pix] assisted payment" \
      "no confirmation within ${PIX_WAIT_SECONDS}s — the human step did not complete; run again and pay the charge, or export ABACATEPAY_API_KEY to simulate it"
  fi
  http "pix-offer" --max-time "$remaining" "$BASE/awall/offers/$OFFER"
  if [ "$CODE" = "200" ] && [ "$SECONDS" -le "$deadline" ]; then
    note "offer $OFFER confirmed paid by the provider poll"
    break
  fi
  if [ "$CODE" = "410" ]; then
    fail "[pix] assisted payment" "offer $OFFER died unpaid (410)"
  fi
  if [ "$CODE" = "404" ]; then
    fail "[pix] assisted payment" "offer $OFFER vanished (404) mid-poll"
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    if [ "$CODE" = "200" ]; then
      fail "[pix] assisted payment" \
        "confirmation for $OFFER arrived after the ${PIX_WAIT_SECONDS}s deadline — a late payment is not a pass"
    fi
    fail "[pix] assisted payment" \
      "no confirmation within ${PIX_WAIT_SECONDS}s — the human step did not complete; run again and pay the charge, or export ABACATEPAY_API_KEY to simulate it"
  fi
  nap=$((deadline - SECONDS))
  [ "$nap" -gt "$PIX_POLL_SECONDS" ] && nap="$PIX_POLL_SECONDS"
  sleep "$nap"
done
verify_paid "pix" "$KEY_PIX" "$PACK" 1
read_summary "pix"
IDENTITY_PIX="$IDENTITY"
OFFER_PIX="$OFFER"
CHARGE_PIX="$charge_id"

step "done"
note "exact leg: identity $IDENTITY_EXACT, offer $OFFER_EXACT, tx $TX_EXACT"
note "pix leg:   identity $IDENTITY_PIX, offer $OFFER_PIX, charge $CHARGE_PIX"
note "all checks passed"
