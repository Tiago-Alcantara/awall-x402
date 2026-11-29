#!/usr/bin/env bash
# Edge upload refusals end to end: the shipped Caddy files in a real Caddy
# container, in front of a real gateway, over real client sockets.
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
# EDGE_FRONT selects what the client socket talks to:
#
#   caddy    (default) the standard deploy: deploy/Caddyfile + site.caddy,
#            Caddy published on EDGE_PORT.
#   traefik  the Coolify chain: Traefik (TRAEFIK_IMAGE) in front of
#            deploy/Caddyfile.coolify + site.caddy, with plain HTTP on
#            EDGE_PORT and TLS (Traefik's self-signed default certificate)
#            on EDGE_TLS_PORT. The HTTP/1.1 probes run on EDGE_PORT and the
#            HTTP/2 probes (edge-upload-probe-h2.mjs) on EDGE_TLS_PORT.
#            TRAEFIK_ARGS adds static options to Traefik, so an entrypoint
#            setting can be tried without editing this file.
#
# Needs Docker and the workspace node_modules installed (the gateway runs in
# a node:24 container with the repository mounted). Tears everything down on
# exit.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EDGE_PORT="${EDGE_PORT:-8480}"
EDGE_TLS_PORT="${EDGE_TLS_PORT:-8443}"
EDGE_FRONT="${EDGE_FRONT:-caddy}"
TRAEFIK_IMAGE="${TRAEFIK_IMAGE:-traefik:v3.2}"
TRAEFIK_ARGS="${TRAEFIK_ARGS:-}"
MAX_BODY_BYTES="${MAX_BODY_BYTES:-1024}"
GATEWAY_READ_TIMEOUT_MS="${GATEWAY_READ_TIMEOUT_MS:-1500}"
case "$EDGE_FRONT" in
  caddy) DEFAULT_MAIN="$ROOT/deploy/Caddyfile" ;;
  traefik) DEFAULT_MAIN="$ROOT/deploy/Caddyfile.coolify" ;;
  *) echo "EDGE_FRONT must be caddy or traefik" >&2; exit 2 ;;
esac
# The shipped pair by default; point these at a pre-fix pair to watch the
# same probes stall without the edge changes.
CADDY_MAIN="${CADDY_MAIN:-$DEFAULT_MAIN}"
CADDY_SITE="${CADDY_SITE:-$ROOT/deploy/site.caddy}"
NET="awall-edge-proof-net"
GW_NAME="awall-edge-proof-gw"
CADDY_NAME="awall-edge-proof-caddy"
TRAEFIK_NAME="awall-edge-proof-traefik"
WORK="$(mktemp -d)"

cleanup() {
  docker rm -f "$TRAEFIK_NAME" "$CADDY_NAME" "$GW_NAME" >/dev/null 2>&1 || true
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

caddy_ports=(-p "$EDGE_PORT:80")
[ "$EDGE_FRONT" = "traefik" ] && caddy_ports=()
echo "== starting Caddy with $(basename "$CADDY_MAIN")"
docker run -d --name "$CADDY_NAME" --network "$NET" --network-alias caddy \
  "${caddy_ports[@]}" \
  -e AWALL_DOMAIN=":80" \
  -e AWALL_MAX_BODY_BYTES="$MAX_BODY_BYTES" \
  -e AWALL_EDGE_READ_BODY_TIMEOUT=15s \
  -v "$CADDY_MAIN:/etc/caddy/Caddyfile:ro" \
  -v "$CADDY_SITE:/etc/caddy/site.caddy:ro" \
  caddy:2 >/dev/null

if [ "$EDGE_FRONT" = "traefik" ]; then
  # Every request to Caddy, the route Coolify generates for the caddy
  # service, with nothing else in between.
  cat >"$WORK/traefik-dynamic.yml" <<'EOF'
http:
  routers:
    awall:
      rule: "PathPrefix(`/`)"
      entryPoints: [web]
      service: caddy
    awall-tls:
      rule: "PathPrefix(`/`)"
      entryPoints: [websecure]
      service: caddy
      tls: {}
  services:
    caddy:
      loadBalancer:
        servers:
          - url: "http://caddy:80"
EOF
  echo "== starting $TRAEFIK_IMAGE on :$EDGE_PORT in front of Caddy ${TRAEFIK_ARGS:+($TRAEFIK_ARGS)}"
  # shellcheck disable=SC2086 # TRAEFIK_ARGS is a list of flags on purpose
  docker run -d --name "$TRAEFIK_NAME" --network "$NET" \
    -p "$EDGE_PORT:80" -p "$EDGE_TLS_PORT:443" \
    -v "$WORK/traefik-dynamic.yml:/etc/traefik/dynamic.yml:ro" \
    "$TRAEFIK_IMAGE" \
    --entryPoints.web.address=:80 \
    --entryPoints.websecure.address=:443 \
    --providers.file.filename=/etc/traefik/dynamic.yml \
    $TRAEFIK_ARGS >/dev/null
fi

echo "== waiting for the edge"
# A 502 means the edge is up but the gateway is still booting. The gateway's
# own policy deny is a 404 with a JSON body naming the path; Traefik answers
# a plain-text 404 of its own until its router is loaded, so the status
# alone does not prove the whole path.
ready=""
for _ in $(seq 1 120); do
  body="$(curl -s "http://127.0.0.1:$EDGE_PORT/v1/health" 2>/dev/null || true)"
  case "$body" in *'"path":"/v1/health"'*) ready=1; break ;; esac
  sleep 0.5
done
[ -n "$ready" ] || { docker logs "$GW_NAME" --tail 20 >&2; fail "edge never answered"; }

status=0
echo "== probing over real client sockets, HTTP/1.1 ($EDGE_FRONT front)"
node "$ROOT/scripts/edge-upload-probe.mjs" "$EDGE_PORT" || status=1
if [ "$EDGE_FRONT" = "traefik" ]; then
  echo "== probing over TLS, HTTP/2 ($EDGE_FRONT front)"
  node "$ROOT/scripts/edge-upload-probe-h2.mjs" "$EDGE_TLS_PORT" || status=1
fi
[ "$status" = 0 ] || fail "at least one probe failed"
echo "== done"
