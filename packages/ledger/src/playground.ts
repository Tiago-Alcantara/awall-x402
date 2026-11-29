import { count, gte } from "drizzle-orm";
import type { Database } from "./db.js";
import { playgroundWallets } from "./schema.js";

/**
 * Serialize cap reservations within the process.
 *
 * The gateway runs as a single instance — the same documented cut that keeps
 * the free-quota bucket in memory — so a promise chain is enough to stop two
 * concurrent calls from reading the same daily count and both writing past
 * the cap.
 */
let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job);
  queue = next.catch(() => undefined);
  return next;
}

export type ReservePlaygroundWalletResult = { ok: true } | { ok: false; reason: "daily_cap" };

/**
 * Take one slot of the instance's daily wallet cap and record the public key.
 *
 * Count and insert run in one transaction behind the in-process queue, so the
 * cap holds under concurrent calls. The caller reserves before the faucet is
 * contacted, so a funding that fails still consumed one of the attempts the
 * cap exists to bound.
 *
 * @param db - Connection or open transaction.
 * @param input - Public key to record, the daily cap and the day start.
 * @returns Whether the slot was taken.
 */
export async function reservePlaygroundWallet(
  db: Database,
  input: { publicKey: string; dailyCap: number; dayStart: Date },
): Promise<ReservePlaygroundWalletResult> {
  return serialized(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({ created: count() })
        .from(playgroundWallets)
        .where(gte(playgroundWallets.createdAt, input.dayStart));
      if ((row?.created ?? 0) >= input.dailyCap) return { ok: false, reason: "daily_cap" };
      await tx
        .insert(playgroundWallets)
        .values({ publicKey: input.publicKey })
        .onConflictDoNothing();
      return { ok: true };
    }),
  );
}
