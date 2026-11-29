import { createLedgerDatabase } from "@awall/ledger";
import { readConfig } from "../src/config.js";
import { errorLabel } from "../src/log.js";
import { runUsageRetention } from "../src/maintenance.js";

/**
 * Apply the usage-event retention once and exit.
 *
 * This is the command a scheduler runs inside the gateway container — a
 * Coolify Scheduled Task on the gateway service, or cron anywhere else. It
 * talks to Postgres directly, like `create-user` does: it never calls the
 * HTTP `POST /awall/maintenance/purge`, so it works unchanged while the
 * control plane runs read-only (`AWALL_READONLY_CONTROL=1`), and the
 * protected endpoint stays locked.
 *
 * Usage:
 *   pnpm --filter @awall/gateway purge-usage
 */

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}

function fail(line: string): never {
  process.stderr.write(`${line}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const config = readConfig();
  if (!config.databaseUrl) {
    fail(
      "purge-usage: DATABASE_URL is required. Without it the gateway runs on " +
        "an in-memory PGlite that disappears with the process, so there is " +
        "nothing for a scheduled task to purge.",
    );
  }
  const db = createLedgerDatabase(config.databaseUrl, 1);
  try {
    const deleted = await runUsageRetention(db, config.usageRetentionMs);
    out(`purged ${deleted} usage events older than ${config.usageRetentionMs}ms`);
  } finally {
    await db.$client.end();
  }
}

try {
  await main();
} catch (error: unknown) {
  // Driver code or error name only: a pg error message can carry the
  // connection string, and the connection string carries a password.
  fail(`purge-usage: failed (${errorLabel(error)})`);
}
