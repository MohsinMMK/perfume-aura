/**
 * Proof for 0024 and 0027: Ops may cancel a paid order before dispatch, may
 * send a returned one again while its money is here, and nothing else, checked with a real restricted login because the table owner bypasses
 * the trigger; and an order can have only one shipment.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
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
const opsGrantsPath = resolve(currentDirectory, "../sql/ops-runtime-grants.sql");
const adminUrl = requireDisposableTestDatabaseUrl();
const databaseName = "perfume_aura_phase27_upgrade";
const roleSuffix = randomUUID().replaceAll("-", "").slice(0, 16);
const roles = {
  ops: `phase27_ops_${roleSuffix}`,
  storefront: `phase27_storefront_${roleSuffix}`,
} as const;
const rolePassword = randomUUID().replaceAll("-", "");

function databaseUrl(role?: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  if (role) {
    url.username = role;
    url.password = rolePassword;
  }
  return requireDisposableTestDatabaseUrl(url.toString());
}

async function migrateAt(url: string, folder = migrationsFolder): Promise<void> {
  const pool = new Pool({ connectionString: url, max: 1, application_name: "perfume-aura-phase27-test" });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

async function folderThrough(index: number): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "perfume-aura-phase27-through-"));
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

function hasCode(expected: string): (error: unknown) => boolean {
  return (error) => (error as { code?: unknown } | null)?.code === expected;
}

async function applyOpsGrants(url: string, role: string): Promise<string> {
  const parsed = new URL(url);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || "5432",
    PGDATABASE: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")),
  };
  if (parsed.username) env.PGUSER = decodeURIComponent(parsed.username);
  if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);
  return new Promise((resolveOutput, rejectOutput) => {
    const child = spawn(
      "psql",
      ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-v", `runtime_role=${role}`, "-f", opsGrantsPath],
      { env },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.once("error", rejectOutput);
    child.once("close", (exitCode) => {
      if (exitCode === 0 && stderr.trim() === "") resolveOutput(stdout.trim());
      else rejectOutput(new Error(`ops grant script failed (${exitCode}): ${stderr || stdout}`));
    });
  });
}

async function seedOrder(pool: Pool, status: string, paymentState: string): Promise<string> {
  const suffix = randomUUID();
  const { rows } = await pool.query<{ id: string }>(
    `WITH cart AS (
       INSERT INTO commerce_carts (token_digest, expires_at) VALUES ($1, now()) RETURNING id
     ), checkout AS (
       INSERT INTO checkout_sessions (cart_id, token_digest, request_id, payload_digest, expires_at)
       SELECT id, $1, gen_random_uuid(), $1, now() FROM cart RETURNING id
     )
     INSERT INTO commerce_orders (order_number, access_token_digest, checkout_session_id, guest_email, status, payment_state,
       subtotal_amount_minor, total_amount_minor, shipping_address_snapshot)
     SELECT 'PA-' || left($1, 12), $1, id, $1 || '@example.invalid', $2::commerce_order_status, $3::order_payment_state, 10000, 10000, '{}'
     FROM checkout RETURNING id`,
    [suffix, status, paymentState],
  );
  const id = rows[0]?.id;
  assert.ok(id);
  return id;
}

const cancelSql = "UPDATE commerce_orders SET status = 'cancelled', cancelled_at = now() WHERE id = $1";

describe("Ops order cancellation migration (0024)", () => {
  const adminPool = new Pool({ connectionString: adminUrl, max: 1, application_name: "perfume-aura-phase27-admin" });
  let through0023 = "";

  before(async () => {
    through0023 = await folderThrough(23);
    await adminPool.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await adminPool.query(`CREATE DATABASE "${databaseName}"`);
    for (const role of Object.values(roles)) {
      await adminPool.query(
        `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${rolePassword}'`,
      );
    }
  });

  after(async () => {
    // Not WITH (FORCE): pool.end() returns before the server has closed the
    // connections, and forcing them shut fails the file with a late error. A
    // plain drop waits for them.
    await adminPool.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    for (const role of Object.values(roles)) await adminPool.query(`DROP ROLE IF EXISTS "${role}"`);
    await adminPool.end();
    await rm(through0023, { recursive: true, force: true });
  });

  it("lets only Ops cancel, only a paid order, only before dispatch", async () => {
    await migrateAt(databaseUrl(), through0023);
    const owner = new Pool({ connectionString: databaseUrl(), max: 1 });
    const ops = new Pool({ connectionString: databaseUrl(roles.ops), max: 1 });
    const storefront = new Pool({ connectionString: databaseUrl(roles.storefront), max: 1 });
    try {
      for (const [capability, role] of Object.entries(roles)) {
        await owner.query(`GRANT CONNECT ON DATABASE "${databaseName}" TO "${role}"`);
        await owner.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
        await owner.query("INSERT INTO runtime_capability_roles (role_name, capability) VALUES ($1, $2)", [role, capability]);
      }
      await owner.query(`GRANT SELECT, UPDATE ON commerce_orders TO "${roles.storefront}"`);
      await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${roles.ops}"`);

      // Before 0024 the database refuses the move; existing orders survive it.
      const upgraded = await seedOrder(owner, "confirmed", "paid");
      await assert.rejects(() => ops.query(cancelSql, [upgraded]), hasCode("42501"));
      await migrateAt(databaseUrl());
      assert.equal(await applyOpsGrants(databaseUrl(), roles.ops), "", "ops grant script reported privilege drift");

      await assert.rejects(() => storefront.query(cancelSql, [upgraded]), hasCode("42501"));
      await assert.rejects(
        () => ops.query("UPDATE commerce_orders SET status = 'cancelled' WHERE id = $1", [upgraded]),
        hasCode("42501"),
        "a cancellation needs its time",
      );
      await assert.rejects(
        () => ops.query("UPDATE commerce_orders SET cancelled_at = now() WHERE id = $1", [upgraded]),
        hasCode("42501"),
        "a cancellation time needs its cancellation",
      );
      assert.equal((await ops.query(cancelSql, [upgraded])).rowCount, 1);
      for (const change of [
        "UPDATE commerce_orders SET status = 'confirmed', cancelled_at = NULL WHERE id = $1",
        "UPDATE commerce_orders SET cancelled_at = now() + interval '1 hour' WHERE id = $1",
        "UPDATE commerce_orders SET cancelled_at = NULL WHERE id = $1",
      ]) {
        await assert.rejects(() => ops.query(change, [upgraded]), hasCode("42501"), change);
      }
      // A cancelled order still receives its refund result.
      await ops.query("UPDATE commerce_orders SET payment_state = 'refunded' WHERE id = $1", [upgraded]);

      for (const [status, paymentState] of [
        ["confirmed", "partially_refunded"], ["confirmed", "refunded"], ["processing", "paid"],
      ] as const) {
        const orderId = await seedOrder(owner, status, paymentState);
        assert.equal((await ops.query(cancelSql, [orderId])).rowCount, 1, `${status} ${paymentState}`);
      }
      for (const [status, paymentState] of [
        ["pending", "prepaid_pending"], ["pending", "paid"], ["confirmed", "unpaid"], ["confirmed", "failed"],
        ["confirmed", "cod_due"], ["shipped", "paid"], ["delivered", "paid"], ["returned", "paid"],
      ] as const) {
        const orderId = await seedOrder(owner, status, paymentState);
        await assert.rejects(() => ops.query(cancelSql, [orderId]), hasCode("42501"), `${status} ${paymentState}`);
      }

      const sendAgainSql = "UPDATE commerce_orders SET status = 'processing' WHERE id = $1";
      for (const paymentState of ["paid", "partially_refunded"]) {
        const returned = await seedOrder(owner, "returned", paymentState);
        await assert.rejects(() => storefront.query(sendAgainSql, [returned]), hasCode("42501"));
        assert.equal((await ops.query(sendAgainSql, [returned])).rowCount, 1, paymentState);
      }
      for (const [status, paymentState] of [
        ["returned", "refunded"], ["returned", "unpaid"], ["delivered", "paid"], ["cancelled", "paid"],
      ] as const) {
        const closed = await seedOrder(owner, status, paymentState);
        await assert.rejects(() => ops.query(sendAgainSql, [closed]), hasCode("42501"), `${status} ${paymentState}`);
      }

      const orderId = await seedOrder(owner, "confirmed", "paid");
      await ops.query("INSERT INTO shipments (order_id, status) VALUES ($1, 'packed')", [orderId]);
      await assert.rejects(
        () => ops.query("INSERT INTO shipments (order_id, status) VALUES ($1, 'packed')", [orderId]),
        hasCode("23505"),
      );
    } finally {
      await Promise.all([owner.end(), ops.end(), storefront.end()]);
    }
  });
});
