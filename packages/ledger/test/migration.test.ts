import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { MIGRATIONS_FOLDER, schema } from "../src/index.js";

type JournalEntry = { idx: number; when: number; tag: string };

type Journal = { entries: JournalEntry[] };

function journal(): Journal {
  return JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as Journal;
}

/**
 * Replay the SQL of the journal entries before `lastIdx` by hand, then mark
 * them applied in `drizzle.__drizzle_migrations`, so the state equals a real
 * database that stopped at that migration.
 */
async function replayThrough(client: PGlite, entries: JournalEntry[], lastIdx: number): Promise<void> {
  const past = entries.filter((entry) => entry.idx <= lastIdx);
  for (const entry of past) {
    await client.exec(readFileSync(join(MIGRATIONS_FOLDER, `${entry.tag}.sql`), "utf8"));
  }
  await client.exec(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.exec(
    `CREATE TABLE "drizzle"."__drizzle_migrations" (
      "id" serial PRIMARY KEY,
      "hash" text NOT NULL,
      "created_at" bigint
    )`,
  );
  for (const entry of past) {
    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
      [entry.tag, entry.when],
    );
  }
}

describe("migrations", () => {
  it("keeps journal timestamps strictly increasing, so none is skipped", () => {
    const whens = journal().entries.map((entry) => entry.when);
    for (let i = 1; i < whens.length; i += 1) {
      expect(whens[i]).toBeGreaterThan(whens[i - 1] ?? 0);
    }
  });

  it("keeps journal entries unique and aligned with the SQL files", () => {
    const entries = journal().entries;
    // Two migrations sharing an idx, a when or a tag makes the migrator skip
    // one of them silently, the collision 0004_faulty_unus had with
    // 0004_naive_wilson_fisk.
    expect(new Set(entries.map((entry) => entry.idx)).size).toBe(entries.length);
    expect(new Set(entries.map((entry) => entry.when)).size).toBe(entries.length);
    expect(new Set(entries.map((entry) => entry.tag)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(() => readFileSync(join(MIGRATIONS_FOLDER, `${entry.tag}.sql`))).not.toThrow();
    }
  });

  it("applies every migration on a clean database, both 0004 and 0005 included", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    // 0004_naive_wilson_fisk added offers.exact_assets; 0005_faulty_unus added
    // playground_wallets. A skipped migration leaves one of them missing.
    const tables = await client.query<{ table_name: string }>(
      `SELECT "table_name" FROM "information_schema"."tables" WHERE "table_name" = 'playground_wallets'`,
    );
    expect(tables.rows).toHaveLength(1);
    const columns = await client.query<{ column_name: string }>(
      `SELECT "column_name" FROM "information_schema"."columns"
       WHERE "table_name" = 'offers' AND "column_name" = 'exact_assets'`,
    );
    expect(columns.rows).toHaveLength(1);

    await client.close();
  });

  it("applies 0004 on a database that already ran 0003, keeping old offers", async () => {
    const client = new PGlite();
    const entries = journal().entries;
    await replayThrough(client, entries, 3);

    // An offer issued before the column existed, on the 0003 schema.
    await client.query(
      `INSERT INTO "identities" ("id", "kind", "api_key_hash") VALUES ('idt_old', 'api_key', 'hash_old')`,
    );
    await client.query(
      `INSERT INTO "offers" (
        "id", "identity_id", "pack_credits", "price_usdc_atomic", "price_xlm_atomic",
        "price_brl_cents", "multiplier", "network", "asset", "xlm_asset", "pay_to",
        "rails", "status", "expires_at"
      ) VALUES (
        'ofr_old', 'idt_old', 10000, '5000000', '50000000',
        290, 1.5, 'stellar:testnet', 'CUSDC', 'CXLM', 'GPAY',
        '{exact,pix}', 'pending', now() + interval '15 minutes'
      )`,
    );

    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const rows = await client.query<{
      id: string;
      identity_id: string;
      multiplier: number;
      exact_assets: string[];
    }>(`SELECT "id", "identity_id", "multiplier", "exact_assets" FROM "offers" WHERE "id" = 'ofr_old'`);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      id: "ofr_old",
      identity_id: "idt_old",
      multiplier: 1.5,
      // Backfilled with what the offer announced before the column existed.
      exact_assets: ["usdc", "xlm"],
    });

    await client.close();
  });
});
