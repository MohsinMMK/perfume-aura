/**
 * Proof for 0021: customer address book, shipment tracking columns and the
 * append-only shipment audit trail. The upgrade case starts from a populated
 * 0020 database, because only a separate commit can use the new
 * shipment_status values (a fresh 0000→0021 run creates the enum in the same
 * transaction and would not catch misuse).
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
import { indianStateCodes } from "./indian-states";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(currentDirectory, "../drizzle");
const opsGrantsPath = resolve(currentDirectory, "../sql/ops-runtime-grants.sql");
const adminUrl = requireDisposableTestDatabaseUrl();
const databaseNames = [
  "perfume_aura_phase21_fresh",
  "perfume_aura_phase21_upgrade",
  "perfume_aura_phase21_ops",
] as const;

function urlFor(name: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return requireDisposableTestDatabaseUrl(url.toString());
}

function quoted(name: string): string {
  assert.match(name, /^[a-z_][a-z0-9_]*$/);
  return `"${name}"`;
}

async function migrateAt(url: string, folder = migrationsFolder): Promise<void> {
  const pool = new Pool({ connectionString: url, max: 1, application_name: "perfume-aura-phase21-test" });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

async function folderThrough(index: number): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "perfume-aura-phase21-through-"));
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

function hasCode(expected: string, constraint?: string): (error: unknown) => boolean {
  return (error) => {
    const candidate = error as { code?: unknown; constraint?: unknown } | null;
    return Boolean(
      candidate
        && candidate.code === expected
        && (constraint === undefined || candidate.constraint === constraint),
    );
  };
}

type Seeded = Readonly<{ orderId: string; shipmentId: string }>;

/** Creates a storefront customer with one order and a booked shipment. */
async function seedOrder(pool: Pool, customerId: string): Promise<Seeded> {
  const suffix = randomUUID();
  const cartId = randomUUID();
  const checkoutId = randomUUID();
  const orderId = randomUUID();
  const shipmentId = randomUUID();
  await pool.query(
    "INSERT INTO storefront_user (id, name, email) VALUES ($1, 'Customer', $2) ON CONFLICT (id) DO NOTHING",
    [customerId, `${customerId}@example.com`],
  );
  await pool.query(
    `INSERT INTO commerce_carts (id, token_digest, customer_user_id, expires_at)
     VALUES ($1, $2, $3, now() + interval '1 day')`,
    [cartId, `cart-${suffix}`, customerId],
  );
  await pool.query(
    `INSERT INTO checkout_sessions (id, cart_id, token_digest, request_id, payload_digest, email, shipping_address, expires_at)
     VALUES ($1, $2, $3, $4, 'payload-digest', $5, '{"postalCode":"400001"}', now() + interval '1 day')`,
    [checkoutId, cartId, `checkout-${suffix}`, randomUUID(), `${customerId}@example.com`],
  );
  await pool.query(
    `INSERT INTO commerce_orders (id, order_number, access_token_digest, checkout_session_id, customer_user_id, guest_email, subtotal_amount_minor, total_amount_minor, shipping_address_snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, 10000, 10000, '{"postalCode":"400001"}')`,
    [orderId, `PA-${suffix.slice(0, 8)}`, `access-${suffix}`, checkoutId, customerId, `${customerId}@example.com`],
  );
  await pool.query(
    `INSERT INTO shipments (id, order_id, courier, tracking_number, status)
     VALUES ($1, $2, 'Delhivery', 'AWB-1', 'booked')`,
    [shipmentId, orderId],
  );
  return { orderId, shipmentId };
}

function addressValues(userId: string, overrides: Record<string, string | boolean | null> = {}): unknown[] {
  const row = {
    recipient_name: "Customer",
    phone: "+919876543210",
    alternate_phone: null,
    address_line_1: "Flat 4, Sea View",
    address_line_2: "Marine Drive",
    landmark: null,
    city: "Mumbai",
    state_code: "MH",
    postal_code: "400001",
    is_default: false,
    ...overrides,
  };
  return [
    userId, row.recipient_name, row.phone, row.alternate_phone, row.address_line_1,
    row.address_line_2, row.landmark, row.city, row.state_code, row.postal_code, row.is_default,
  ];
}

