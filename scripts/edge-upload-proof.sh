#!/usr/bin/env bash
# Edge upload refusals end to end: the shipped deploy/Caddyfile in a real
# Caddy container, in front of a real gateway, over real client sockets.
#
# Without enable_full_duplex, Go's HTTP/1 server drains the request body
# before writing a response, so a 413 or 408 sits behind an upload that may
# never end — the client sees nothing until it stops sending. This script
# proves the shipped edge lets the refusal through while the client is still
# streaming:
#
#   1. a declared Content-Length over the limit is refused with 413 before
#      the body is sent;
#   2. a chunked body crossing the limit is refused mid-upload;
#   3. a slow drip inside the size limit is refused with the gateway's 408
#      mid-upload, relayed through Caddy.
#
# Needs Docker and the workspace node_modules installed (the gateway runs in
# a node:24 container with the repository mounted). Tears everything down on
# exit.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EDGE_PORT="${EDGE_PORT:-8480}"
MAX_BODY_BYTES="${MAX_BODY_BYTES:-1024}"
GATEWAY_READ_TIMEOUT_MS="${GATEWAY_READ_TIMEOUT_MS:-1500}"
# The shipped pair by default; point these at a pre-fix pair to watch the
# same probes stall without the edge changes.
CADDY_MAIN="${CADDY_MAIN:-$ROOT/deploy/Caddyfile}"
CADDY_SITE="${CADDY_SITE:-$ROOT/deploy/site.caddy}"
NET="awall-edge-proof-net"
GW_NAME="awall-edge-proof-gw"
CADDY_NAME="awall-edge-proof-caddy"
WORK="$(mktemp -d)"

cleanup() {
  docker rm -f "$CADDY_NAME" "$GW_NAME" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "   FAIL: $1" >&2
  exit 1
}

command -v docker >/dev/null || { echo "docker is required" >&2; exit 1; }

# A free POST route, so a body reaches the bounded read instead of a 404.
# The origin stays dead on purpose: the probes are refused before the proxy.
cat >"$WORK/policy.yaml" <<'EOF'
origin: http://127.0.0.1:59999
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
  - match: "POST /v1/echo"
    free: true
EOF

echo "== starting the gateway on the proof network"
docker network create "$NET" >/dev/null
docker run -d --name "$GW_NAME" --network "$NET" --network-alias gateway \
  -v "$ROOT:$ROOT" -v "$WORK:$WORK" -w "$ROOT" \
  -e AWALL_PORT=8402 \
  -e AWALL_POLICY="$WORK/policy.yaml" \
  -e AWALL_MAX_BODY_BYTES="$MAX_BODY_BYTES" \
  -e AWALL_BODY_READ_TIMEOUT_MS="$GATEWAY_READ_TIMEOUT_MS" \
  -e AWALL_ADMIN_TOKEN=edge-proof \
  node:24-bookworm-slim \
  sh -c 'corepack enable && pnpm --filter @awall/gateway start' >/dev/null

echo "== starting Caddy on :$EDGE_PORT with the shipped Caddyfile"
docker run -d --name "$CADDY_NAME" --network "$NET" \
  -p "$EDGE_PORT:80" \
  -e AWALL_DOMAIN=":80" \
  -e AWALL_MAX_BODY_BYTES="$MAX_BODY_BYTES" \
  -e AWALL_EDGE_READ_BODY_TIMEOUT=15s \
  -v "$CADDY_MAIN:/etc/caddy/Caddyfile:ro" \
  -v "$CADDY_SITE:/etc/caddy/site.caddy:ro" \
  caddy:2 >/dev/null

echo "== waiting for the edge"
# A Caddy 502 means the edge is up but the gateway is still booting; the 404
# below is the gateway's own policy deny, so it proves the whole path.
for _ in $(seq 1 120); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$EDGE_PORT/v1/health" 2>/dev/null || true)"
  if [ "$code" = "404" ]; then break; fi
  sleep 0.5
done
[ "${code:-000}" = "404" ] || { docker logs "$GW_NAME" --tail 20 >&2; fail "edge never answered"; }

echo "== probing over real client sockets"
node "$ROOT/scripts/edge-upload-probe.mjs" "$EDGE_PORT" || fail "edge-upload-probe.mjs $EDGE_PORT"
echo "== done"
