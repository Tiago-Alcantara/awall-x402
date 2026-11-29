import { purgeUsageEvents, type Database } from "@awall/ledger";

/**
 * Apply the raw-event retention.
 *
 * This is the one operation behind both callers that need it: the in-process
 * hourly timer the gateway starts with, and the internal task a scheduler
 * (Coolify's Scheduled Tasks, cron) runs inside the container. It goes
 * straight to the ledger, so it never calls — and never needs — the HTTP
 * `POST /awall/maintenance/purge` that the read-only control plane refuses.
 *
 * @param db - Ledger connection.
 * @param retentionMs - How long raw `usage_events` are kept. Rollups stay.
 * @param now - Clock override, milliseconds.
 * @returns How many rows were deleted.
 */
export async function runUsageRetention(
  db: Database,
  retentionMs: number,
  now: number = Date.now(),
): Promise<number> {
  return purgeUsageEvents(db, new Date(now - retentionMs));
}
