/**
 * Proof for 0023: finished checkout history survives the upgrade, and the
 * migration refuses to run while a checkout still holds stock or oil under the
 * 0017 rules, because the new routines could not settle those holds.
 */
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(currentDirectory, "../drizzle");
const adminUrl = requireDisposableTestDatabaseUrl();
const databaseNames = ["perfume_aura_phase26_upgrade"] as const;

function urlFor(name: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return requireDisposableTestDatabaseUrl(url.toString());
}

function quoted(name: string): string {
  assert.match(name, /^perfume_aura_phase26_[a-z]+$/);
  return `"${name}"`;
}

async function migrateAt(url: string, folder = migrationsFolder): Promise<void> {
  const pool = new Pool({ connectionString: url, max: 1, application_name: "perfume-aura-phase26-test" });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

async function folderThrough(index: number): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "perfume-aura-phase26-through-"));
  await mkdir(join(directory, "meta"));
  const journal = JSON.parse(
    await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8"),
  ) as { entries: Array<{ idx: number; tag: string }> };
  const entries = journal.entries.filter((entry) => entry.idx <= index);
  await writeFile(
    join(directory, "meta/_journal.json"),
    `${JSON.stringify({ ...journal, entries }, null, 2)}\n`,
  );
  for (const entry of entries) {
    await copyFile(join(migrationsFolder, `${entry.tag}.sql`), join(directory, `${entry.tag}.sql`));
  }
  return directory;
}

describe("make-at-sale checkout migration (0023)", () => {
  const adminPool = new Pool({ connectionString: adminUrl, max: 1, application_name: "perfume-aura-phase26-admin" });
  let through0022 = "";

  before(async () => {
    through0022 = await folderThrough(22);
    for (const name of databaseNames) {
      await adminPool.query(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`);
      await adminPool.query(`CREATE DATABASE ${quoted(name)}`);
    }
  });

  after(async () => {
    for (const name of databaseNames) {
      await adminPool.query(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`);
    }
    await adminPool.end();
    await rm(through0022, { recursive: true, force: true });
  });

  it("waits for open checkout holds, then keeps released history", async () => {
    const url = urlFor(databaseNames[0]);
    await migrateAt(url, through0022);
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      await pool.query(`
        WITH product AS (
          INSERT INTO products (name, slug) VALUES ('Upgrade', 'upgrade') RETURNING id
        ), variant AS (
          INSERT INTO product_variants (product_id, sku, size_ml, cost_cents, retail_cents, quantity_on_hand, qty_reserved)
          SELECT id, 'UPGRADE-50', 50, 100, 200, 5, 2 FROM product RETURNING id
        ), cart AS (
          INSERT INTO commerce_carts (token_digest, expires_at) VALUES ('upgrade', now()) RETURNING id
        ), checkout AS (
          INSERT INTO checkout_sessions (cart_id, token_digest, request_id, payload_digest, expires_at)
          SELECT id, 'upgrade', gen_random_uuid(), 'upgrade', now() FROM cart RETURNING id
        )
        INSERT INTO stock_reservations (checkout_session_id, variant_id, quantity, expires_at)
        SELECT checkout.id, variant.id, 2, now() FROM checkout, variant
      `);

      await assert.rejects(
        () => migrateAt(url),
        (error: unknown) => {
          const cause = (error as { cause?: { code?: unknown; message?: string } }).cause
            ?? (error as { code?: unknown; message?: string });
          return cause.code === "55000"
            && /Settle or release every active checkout reservation/.test(cause.message ?? "");
        },
      );
      const before = await pool.query<{ table: string | null }>(
        "SELECT to_regclass('public.supply_reservations')::text AS table",
      );
      assert.equal(before.rows[0]?.table, null);

      await pool.query("UPDATE stock_reservations SET status = 'released'");
      await pool.query("UPDATE product_variants SET qty_reserved = 0");
      await migrateAt(url);

      const reservations = await pool.query(
        "SELECT quantity, make_quantity, make_oil_ml, make_base_ml, status::text FROM stock_reservations",
      );
      assert.deepEqual(reservations.rows, [
        { quantity: 2, make_quantity: 0, make_oil_ml: 0, make_base_ml: 0, status: "released" },
      ]);
      const supplies = await pool.query<{ held: string }>(
        "SELECT count(*) FILTER (WHERE reserved_quantity <> 0)::text AS held FROM supply_items",
      );
      assert.equal(supplies.rows[0]?.held, "0");
    } finally {
      await pool.end();
    }
  });
});