const insertAddress = `
  INSERT INTO storefront_customer_addresses (
    user_id, recipient_name, phone, alternate_phone, address_line_1,
    address_line_2, landmark, city, state_code, postal_code, is_default
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
  RETURNING id
`;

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

describe("customer address book and shipment tracking migration (0021)", () => {
  const adminPool = new Pool({ connectionString: adminUrl, max: 1, application_name: "perfume-aura-phase21-admin" });
  const opsRole = `ops_runtime_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const opsPassword = randomUUID().replaceAll("-", "");
  let through0020 = "";

  before(async () => {
    through0020 = await folderThrough(20);
    for (const name of databaseNames) {
      await adminPool.query(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`);
      await adminPool.query(`CREATE DATABASE ${quoted(name)}`);
    }
    await migrateAt(urlFor(databaseNames[0]));
  });

  after(async () => {
    for (const name of databaseNames) {
      await adminPool.query(`DROP DATABASE IF EXISTS ${quoted(name)}`);
    }
    await adminPool.query(`DROP ROLE IF EXISTS ${quoted(opsRole)}`);
    await adminPool.end();
    await rm(through0020, { recursive: true, force: true });
  });

  it("upgrades a populated 0020 database and backfills only mappable delivery profiles", async () => {
    const url = urlFor(databaseNames[1]);
    await migrateAt(url, through0020);
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      const seeded = await seedOrder(pool, "customer-1");
      // [user, free-text state, address line 2, address line 1]
      const profiles: Array<[string, string, string | null, string]> = [
        ["customer-1", " maharashtra ", "Marine Drive", "10 Test Road"],
        ["customer-2", "Jammu & Kashmir", "Residency Road", "10 Test Road"],
        ["customer-3", "IN-UT", "Rajpur Road", "10 Test Road"],
        ["customer-4", "Atlantis", "Lost Street", "10 Test Road"],
        ["customer-5", "Kerala", null, "10 Test Road"],
        ["customer-6", "Kerala", "   ", "10 Test Road"],
        // Pre-2023 bare ISO code for Telangana maps to the current TS.
        ["customer-7", "TG", "Banjara Hills", "10 Test Road"],
        ["customer-8", "J&K", "Gandhi Nagar", "10 Test Road"],
        // Over the 240-character line limit: skipped, not truncated.
        ["customer-9", "Karnataka", "Indiranagar", `  ${"x".repeat(241)}  `],
        ["customer-a", "Karnataka", "y".repeat(241), "10 Test Road"],
      ];
      for (const [id, state, line2, line1] of profiles) {
        await pool.query(
          "INSERT INTO storefront_user (id, name, email) VALUES ($1, 'Customer', $2) ON CONFLICT (id) DO NOTHING",
          [id, `${id}@example.com`],
        );
        await pool.query(
          `INSERT INTO storefront_customer_profile (user_id, recipient_name, phone, address_line_1, address_line_2, city, state, postal_code)
           VALUES ($1, ' Customer ', '+919876543210', $4, $2, 'Test City', $3, '400001')`,
          [id, line2, state, line1],
        );
      }

      await migrateAt(url);

      const addresses = await pool.query<{ user_id: string; state_code: string; recipient_name: string; is_default: boolean; address_type: string }>(`
        SELECT user_id, state_code, recipient_name, is_default, address_type::text
        FROM storefront_customer_addresses
        ORDER BY user_id
      `);
      assert.deepEqual(addresses.rows, [
        { user_id: "customer-1", state_code: "MH", recipient_name: "Customer", is_default: true, address_type: "home" },
        { user_id: "customer-2", state_code: "JK", recipient_name: "Customer", is_default: true, address_type: "home" },
        { user_id: "customer-3", state_code: "UK", recipient_name: "Customer", is_default: true, address_type: "home" },
        { user_id: "customer-7", state_code: "TS", recipient_name: "Customer", is_default: true, address_type: "home" },
        { user_id: "customer-8", state_code: "JK", recipient_name: "Customer", is_default: true, address_type: "home" },
      ]);
      const kept = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM storefront_customer_profile");
      assert.equal(kept.rows[0]?.count, "10", "the old profile table must be kept intact");

      const statuses = await pool.query<{ labels: string[] }>(
        "SELECT enum_range(NULL::shipment_status)::text[] AS labels",
      );
      assert.deepEqual(statuses.rows[0]?.labels, [
        "pending", "packed", "booked", "shipped", "out_for_delivery",
        "delivery_failed", "delivered", "rto", "cancelled",
      ]);

      // Once 0021 has committed, the new labels are usable by data.
      await pool.query(
        `UPDATE shipments
         SET status = 'packed', packed_at = now(), tracking_url = 'https://www.delhivery.com/track/package/AWB-1'
         WHERE id = $1`,
        [seeded.shipmentId],
      );
      await pool.query(
        `UPDATE shipments
         SET status = 'delivery_failed', last_delivery_failure_at = now(),
           delivery_failure_reason = 'Nobody was available to receive the parcel.'
         WHERE id = $1`,
        [seeded.shipmentId],
      );
      await pool.query("UPDATE shipments SET status = 'out_for_delivery', out_for_delivery_at = now() WHERE id = $1", [seeded.shipmentId]);
    } finally {
      await pool.end();
    }
  });

  it("enforces the address book contract", async () => {
    const pool = new Pool({ connectionString: urlFor(databaseNames[0]), max: 1 });
    try {
      const checkDefinition = await pool.query<{ definition: string }>(`
        SELECT pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conname = 'storefront_customer_addresses_state_check'
      `);
      const codes = [...(checkDefinition.rows[0]?.definition ?? "").matchAll(/'([A-Z]{2})'/g)].map((match) => match[1]);
      assert.equal(new Set(codes).size, 36);
      assert.deepEqual([...codes].sort(), [...indianStateCodes].sort());

      const userId = "address-owner";
      await pool.query("INSERT INTO storefront_user (id, name, email) VALUES ($1, 'Owner', 'owner@example.com')", [userId]);

      await pool.query(insertAddress, addressValues(userId, { is_default: true, landmark: "Opposite the post office", alternate_phone: "+918765432109" }));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { is_default: true })), hasCode("23505", "storefront_customer_addresses_one_default_unique"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { state_code: "XX" })), hasCode("23514", "storefront_customer_addresses_state_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { state_code: "CT" })), hasCode("23514", "storefront_customer_addresses_state_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { phone: "+915876543210" })), hasCode("23514", "storefront_customer_addresses_phone_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { alternate_phone: "+919876543210" })), hasCode("23514", "storefront_customer_addresses_alternate_phone_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { postal_code: "012345" })), hasCode("23514", "storefront_customer_addresses_postal_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { address_line_2: "  " })), hasCode("23514", "storefront_customer_addresses_text_check"));
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId, { landmark: "" })), hasCode("23514", "storefront_customer_addresses_text_check"));

      for (let index = 1; index < 10; index += 1) {
        await pool.query(insertAddress, addressValues(userId, { address_line_1: `House ${index}` }));
      }
      await assert.rejects(() => pool.query(insertAddress, addressValues(userId)), hasCode("23514", "storefront_customer_addresses_limit"));

      await pool.query("INSERT INTO storefront_user (id, name, email) VALUES ('other-owner', 'Other', 'other@example.com')");
      await assert.rejects(
        () => pool.query("UPDATE storefront_customer_addresses SET user_id = 'other-owner' WHERE user_id = $1", [userId]),
        hasCode("55000"),
      );

      // Erasing the customer erases the saved addresses (DPDP erasure path).
      await pool.query("DELETE FROM storefront_user WHERE id = $1", [userId]);
      const remaining = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM storefront_customer_addresses");
      assert.equal(remaining.rows[0]?.count, "0");
    } finally {
      await pool.end();
    }
  });

  it("keeps shipment tracking fields customer-safe and the shipment audit trail append-only", async () => {
    const pool = new Pool({ connectionString: urlFor(databaseNames[0]), max: 1 });
    try {
      const seeded = await seedOrder(pool, "event-customer");
      const other = await seedOrder(pool, "event-customer");
      await pool.query(`INSERT INTO "user" (id, name, email) VALUES ('staff-1', 'Staff', 'staff@example.com')`);

      for (const url of ["http://track.example.com/AWB-1", "https://user:secret@track.example.com/AWB-1", "https://track.example.com/AWB 1"]) {
        await assert.rejects(
          () => pool.query("UPDATE shipments SET tracking_url = $1 WHERE id = $2", [url, seeded.shipmentId]),
          hasCode("23514", "shipments_tracking_url_check"),
        );
      }
      await pool.query("UPDATE shipments SET tracking_url = 'https://track.example.com/AWB-1?ref=pa' WHERE id = $1", [seeded.shipmentId]);
      await assert.rejects(
        () => pool.query("UPDATE shipments SET delivery_failure_reason = 'Address incomplete' WHERE id = $1", [seeded.shipmentId]),
        hasCode("23514", "shipments_delivery_failure_check"),
      );

      const insertEvent = `
        INSERT INTO shipment_events (
          shipment_id, order_id, source, from_status, to_status, occurred_at,
          actor_id, raw_payload, idempotency_key
        )
        VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8)
        RETURNING id
      `;
      const manual = await pool.query<{ id: string }>(insertEvent, [seeded.shipmentId, seeded.orderId, "manual", "pending", "booked", "staff-1", null, "manual-1"]);
      // Repeated carrier statuses stay recordable under distinct keys.
      await pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "webhook", "booked", "shipped", null, '{"scan":"in transit"}', "webhook-1"]);
      await pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "poll", "shipped", "shipped", null, '{"scan":"in transit"}', "poll-1"]);
      await assert.rejects(
        () => pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "poll", "shipped", "shipped", null, null, "poll-1"]),
        hasCode("23505", "shipment_events_idempotency_key_unique"),
      );
      await assert.rejects(
        () => pool.query(insertEvent, [seeded.shipmentId, other.orderId, "poll", "shipped", "shipped", null, null, "poll-mismatch"]),
        hasCode("23503", "shipment_events_shipment_order_fk"),
      );
      await assert.rejects(
        () => pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "manual", "booked", "shipped", null, null, "manual-no-actor"]),
        hasCode("23514", "shipment_events_actor_source_check"),
      );
      await assert.rejects(
        () => pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "webhook", "booked", "shipped", "staff-1", null, "webhook-actor"]),
        hasCode("23514", "shipment_events_actor_source_check"),
      );
      await assert.rejects(
        () => pool.query(insertEvent, [seeded.shipmentId, seeded.orderId, "manual", "booked", "shipped", "staff-1", "{}", "manual-payload"]),
        hasCode("23514", "shipment_events_raw_payload_check"),
      );

      const eventId = manual.rows[0]?.id;
      assert.ok(eventId);
      await assert.rejects(() => pool.query("UPDATE shipment_events SET location = 'Mumbai' WHERE id = $1", [eventId]), hasCode("55000"));
      await assert.rejects(() => pool.query("DELETE FROM shipment_events WHERE id = $1", [eventId]), hasCode("55000"));
      // ON DELETE RESTRICT: referenced rows outlive their audit trail. PostgreSQL 18
      // began reporting it as restrict_violation; 17 and older use the plain
      // foreign-key code.
      const version = await pool.query<{ number: number }>(
        "SELECT current_setting('server_version_num')::int AS number",
      );
      const restrictCode = (version.rows[0]?.number ?? 0) >= 180000 ? "23001" : "23503";
      await assert.rejects(
        () => pool.query("DELETE FROM shipments WHERE id = $1", [seeded.shipmentId]),
        hasCode(restrictCode, "shipment_events_shipment_order_fk"),
      );
      await assert.rejects(
        () => pool.query(`DELETE FROM "user" WHERE id = 'staff-1'`),
        hasCode(restrictCode, "shipment_events_actor_id_user_id_fk"),
      );

      // Runtime grant scripts treat any PUBLIC-executable routine as drift.
      const publicRoutines = await pool.query<{ routine: string }>(`
        SELECT p.oid::regprocedure::text AS routine
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('enforce_storefront_customer_address_limit', 'prevent_shipment_event_mutation')
          AND (p.proacl IS NULL OR EXISTS (
            SELECT 1 FROM aclexplode(p.proacl) acl
            WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
          ))
      `);
      assert.deepEqual(publicRoutines.rows, []);
    } finally {
      await pool.end();
    }
  });

  it("gives Ops read-only saved addresses and insert-only shipment events", async () => {
    // Own database, migrated and seeded here, so this case runs on its own.
    const databaseName = databaseNames[2];
    const url = urlFor(databaseName);
    await migrateAt(url);
    // Model the role bootstrap: blanket DML first, then the reviewed script.
    await adminPool.query(
      `CREATE ROLE ${quoted(opsRole)} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${opsPassword}'`,
    );
    const owner = new Pool({ connectionString: url, max: 1 });
    try {
      await owner.query(`GRANT CONNECT ON DATABASE ${quoted(databaseName)} TO ${quoted(opsRole)}`);
      await owner.query(`GRANT USAGE ON SCHEMA public TO ${quoted(opsRole)}`);
      await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${quoted(opsRole)}`);
      assert.equal(await applyOpsGrants(url, opsRole), "", "ops grant script reported privilege drift");

      const customerId = "customer-ops";
      const seeded = await seedOrder(owner, customerId);
      await owner.query(insertAddress, addressValues(customerId, { is_default: true }));
      await owner.query(insertAddress, addressValues(customerId, { address_line_1: "Office 2, Tower B", state_code: "KA" }));
      await owner.query(`INSERT INTO "user" (id, name, email) VALUES ('staff-ops', 'Staff', 'staff-ops@example.com')`);

      const opsUrl = new URL(url);
      opsUrl.username = opsRole;
      opsUrl.password = opsPassword;
      const ops = new Pool({ connectionString: opsUrl.toString(), max: 1 });
      try {
        const addresses = await ops.query("SELECT id FROM storefront_customer_addresses");
        assert.equal(addresses.rowCount, 2);
        await assert.rejects(() => ops.query(insertAddress, addressValues(customerId)), hasCode("42501"));
        await assert.rejects(() => ops.query("UPDATE storefront_customer_addresses SET city = 'Elsewhere'"), hasCode("42501"));
        await assert.rejects(() => ops.query("DELETE FROM storefront_customer_addresses"), hasCode("42501"));

        await ops.query(
          `INSERT INTO shipment_events (shipment_id, order_id, source, from_status, to_status, occurred_at, actor_id, idempotency_key)
           VALUES ($1, $2, 'manual', 'out_for_delivery', 'delivered', now(), 'staff-ops', 'ops-manual-1')`,
          [seeded.shipmentId, seeded.orderId],
        );
        const events = await ops.query("SELECT id FROM shipment_events");
        assert.equal(events.rowCount, 1);
        await assert.rejects(() => ops.query("UPDATE shipment_events SET location = 'Mumbai'"), hasCode("42501"));
        await assert.rejects(() => ops.query("DELETE FROM shipment_events"), hasCode("42501"));
        // 0023: Ops asks what checkout can sell but cannot touch its holds.
        const availability = await ops.query<{ available: number }>(
          "SELECT public.storefront_available_quantity(gen_random_uuid()) AS available",
        );
        assert.deepEqual(availability.rows, [{ available: 0 }]);
        await assert.rejects(() => ops.query("SELECT 1 FROM supply_reservations"), hasCode("42501"));
        // Existing blanket Ops access to shipments covers the new columns.
        await ops.query("UPDATE shipments SET tracking_url = 'https://track.example.com/AWB-1' WHERE id = $1", [seeded.shipmentId]);
      } finally {
        await ops.end();
      }
    } finally {
      await owner.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${quoted(opsRole)}`);
      await owner.query(`REVOKE ALL ON SCHEMA public FROM ${quoted(opsRole)}`);
      await owner.query(`REVOKE ALL ON DATABASE ${quoted(databaseName)} FROM ${quoted(opsRole)}`);
      await owner.end();
    }
  });
});
