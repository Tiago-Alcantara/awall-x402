# Deploy

The stack in `docker-compose.yml` is the deploy shape: Postgres, the protected
application, the gateway, the console and Caddy in front of all of it. One
image (`Dockerfile`) runs every Node process; compose overrides the command per
service.

The console is a static bundle: the `console` service builds it into a shared
volume and exits — `docker compose ps` showing it as `Exited (0)` is the
expected state — and Caddy serves the files itself, so no `vite preview` runs
in production.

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
| landing | `http://localhost/` and `http://localhost/landing` serve the landing page |
| docs | `http://localhost/documentacao/` serves the technical documentation |
| console login | `http://localhost/login` asks for a username and a password, and signs in to the dashboard |
| checkout | `http://localhost/pay/<offerId>` serves the console |
| persistence | an offer read with `GET /awall/offers/<id>` still answers `202` after `docker compose restart gateway` |

Those were run on this stack before this file was written. The gateway
logs `"database":"postgres"` and `"originHost":"origin:8787"` at boot, which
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

## Deploy on Coolify

On a VPS where Coolify is installed, ports 80 and 443 belong to the Traefik
Coolify keeps, and it is the one terminating TLS. `docker-compose.yml` cannot
coexist with it: use `docker-compose.coolify.yml`, the same stack with the
`caddy` service listening on `:80` inside the compose network and trusting
the forwarded headers of the private Docker ranges (`Caddyfile.coolify`).

Validate the file before pushing it:

```bash
docker compose -f deploy/docker-compose.coolify.yml config
```

One Coolify behavior matters here: it injects `restart: unless-stopped` into
every service that does not declare a `restart` key, while the daemons
(`db`, `origin`, `gateway`, `caddy`) want exactly that. The `console` service
is a one-shot — it builds the bundle, copies it into the `console-dist`
volume and must exit — so it pins `restart: "no"` in the compose file
(quoted: bare `no` is YAML boolean `false`). Without it the service restarts
on every clean exit, rebuilds forever, and `caddy`'s
`depends_on: service_completed_successfully` is never satisfied. Any new
one-shot service added to this file needs the same pin.

A second Coolify behavior: relative bind mounts do not reach the repository.
Compose resolves a `./file` source against the application's storage
directory (`/data/coolify/applications/<uuid>/`), not the checkout, so a
repo file mounted that way arrives as an empty directory and the container
fails on it. The `caddy` service therefore builds `Dockerfile.caddy`, which
`COPY`s `Caddyfile.coolify` and `site.caddy` into the image — in its own
Dockerfile, because a stage inside `Dockerfile` would become the default
image of every service that builds it without a `target`. Any new config
file the edge needs must be `COPY`ed there — never mounted. This does not affect `docker-compose.yml`, where the mounts
resolve against the checkout normally.

### Creating the resource

1. In the project and environment, **+ New**, pick the git repository.
2. Under **General > Build pipeline**, choose **Compose** as the build
   strategy.
3. Set **Base Directory** to `/deploy` and **Docker Compose Location** to
   `/docker-compose.coolify.yml`. The build context (`..`) resolves from the
   base directory.
4. Under **Domains**, add one domain for the `caddy` service:
   `https://<fqdn>:80` — the suffix is the port Caddy listens on inside the
   container, not the public port.
5. Fill the environment variables (below) and **Deploy**.

Only `caddy` gets a domain. Console, gateway, origin and Postgres stay
reachable by service name inside the resource network; none of them should
ever be public.

### Environment variables

Fill these in the resource's **Environment Variables** page. Every value
below with `<fqdn>` is the domain assigned to `caddy`.

| Variable | Value | Why |
| --- | --- | --- |
| `AWALL_ADMIN_TOKEN` | long random value | bearer token for `curl` access to `/awall/*`; no default |
| `AWALL_PUBLIC_BASE_URL` | `https://<fqdn>` | the public URL the gateway puts in payment terms |
| `AWALL_CHECKOUT_BASE_URL` | `https://<fqdn>` | where `extra.checkoutUrl` in the 402 points |
| `AWALL_CONSOLE_ORIGIN` | `https://<fqdn>` | CORS allowlist for the control plane |
| `VITE_AWALL_URL` | leave empty | empty means the console calls the gateway on its own origin |
| `POSTGRES_PASSWORD` | long random value | **required**: the compose file has no fallback here, and `docker compose config` fails without it |
| `STELLAR_PAY_TO` | receiving account | needs the USDC trustline already created |
| `STELLAR_NETWORK` | `stellar:testnet` or `stellar:pubnet` | pubnet also requires `STELLAR_ASSET` and `X402_FACILITATOR_URL`, or the gateway refuses to start |
| `ABACATEPAY_API_KEY` | from AbacatePay | Pix rail; empty disables it |
| `ABACATEPAY_WEBHOOK_SECRET` | from AbacatePay | webhook signature check |
| `DATABASE_URL` | optional | defaults to the stack's Postgres; set it to use a managed one |
| `VITE_DEMO_USERNAME` / `VITE_DEMO_PASSWORD` | optional | swaps the login form for a one-click "Entrar na demonstração" button for judges; throwaway user only |
| `AWALL_ORIGIN` | optional | the real protected API; empty keeps the demo origin |
| `AWALL_POLICY` | `/app/awall.playground.yaml` on the playground | selects the policy file; see "Which policy each environment uses" below |
| `STELLAR_HORIZON_URL` / `STELLAR_FRIENDBOT_URL` | optional | only read by `POST /awall/playground/wallet`; unset keeps the testnet defaults |
| `AWALL_READONLY_CONTROL` | `0` or `1` | `1` makes admin writes (`PUT /awall/policy`, `POST /awall/maintenance/purge`) answer `403` while reads, login and stream tickets keep working — for a published demo credential on the public playground |

