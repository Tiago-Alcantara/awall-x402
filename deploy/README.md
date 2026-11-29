# Deploy

The stack in `docker-compose.yml` is the deploy shape: Postgres, the protected
application, the gateway, the console and Caddy in front of all of it. One
image (`Dockerfile`) runs every Node process; compose overrides the command per
service.

Nothing here holds a secret. Every value comes from the environment, and
`.env.example` at the repository root lists the names.

## Local run

```bash
cd deploy
AWALL_ADMIN_TOKEN=local-token docker compose up -d --build
```

Then, on `http://localhost`:

| What | Check |
| --- | --- |
| protected API | `curl -H "Authorization: Bearer k" "http://localhost/v1/search?q=x"` answers `200`, and `402` once the free quota is gone |
| control plane | `curl http://localhost/awall/stats/summary` answers `401`; with `Authorization: Bearer local-token` it answers `200` |
| console | `http://localhost/` serves the dashboard |
| console login | `http://localhost/login` asks for a username and a password |
| checkout | `http://localhost/pay/<offerId>` serves the console |
| persistence | an offer read with `GET /awall/offers/<id>` still answers `202` after `docker compose restart gateway` |

Those were run on this stack before this file was written. The gateway
logs `"database":"postgres"` and `"origin":"http://origin:8787"` at boot, which
is how you know it is not on PGlite and not pointed at the policy file's
localhost.

## First console user

Nobody can sign in until a user exists. The gateway service already holds
`DATABASE_URL`, so create it there:

```bash
cd deploy
docker compose exec gateway pnpm --filter @awall/gateway create-user ada
```

It asks for the password on standard input and refuses to take one as an
argument: an argument would land in the shell history and in the process list.
`AWALL_ADMIN_TOKEN` keeps working for the `curl` checks above, which is why the
examples in this file are unchanged.

## Public host with HTTPS

Point the DNS record at the machine, open 80 and 443, and set the domain:

```bash
cd deploy
export AWALL_DOMAIN=awall.example.com
export AWALL_ADMIN_TOKEN=...            # long random value
export AWALL_PUBLIC_BASE_URL=https://awall.example.com
export AWALL_CHECKOUT_BASE_URL=https://awall.example.com
export AWALL_CONSOLE_ORIGIN=https://awall.example.com
export VITE_AWALL_URL=https://awall.example.com
export STELLAR_PAY_TO=G...              # receiving account
docker compose up -d --build
```

Caddy obtains and renews the certificate on its own, because `AWALL_DOMAIN`
becomes the site address in the `Caddyfile`. Without it the site address is
`:80`, which is the local shape above. Port 80 has to stay reachable: that is
where the ACME challenge lands.

`AWALL_TRUST_PROXY=1` is already set for the gateway in compose, because Caddy
is the only thing in front of it and it is the one setting
`X-Forwarded-For`. Do not set it when something untrusted can reach the
gateway directly.

## Demo login for a hackathon

A judge opening the console should not need a password. Create a throwaway
user, then build the console with its credentials:

```bash
docker compose exec gateway pnpm --filter @awall/gateway create-user demo
export VITE_DEMO_USERNAME=demo
export VITE_DEMO_PASSWORD=...           # the one you just typed
docker compose up -d --build console
```

The login form then opens filled in and "Entrar" is one click. The values are
compiled into the public bundle, so anyone with the URL can sign in and use
the control plane, including editing the policy. Use it on a testnet deployment
with nothing real behind it, and take the two variables out (rebuild the
console) when the demo is over.

To publish that credential without publishing the right to change the policy
or purge events, run the gateway with `AWALL_READONLY_CONTROL=1`:

```bash
export AWALL_READONLY_CONTROL=1
docker compose up -d --build gateway
```

With the flag on, `PUT /awall/policy` and `POST /awall/maintenance/purge`
answer `403 {"error":"control_plane_readonly"}` for session and bearer alike,
while reads, login/logout and the SSE stream ticket keep working — the judge
sees the whole dashboard and changes nothing. Verify it before publishing the
URL: `curl -X PUT -H "Authorization: Bearer $AWALL_ADMIN_TOKEN" http://localhost/awall/policy`
must answer `403`. Never publish `AWALL_ADMIN_TOKEN` itself.

## Before calling it production

Read the checklist in `../docs/07-producao.md`. The items that bite first:

- **`DATABASE_URL`**: compose points at its own Postgres. A managed database is
  a URL change and nothing else; migrations run at boot.
