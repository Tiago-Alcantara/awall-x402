import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Credit is an append-only ledger; `identities.credit_balance` is a projection.
 * No code path writes the balance without inserting the matching `credit_ledger`
 * row in the same transaction. See docs/04-modelo-dados.md.
 *
 * Money and credits are integers or integer strings, never floats. `abuse_score`
 * and `multiplier` are the only `real` columns: they are ratios, not money.
 */

/** Who consumes the API. */
export const identities = pgTable(
  "identities",
  {
    /** `idt_` + nanoid. */
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    /** SHA-256 of the API key; never the key itself. */
    apiKeyHash: text("api_key_hash"),
    /** Stellar address when known: `G…`/`C…` (56 chars) or `M…` muxed (69). */
    wallet: text("wallet"),
    /** Hash of IP + ASN + User-Agent. */
    fingerprint: text("fingerprint"),
    /** 0..1, exponential moving average. */
    abuseScore: real("abuse_score").notNull().default(0),
    /** Materialized balance, only ever updated together with a ledger entry. */
    creditBalance: bigint("credit_balance", { mode: "bigint" }).notNull().default(sql`0`),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("identities_api_key_hash_key")
      .on(table.apiKeyHash)
      .where(sql`${table.apiKeyHash} is not null`),
    uniqueIndex("identities_wallet_key")
      .on(table.wallet)
      .where(sql`${table.wallet} is not null`),
    uniqueIndex("identities_fingerprint_key")
      .on(table.fingerprint)
      .where(sql`${table.fingerprint} is not null`),
  ],
);

/** One row per request. Source of the dashboard and of the impact metric. */
export const usageEvents = pgTable(
  "usage_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    identityId: text("identity_id")
      .notNull()
      .references(() => identities.id),
    method: text("method").notNull(),
    /** Policy pattern that matched, not the raw path. */
    route: text("route").notNull(),
    /** Credits charged. */
    credits: integer("credits").notNull(),
    /** `allow_free` | `allow_credit` | `payment_required` | `refunded`. */
    decision: text("decision").notNull(),
    originStatus: integer("origin_status"),
    latencyMs: integer("latency_ms"),
    /** Hash of method + path + query + body, to spot duplicates. */
    requestHash: text("request_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("usage_events_identity_created_idx").on(table.identityId, table.createdAt.desc()),
    index("usage_events_created_idx").on(table.createdAt.desc()),
  ],
);