Do **not** set `AWALL_DOMAIN`: the file pins it to `:80`, and a hostname there
would make Caddy try to obtain a certificate on ports Traefik owns.

### After the first deploy

Run this over the public FQDN. It covers the routes the Docker build must
serve without the Vercel rules, plus the two things the proxy chain can
break: the `Secure` flag on the session cookie and the client IP behind
`X-Forwarded-For`.

```bash
BASE=https://<fqdn>

# landing at the root, and its bundle asset
curl -s "$BASE/" | grep -o "o 429 virou um preço"
curl -s -o /dev/null -w "%{http_code}\n" "$BASE$(curl -s "$BASE/" | grep -o '/assets/[^"]*\.js' | head -1)"

# technical documentation and one of its assets
curl -s "$BASE/documentacao/" | grep -o "Documentação técnica"
curl -s -o /dev/null -w "%{http_code}\n" "$BASE$(curl -s "$BASE/documentacao/" | grep -o '/documentacao/assets/[^"]*' | head -1)"

# console routes: login, the Fluxo tab on a direct refresh, checkout
curl -s -o /dev/null -w "login %{http_code}\n" "$BASE/login"
curl -s -o /dev/null -w "live %{http_code}\n" "$BASE/live"
curl -s -o /dev/null -w "flow %{http_code}\n" "$BASE/flow"
curl -s -o /dev/null -w "wallet %{http_code}\n" "$BASE/wallet"   # 200, the SPA, not the gateway's 404

# an offer from a real 402, then its checkout page
offer=$(curl -s -H "x-api-key: k" "$BASE/v1/search?q=x" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["accepts"][0]["extra"]["offerId"])')
curl -s -o /dev/null -w "checkout %{http_code}\n" "$BASE/pay/$offer"
curl -s -o /dev/null -w "offer %{http_code}\n" "$BASE/awall/offers/$offer"   # 202
```

The protected route answers `200` inside the free quota; run it until it
answers `402` to get the offer. Then the login, which is the check that the
HTTPS scheme survived Traefik → Caddy → gateway:

```bash
# 200 + Set-Cookie with Secure; without X-Forwarded-Proto the flag is missing
curl -si -c jar -X POST "$BASE/awall/auth/login" \
  -H "content-type: application/json" \
  -d '{"username":"<user>","password":"<pass>"}' | grep -i "set-cookie"

# authenticated SSE: ticket, then the live stream
ticket=$(curl -s -b jar -X POST "$BASE/awall/stats/stream-ticket" | python3 -c 'import json,sys; print(json.load(sys.stdin)["ticket"])')
curl -sN --max-time 5 -b jar "$BASE/awall/stats/stream?ticket=$ticket" | head -5
```

For the client IP, `GET /awall/identities` with the admin token should list a
new `idt_f_*` fingerprint per real client address — the fingerprint is a
hash, so the raw IP never needs to be logged. One anonymous fingerprint for
the whole world means the chain collapsed every client onto the proxy
address and `trusted_proxies` is not doing its job.

### Upload refusals behind Coolify's Traefik

`enable_full_duplex` in `Caddyfile.coolify` lets Caddy answer `413`/`408`
while a body is still arriving. On Coolify, Traefik sits in front of Caddy,
and Traefik never turns full duplex on: its source has no
`EnableFullDuplex` call in the proxy path (checked on master, 2026-11-25).
Over HTTP/1, Go's server under it does not write the response while the
proxy is still reading the request body to forward it. This holds even when
the backend answers at once and closes: a bare Node backend that replies
`413` without reading also got no status through to the client. No setting
on Caddy or the gateway can change this. So the refusal reaches the client
at different times depending on the protocol the client speaks to Traefik:

