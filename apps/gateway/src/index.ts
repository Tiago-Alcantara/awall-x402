import { serve } from "@hono/node-server";
import { AbacatePayClient } from "@awall/pix";
import { loadPolicy, policySchema } from "@awall/policy";
import { FacilitatorClient, HorizonChainReader } from "@awall/settlement";
import { activePolicyVersion } from "@awall/ledger";
import { createHorizonTestnet } from "@awall/testnet";
import { createApp } from "./app.js";
import {
  GatewayConfigError,
  readConfig,
  withDeploymentOrigin,
  type GatewayConfig,
} from "./config.js";
import { openDatabase } from "./db.js";
import { errorLabel, log } from "./log.js";
import { runUsageRetention } from "./maintenance.js";
import { SharedQuota } from "./quota.js";
import { RedisBucketBackend } from "./redis.js";

/**
 * Read the configuration, or refuse to start.
 *
 * An incomplete pubnet configuration is an operator mistake, not a crash: it
 * leaves with the names of the missing variables instead of a stack trace.
 *
 * @returns Validated configuration.
 */
function loadConfig(): GatewayConfig {
  try {
    return readConfig();
  } catch (error: unknown) {
    if (!(error instanceof GatewayConfigError)) throw error;
    log({
      msg: "gateway refused to start: incomplete configuration",
      network: error.network,
      missing: error.missing,
    });
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}

const config = loadConfig();
const yaml = loadPolicy(config.policyPath);
const db = await openDatabase(config.databaseUrl);

const active = await activePolicyVersion(db);
let policy = yaml;
let policySource: "yaml" | "override" = "yaml";
if (active) {
  const parsed = policySchema.safeParse(active.content);
  if (parsed.success) {
    policy = parsed.data;
    policySource = "override";
  } else {
    log({ msg: "active policy failed validation, keeping yaml", versionId: active.id });
  }
}

// A deployment addresses the application by its own hostname, which the policy
// file in the repository cannot know. The override keeps one policy file usable
// in development and in a deployment; `PUT /awall/policy` applies the same rule.
const unpinnedOrigin = policy.origin;
policy = withDeploymentOrigin(policy, config);
const originPinned = policy.origin !== unpinnedOrigin;

if (!config.payTo) {
  log({ msg: "STELLAR_PAY_TO is empty: the exact rail will advertise an empty payTo" });
}

// The gateway appends /pay/<offerId> itself, so the variable is the console
// origin, not the checkout page. Getting this wrong breaks every Pix link,
// and the only visible symptom is a 404 on a URL the client already has.
if (/\/pay$/.test(config.checkoutBaseUrl)) {
  log({
    msg: "AWALL_CHECKOUT_BASE_URL ends in /pay: checkout links will repeat it",
    checkoutBaseUrl: config.checkoutBaseUrl,
  });
}

const facilitator = new FacilitatorClient({
  baseUrl: config.facilitatorUrl,
  timeoutMs: config.facilitatorTimeoutMs,
});
// Horizon is the source of truth for payments the facilitator broadcast but
// could not confirm: their signatures fail `/verify` once consumed on-chain.
const chain = new HorizonChainReader({
  horizonUrl: config.horizonUrl,
  timeoutMs: config.facilitatorTimeoutMs,
});
const pix = config.abacatePayApiKey
  ? new AbacatePayClient({ apiKey: config.abacatePayApiKey, timeoutMs: config.facilitatorTimeoutMs })
  : null;
const quota = config.redisUrl ? new SharedQuota(new RedisBucketBackend(config.redisUrl)) : undefined;
// Building the adapter costs no I/O; the playground route refuses to run
// outside stellar:testnet before it is ever used.
const testnet = createHorizonTestnet({
  horizonUrl: config.horizonUrl,
  friendbotUrl: config.friendbotUrl,
});

const app = createApp(config, policy, {
  db,
  facilitator,
  chain,
  pix,
  testnet,
  policySource,
  ...(quota ? { quota } : {}),
});

serve({ fetch: app.fetch, port: config.port });
// Host and port only: an origin URL can carry credentials in its userinfo,
// path or query, and no secret goes to the log.
log({
  msg: "gateway listening",
  port: config.port,
  originHost: new URL(policy.origin).host,
  originPinned,
  network: config.network,
  database: config.databaseUrl ? "postgres" : "pglite",
});

if (config.adminPort && config.adminPort !== config.port) {
  serve({ fetch: app.fetch, port: config.adminPort });
  log({ msg: "control plane listening", port: config.adminPort });
}

// The same retention the scheduled task runs: in-process so the playground
// keeps its bound even where no scheduler is configured.
setInterval(() => {
  runUsageRetention(db, config.usageRetentionMs)
    .then((deleted) => {
      if (deleted > 0) log({ msg: "purged usage events", deleted });
    })
    .catch((error: unknown) => {
      log({ msg: "usage purge failed", error: errorLabel(error) });
    });
}, 60 * 60 * 1000).unref();
