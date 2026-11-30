#!/bin/sh
# Seed the throwaway demo console user on the Coolify deploy.
#
# The console's one-click "Entrar na demonstração" button bakes a published
# credential into the public bundle, and somebody has to create that user in
# the database: create-user is interactive and the API exposes no signup.
# This service reads the same VITE_DEMO_USERNAME/VITE_DEMO_PASSWORD the bundle
# was built with, so the seeded user and the baked credential can never drift.
#
# Idempotent on purpose: redeploys hit "username already taken" and succeed,
# a missing credential is a no-op, and any other failure stays loud (exit 1)
# so a silently broken login never ships.
set -u

if [ -z "${DEMO_USERNAME:-}" ] || [ -z "${DEMO_PASSWORD:-}" ]; then
  exit 0
fi

out=$(printf '%s\n' "$DEMO_PASSWORD" | pnpm --filter @awall/gateway create-user "$DEMO_USERNAME" 2>&1) && {
  printf '%s\n' "$out"
  exit 0
}

printf '%s\n' "$out" | grep -q "already taken" && exit 0
printf '%s\n' "$out" >&2
exit 1
