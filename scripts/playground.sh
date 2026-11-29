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
#   pix    - a second identity repeats the cycle on the assisted rail. With
#            ABACATEPAY_API_KEY the script lists the charge at the provider,
#            refuses to continue unless devMode is literally true, and then
#            simulates the settlement itself. Without the key the script
#            cannot prove the charge is a test charge: it shows the checkout,
#            says so, and waits on the offer while whoever holds the store
#            key simulates the settlement. A skipped or late confirmation is
#            a failure, never a pass.
#
# Inputs come from the environment only; nothing is embedded:
#
#   AWALL_BASE_URL       base URL of the deployment (required, no user:pass@)
#   AWALL_ADMIN_TOKEN    control-plane bearer, for the identity/usage reads
#   STELLAR_SECRET       testnet secret of the paying account (required)
#   ABACATEPAY_API_KEY   optional AbacatePay key for the assisted leg, with
#                        TRANSPARENT:READ and TRANSPARENT:CREATE scopes. With
#                        it the script proves the charge is a dev-mode charge
#                        and simulates the settlement; without it the script
#                        asks whoever holds the store key to do so.
#   ABACATEPAY_BASE_URL  provider API for the charge lookups and the simulate
#                        call (default https://api.abacatepay.com/v2)
#   PIX_WAIT_SECONDS     deadline for the whole assisted step, provider calls
#                        included (default 600)
#   PIX_POLL_SECONDS     poll interval (default 5)
#   PROTECTED_PATH       charged route to exercise (default /v1/search?q=camera)
#   MAX_QUOTA_REQUESTS   cap on spending the free quota (default 150)
#   STELLAR_NETWORK, SOROBAN_RPC_URL, STELLAR_PAY_ASSET, AGENT_MAX_PAYMENT_USD
#                        forwarded to the signer (testnet defaults)
#
# Where the secrets go. This wrapper copies the three credentials into
# unexported shell variables and removes them from its environment before it
# starts anything, so no child inherits them. playground.py receives the admin
# token and the AbacatePay key on fds 3 and 4 (pipes, never a file) and is the
# only process that sends them. The Stellar secret goes on fd 5 straight
# through to the signer's stdin; playground.py never reads it. Response bodies
# and headers stay in memory, and the output carries only values that passed a
# type and format check, never free text from a response.
#
# Output says which step failed; the exit code is non-zero on any failure.
set -euo pipefail
# An inherited allexport (SHELLOPTS) would export every copy made below.
set +a

# A variable already exported under one of these names keeps its export flag
# on assignment; unset first so the copies are plain shell variables.
unset -v pg_admin pg_pix pg_stellar pg_stellar_state pg_root
pg_admin="${AWALL_ADMIN_TOKEN-}"
pg_pix="${ABACATEPAY_API_KEY-}"
pg_stellar="${STELLAR_SECRET-}"
export -n pg_admin pg_pix pg_stellar
unset -v AWALL_ADMIN_TOKEN ABACATEPAY_API_KEY STELLAR_SECRET

# The Python side cannot look at the Stellar secret, so the wrapper tells it
# whether the value is there and has the right shape.
if [ -z "$pg_stellar" ]; then
  pg_stellar_state=missing
elif [[ "$pg_stellar" =~ ^S[A-Z2-7]{55}$ ]]; then
  pg_stellar_state=ok
else
  pg_stellar_state=malformed
fi

pg_root="${BASH_SOURCE[0]%/*}"
[ "$pg_root" = "${BASH_SOURCE[0]}" ] && pg_root=.
if ! command -v python3 >/dev/null 2>&1; then
  builtin printf '\n== preflight\nFAIL preflight: python3 not found\n' >&2
  exit 1
fi

# `builtin printf` runs inside the forked subshell: no exec, no argv entry,
# and the pipe is filled before Python reads it.
exec python3 -I -B "$pg_root/playground.py" "--stellar-secret=$pg_stellar_state" \
  3< <(builtin printf '%s' "$pg_admin") \
  4< <(builtin printf '%s' "$pg_pix") \
  5< <(builtin printf '%s' "$pg_stellar")