| Client to Traefik | When the refusal arrives | Measured locally (Traefik v3.2 and v3.7.20) |
| --- | --- | --- |
| HTTP/2 over TLS (browsers, curl on `https://`) | while the upload is open | `413` in ~60 ms declared; `408` in ~1.6 s streamed and drip |
| HTTP/1.1 (Node `fetch`, many SDKs, `curl --http1.1`) | only when the upload ends, or when Traefik's entrypoint `readTimeout` fires | no status in 5 s declared, 4 s chunked, 15 s drip |

Either way the gateway and Caddy stop reading at their own limits; the slow
connection is held by Traefik alone. What the operator controls is how long
Traefik holds it. Coolify's proxy sets no `respondingTimeouts`, so Traefik's
default `readTimeout` of 60 s applies. To bound it, add these two lines to
the proxy command in **Servers > (server) > Proxy > Configuration**, then
restart the proxy:

```yaml
      - '--entrypoints.http.transport.respondingTimeouts.readTimeout=20s'
      - '--entrypoints.https.transport.respondingTimeouts.readTimeout=20s'
```

An HTTP/1.1 client then gets the gateway's `413`/`408` no later than 20 s.
`readTimeout` bounds reading the request, not the response: an 8 s SSE
stream behind a 3 s `readTimeout` arrived whole over HTTP/1.1 and HTTP/2, so the
console's `/awall/stats/stream` is not cut. Keep the value above `AWALL_EDGE_READ_BODY_TIMEOUT` (15 s), which stays above
`AWALL_BODY_READ_TIMEOUT_MS` (10 s), so the semantic `408` is the gateway's.
The setting is per entrypoint, so it applies to **every** application behind
that Coolify proxy: choose a value above the slowest legitimate upload of any
of them. Restarting the proxy briefly takes every routed application
offline.

`EDGE_FRONT=traefik ../scripts/edge-upload-proof.sh` runs this chain locally
(Traefik in front of `Caddyfile.coolify`, HTTP/1.1 probes on plain HTTP and
HTTP/2 probes on TLS). Add `TRAEFIK_IMAGE=traefik:v3.7` to match Coolify's
image, and `TRAEFIK_ARGS="--entryPoints.web.transport.respondingTimeouts.readTimeout=3s"`
to see the bound: the declared and chunked probes then get `413`/`408` at
~3.0 s. The drip probe gets its `408` at the same moment, but reports FAIL
because Traefik closes the socket under its next write. This has not been verified yet on the real TLS chain of
the public deploy (issue #47).

## Demo login for a hackathon

A judge opening the console should not need a password. Create a throwaway
user, then build the console with its credentials:

```bash
docker compose exec gateway pnpm --filter @awall/gateway create-user demo
export VITE_DEMO_USERNAME=demo
export VITE_DEMO_PASSWORD=...           # the one you just typed
docker compose up -d --build console
```

On the Coolify compose there is no shell to `exec` into, so a `seed` one-shot
service does the same job: it runs `create-user` with the very
`VITE_DEMO_USERNAME`/`VITE_DEMO_PASSWORD` the bundle was built with, which
keeps the published credential and the stored user from ever drifting. It is
idempotent — "username already taken" is success — and stays silent when the
pair is unset, so a deployment without demo login needs no change.

The login screen then shows a single "Entrar na demonstração" button that
signs in with the embedded credentials in one click — no form. The values are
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

## Event retention

Raw usage events are kept for seven days (`../docs/08-dashboard.md`); the
hourly rollups are never deleted. The gateway applies the retention in
process once an hour, and a scheduler can run the same operation — in Coolify
a **Scheduled Task** on the `gateway` service, or a cron entry anywhere else:

```bash
pnpm --filter @awall/gateway purge-usage
```

Hourly (`0 * * * *`) is the suggested schedule. The command talks to Postgres
directly — `DATABASE_URL` is already in the service's environment — so it
never calls `POST /awall/maintenance/purge`, and it works unchanged while the
control plane runs read-only (`AWALL_READONLY_CONTROL=1`): the protected
endpoint stays locked.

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
- **`AWALL_MAX_BODY_BYTES`**: the same value feeds the gateway and the Caddy
  service, so the body bound is refused at the edge instead of only after a
  byte is proxied. Both compose files pass it, and
  `AWALL_BODY_READ_TIMEOUT_MS`, to the gateway, with the defaults written in
  the compose file: Caddy's `{$VAR:default}` only falls back when the
  variable is absent, and an empty value leaves Caddy unable to start. `AWALL_EDGE_READ_BODY_TIMEOUT` is the edge's backstop and
  stays above `AWALL_BODY_READ_TIMEOUT_MS`. `../scripts/edge-upload-proof.sh`
  shows the 413 and the 408 reaching the client mid-upload.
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
