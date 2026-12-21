/**
 * Proof for 0022 (COM-ADR-035): shipping_serviceability carries one courier
 * value, per-PIN delivery days within 1..15, and the PIN's state and district.
 * The upgrade case starts from a populated 0021 database: legacy Delhivery/India
 * Post rows have no known state, so 0022 must deactivate them, not guess.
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
const databaseNames = ["perfume_aura_phase25_fresh", "perfume_aura_phase25_upgrade"] as const;

function urlFor(name: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return requireDisposableTestDatabaseUrl(url.toString());
}

function quoted(name: string): string {
  assert.match(name, /^perfume_aura_phase25_[a-z]+$/);
  return `"${name}"`;
}

async function migrateAt(url: string, folder = migrationsFolder): Promise<void> {
  const pool = new Pool({ connectionString: url, max: 1, application_name: "perfume-aura-phase25-test" });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

async function folderThrough(index: number): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "perfume-aura-phase25-through-"));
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

function violates(constraint: string, code = "23514"): (error: unknown) => boolean {
  return (error) => {
    const candidate = error as { code?: unknown; constraint?: unknown } | null;
    return Boolean(candidate && candidate.code === code && candidate.constraint === constraint);
  };
}

const insertPin = `INSERT INTO shipping_serviceability
  (postal_code, state_code, district, courier, delivery_min_business_days, delivery_max_business_days, active)
  VALUES ($1, $2, $3, $4, $5, $6, $7)`;

describe("Telangana serviceability migration (0022)", () => {
  const adminPool = new Pool({ connectionString: adminUrl, max: 1, application_name: "perfume-aura-phase25-admin" });
  let through0021 = "";

  before(async () => {
    through0021 = await folderThrough(21);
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
    await rm(through0021, { recursive: true, force: true });
  });

  it("enforces one courier, a known state, per-PIN days and an active row's courier and state", async () => {
    const url = urlFor(databaseNames[0]);
    await migrateAt(url);
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      const columns = await pool.query<{ column_name: string }>(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'shipping_serviceability' ORDER BY column_name
      `);
      assert.deepEqual(columns.rows.map((row) => row.column_name), [
        "active", "courier", "delivery_max_business_days", "delivery_min_business_days",
        "district", "postal_code", "state_code", "updated_at", "updated_by",
      ]);

      await pool.query(insertPin, ["500001", "TS", "Hyderabad", "shiprocket", 2, 4, true]);
      await pool.query(insertPin, ["500002", "TS", null, "manual", 1, 15, true]);
      await pool.query(insertPin, ["500003", "TS", null, "shiprocket", 5, 5, true]);
      // An inactive row may omit courier and state (a deactivated legacy row).
      await pool.query(insertPin, ["500004", null, null, null, 3, 7, false]);
      // The database admits any Indian state; the Telangana-only rule lives in
      // the shared validator and the storefront query, so widening needs no
      // migration.
      await pool.query(insertPin, ["400001", "MH", "Mumbai", "shiprocket", 2, 4, false]);

      await assert.rejects(
        () => pool.query(insertPin, ["500010", "TS", null, "delhivery", 2, 4, true]),
        violates("shipping_serviceability_courier_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500011", "TS", null, "india_post", 2, 4, true]),
        violates("shipping_serviceability_courier_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500012", "TG", null, "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_state_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500013", "Telangana", null, "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_state_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500014", null, null, "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_active_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500015", "TS", null, null, 2, 4, true]),
        violates("shipping_serviceability_active_check"),
      );
      for (const [min, max] of [[0, 3], [5, 3], [3, 16], [-1, 2]] as const) {
        await assert.rejects(
          () => pool.query(insertPin, ["500016", "TS", null, "shiprocket", min, max, true]),
          violates("shipping_serviceability_delivery_check"),
          `${min}..${max} days must be refused`,
        );
      }
      await assert.rejects(
        () => pool.query(insertPin, ["500017", "TS", "   ", "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_district_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["500018", "TS", "d".repeat(121), "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_district_check"),
      );
      await assert.rejects(
        () => pool.query(insertPin, ["050001", "TS", null, "shiprocket", 2, 4, true]),
        violates("shipping_serviceability_postal_check"),
      );
      // Days have no default any more: every PIN states its own estimate.
      await assert.rejects(
        () => pool.query(`INSERT INTO shipping_serviceability (postal_code, state_code, courier) VALUES ('500019', 'TS', 'shiprocket')`),
        (error: unknown) => (error as { code?: unknown }).code === "23502",
      );
    } finally {
      await pool.end();
    }
  });

  it("upgrades a populated 0021 table by deactivating legacy rows it cannot place", async () => {
    const url = urlFor(databaseNames[1]);
    await migrateAt(url, through0021);
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      await pool.query(`
        INSERT INTO shipping_serviceability (postal_code, delhivery_enabled, india_post_enabled, active, updated_by, updated_at)
        VALUES
          ('500001', true, false, true, 'owner', '2026-12-01T00:00:00Z'),
          ('400001', false, true, true, 'owner', '2026-12-01T00:00:00Z'),
          ('110001', true, true, false, 'owner', '2026-12-01T00:00:00Z')
      `);

      await migrateAt(url);

      const rows = await pool.query<{
        postal_code: string;
        active: boolean;
        courier: string | null;
        state_code: string | null;
        district: string | null;
        delivery_min_business_days: number;
        delivery_max_business_days: number;
        touched: boolean;
      }>(`
        SELECT postal_code, active, courier, state_code, district,
               delivery_min_business_days, delivery_max_business_days,
               updated_at > '2026-12-01T00:00:00Z' AS touched
        FROM shipping_serviceability ORDER BY postal_code
      `);
      assert.deepEqual(rows.rows, [
        { postal_code: "110001", active: false, courier: null, state_code: null, district: null, delivery_min_business_days: 3, delivery_max_business_days: 7, touched: false },
        { postal_code: "400001", active: false, courier: null, state_code: null, district: null, delivery_min_business_days: 3, delivery_max_business_days: 7, touched: true },
        { postal_code: "500001", active: false, courier: null, state_code: null, district: null, delivery_min_business_days: 3, delivery_max_business_days: 7, touched: true },
      ]);

      const legacyColumns = await pool.query<{ count: string }>(`
        SELECT count(*)::text AS count FROM information_schema.columns
        WHERE table_name = 'shipping_serviceability'
          AND column_name IN ('delhivery_enabled', 'india_post_enabled')
      `);
      assert.equal(legacyColumns.rows[0]?.count, "0");

      // A deactivated legacy row is re-approved only with a courier and state.
      await assert.rejects(
        () => pool.query(`UPDATE shipping_serviceability SET active = true WHERE postal_code = '500001'`),
        violates("shipping_serviceability_active_check"),
      );
      await pool.query(`
        UPDATE shipping_serviceability
        SET active = true, courier = 'shiprocket', state_code = 'TS', delivery_min_business_days = 2, delivery_max_business_days = 4
        WHERE postal_code = '500001'
      `);

      const journal = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations");
      assert.equal(journal.rows[0]?.count, "24");
    } finally {
      await pool.end();
    }
  });
});