- **`STELLAR_NETWORK=stellar:pubnet`**: the gateway then refuses to start
  unless `STELLAR_ASSET`, `STELLAR_PAY_TO` and `X402_FACILITATOR_URL` are set,
  because every remaining default is a testnet value.
- **Receiving account**: it needs the USDC trustline before anything settles,
  or settlement fails on the gateway's side.
- **`REDIS_URL`**: required before a second replica. Without it each replica
  grants the whole free quota; `../scripts/redis-replicas.sh` demonstrates
  both halves of that.
- **Admin token**: the control plane answers `401` for every route, read
  routes included, without it. There is no default.
- **The demo origin**: `origin` in compose is a stand-in. Point `AWALL_ORIGIN`
  at the real application and remove the service.

## Replacing the application

`AWALL_ORIGIN` overrides `origin` in `awall.yaml`, so one policy file works in
development and in a deployment. The policy file names `http://localhost:8787`,
which is correct on a laptop and wrong inside any container network.

The override holds for every policy the gateway puts in force: the file, a
stored override at boot, and a document applied with `PUT /awall/policy` or the
console. Reapplying a repository file therefore keeps the deployment's origin;
the `PUT` response says so with `originPinned: true`. To move a deployment to
another application, change `AWALL_ORIGIN` and restart; the `origin` inside the
document only decides when the variable is empty.

## Which policy each environment uses

The repository ships two policy files at the root, and `AWALL_POLICY` selects
which one the gateway loads:

| Environment | File | `AWALL_POLICY` |
| --- | --- | --- |
| local development and this compose stack | `awall.yaml` | `/app/awall.yaml` (the compose default) |
| public playground (the Coolify deployment a reviewer hits) | `awall.playground.yaml` | `/app/awall.playground.yaml` |

`awall.playground.yaml` is the demo policy with a one-request shared quota, so
a fresh identity sees the `402` on its second call. Its `exact` rail announces
XLM only — a friendbot-funded testnet account can pay without a USDC
trustline — and the gateway refuses USDC against those offers before the
facilitator is ever called. Routes and prices are identical in both files, so
the reviewer guide matches the local demo.

Set `AWALL_POLICY=/app/awall.playground.yaml` in the Coolify service's
environment. Both files are copied into the image (`COPY . .` in the
`Dockerfile`), so no build change is needed.

One caveat: a policy applied from the console is stored in Postgres and wins
over `AWALL_POLICY` at boot — the file is only the fallback when no override
exists. On a reused database volume the playground can come up under an older
policy than the one compose names. Check the **effective** policy, not just
the filename: `GET /awall/policy` (with the admin token) returns `source`
(`yaml` or `override`) and the document in force — confirm
`policy.payment.exact_assets` is `["xlm"]` and `policy.free_tier.credits` is
`1` before pointing a reviewer at it:

```bash
curl -H "Authorization: Bearer $AWALL_ADMIN_TOKEN" \
  http://localhost/awall/policy | jq '.source, .policy.payment, .policy.free_tier'
```

To reapply a policy, run it through the configuration flow — `PUT
/awall/policy` with the document as JSON, or the console's policy screen —
which stores it as the new active version, instead of relying on the volume
or the file alone. The file's `origin: http://localhost:8787` does not replace
the deployment's `AWALL_ORIGIN` (see above), so the converted file can be sent
as is. Then confirm the origin in force and the two-call sequence with a key
nobody has used: the first search is served, the second answers `402` with
`PAYMENT-REQUIRED`. A `502 origin_unreachable` on the first call means the
origin is wrong; stop there.

```bash
# From the repository root, after `pnpm install`: convert the file with the
# YAML parser the policy package already uses.
TOKEN="$AWALL_ADMIN_TOKEN"
pnpm --silent --filter @awall/policy exec node -e \
  'process.stdout.write(JSON.stringify(require("yaml").parse(require("fs").readFileSync(process.argv[1], "utf8"))))' \
  "$PWD/awall.playground.yaml" |
  curl -fsS -X PUT -H "Authorization: Bearer $TOKEN" \
    -H 'content-type: application/json' --data-binary @- \
    http://localhost/awall/policy | jq '.originPinned, .policy.origin'
curl -fsS -H "Authorization: Bearer $TOKEN" http://localhost/awall/policy |
  jq '.source, .policy.origin, .policy.payment.exact_assets, .policy.free_tier.credits'

KEY="check-$(date +%s)"
for i in 1 2; do
  curl -s -o /dev/null -w '%{http_code}\n' -H "x-api-key: $KEY" \
    'http://localhost/v1/search?q=x402'
done
# expected: 200, then 402
```