/** Payment terms issued in a 402. Lives for 15 minutes. */
export const offers = pgTable("offers", {
  /** `ofr_` + nanoid, surfaced as `extra.offerId`. */
  id: text("id").primaryKey(),
  identityId: text("identity_id")
    .notNull()
    .references(() => identities.id),
  /** Credits the payment buys. */
  packCredits: integer("pack_credits").notNull(),
  /** Atomic units of USDC with 7 decimals, as an integer string. */
  priceUsdcAtomic: text("price_usdc_atomic").notNull(),
  /** Atomic units of XLM with 7 decimals, as an integer string. */
  priceXlmAtomic: text("price_xlm_atomic").notNull(),
  priceBrlCents: integer("price_brl_cents").notNull(),
  /** Abuse multiplier applied to the base price. */
  multiplier: real("multiplier").notNull().default(1),
  /** CAIP-2, e.g. `stellar:testnet`. */
  network: text("network").notNull(),
  /** USDC SEP-41 contract (`C…`). */
  asset: text("asset").notNull(),
  /** Native XLM Stellar Asset Contract (`C…`). */
  xlmAsset: text("xlm_asset").notNull(),
  /** Receiving wallet, or `merchant` on the Pix rail. */
  payTo: text("pay_to").notNull(),
  /** `{exact,pix}`. */
  rails: text("rails").array().notNull(),
  /**
   * Stellar asset codes (`usdc` | `xlm`) the `exact` rail of this offer
   * announced, from the policy's `payment.exact_assets`. Settlement only
   * accepts an asset that is in this set, so a restricted offer keeps refusing
   * the others even if the policy is replaced while it is pending.
   */
  exactAssets: text("exact_assets").array().notNull().default(["usdc", "xlm"]),
  pixChargeId: text("pix_charge_id"),
  /** Pix copy-and-paste code. */
  pixBrCode: text("pix_br_code"),
  /** `pending` | `paid` | `expired` | `canceled`. */
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Actual settlement, on either rail. */
export const payments = pgTable("payments", {
  /** `pay_` + nanoid. */
  id: text("id").primaryKey(),
  offerId: text("offer_id")
    .notNull()
    .references(() => offers.id),
  /** `exact` | `pix`. */
  rail: text("rail").notNull(),
  /** Atomic units (crypto) or centavos (Pix), as an integer string. */
  amount: text("amount").notNull(),
  asset: text("asset").notNull(),
  network: text("network").notNull(),
  /**
   * On-chain transaction hash, or `pix:<chargeId>`. The UNIQUE constraint is the
   * defense against a duplicate webhook and against a settle retry.
   */
  idempotencyKey: text("idempotency_key").notNull().unique(),
  /** Stellar hash, 64 hex characters. */
  txHash: text("tx_hash"),
  /** Payer address when there is one; empty on the Pix rail, by scheme decision. */
  payer: text("payer"),
  /** Raw `SettlementResponse`, kept for audit. */
  settleResponse: jsonb("settle_response"),
  /** `settled` | `failed` | `pending`. */
  status: text("status").notNull(),
  /** x402 error code. */
  errorReason: text("error_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only credit entries. `sum(delta_credits)` equals the identity balance. */
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    identityId: text("identity_id")
      .notNull()
      .references(() => identities.id),
    /** Positive on credit, negative on debit. */
    deltaCredits: bigint("delta_credits", { mode: "bigint" }).notNull(),
    /** `grant` | `debit` | `refund` | `expiry`. */
    reason: text("reason").notNull(),
    /** Set on `grant`. */
    paymentId: text("payment_id").references(() => payments.id),
    /** Set on `debit` and `refund`. */
    usageEventId: bigint("usage_event_id", { mode: "bigint" }).references(() => usageEvents.id),
    /** Resulting balance, for cross-checking. */
    balanceAfter: bigint("balance_after", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_ledger_identity_id_idx").on(table.identityId, table.id.desc()),
  ],
);

/**
 * Hourly aggregate of `usage_events`. Raw events are deleted after 7 days;
 * these rows stay, and the historical console reads them.
 */
export const usageRollups = pgTable(
  "usage_rollups",
  {
    identityId: text("identity_id")
      .notNull()
      .references(() => identities.id),
    route: text("route").notNull(),
    hour: timestamp("hour", { withTimezone: true }).notNull(),
    requests: integer("requests").notNull(),
    credits: integer("credits").notNull(),
    /** Credits served from a paid balance (`allow_credit`). */
    paidCredits: integer("paid_credits").notNull(),
  },
  (table) => [
    uniqueIndex("usage_rollups_identity_route_hour").on(
      table.identityId,
      table.route,
      table.hour,
    ),
  ],
);

/** A policy applied from the console. The active row wins over the YAML file. */
export const policyVersions = pgTable("policy_versions", {
  id: text("id").primaryKey(),
  content: jsonb("content").notNull(),
  contentHash: text("content_hash").notNull(),
  appliedBy: text("applied_by").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only trail of administrative actions. Price changes are financial. */
export const adminAudit = pgTable("admin_audit", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  action: text("action").notNull(),
  actor: text("actor").notNull(),
  payload: jsonb("payload").notNull(),
  result: text("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A person who signs in to the operator console.
 *
 * The password follows the rule the API key already follows: only the hash is
 * persisted. `disabled_at` revokes access without deleting the row, so the
 * audit trail keeps pointing at a username that still resolves.
 */
export const consoleUsers = pgTable("console_users", {
  /** `usr_` + nanoid. */
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  /** argon2id, in PHC string format. Never the password itself. */
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Null until the first successful sign-in. */
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  /** Null while the user may sign in. Set to revoke, never to delete. */
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
});

/**
 * One row per console sign-in.
 *
 * Only the SHA-256 of the session token is stored, the same way `identities`
 * keeps the API key: a dump of this table hands over no live session. The
 * clear value exists in the `HttpOnly` cookie and nowhere else.
 */
export const consoleSessions = pgTable(
  "console_sessions",
  {
    /** `ses_` + nanoid. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => consoleUsers.id),
    /** SHA-256 of the session token, hex. Unique, so a digest maps to one row. */
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Null while the session is valid. Set on logout. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [index("console_sessions_user_id_idx").on(table.userId, table.createdAt.desc())],
);

/**
 * Testnet wallets minted by `POST /awall/playground/wallet`.
 *
 * Only the public key and the creation instant are ever written: the secret
 * leaves the process inside the HTTP response and nowhere else. The rows exist
 * to serve the instance's daily faucet cap, so the cap survives a restart.
 */
export const playgroundWallets = pgTable("playground_wallets", {
  /** Public key of the funded account, `G…`. The secret is never stored. */
  publicKey: text("public_key").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schema = {
  identities,
  usageEvents,
  offers,
  payments,
  creditLedger,
  usageRollups,
  policyVersions,
  adminAudit,
  consoleUsers,
  consoleSessions,
  playgroundWallets,
};

export type Identity = typeof identities.$inferSelect;
export type UsageEvent = typeof usageEvents.$inferSelect;
export type Offer = typeof offers.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type CreditLedgerEntry = typeof creditLedger.$inferSelect;
export type UsageRollup = typeof usageRollups.$inferSelect;
export type PolicyVersion = typeof policyVersions.$inferSelect;
export type AdminAuditEntry = typeof adminAudit.$inferSelect;
export type ConsoleUser = typeof consoleUsers.$inferSelect;
export type ConsoleSession = typeof consoleSessions.$inferSelect;
export type PlaygroundWallet = typeof playgroundWallets.$inferSelect;
