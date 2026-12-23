import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { pool } from "@perfume-aura/db";
import { Pool, type PoolClient } from "pg";

/**
 * Runs website code with the website's own database rights, from the reviewed
 * grant script, while a test's fixtures keep the owner's. Tests only.
 */
const databaseUrl = process.env.TEST_DATABASE_URL ?? "";
const websiteCode = new AsyncLocalStorage<true>();

/** Integration files share one database, and grants on one table cannot overlap. */
async function withGrantLock(change: (owner: Pool) => Promise<void>): Promise<void> {
  const owner = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await owner.query("SELECT pg_advisory_lock(hashtext('storefront-role-tests'))");
    await change(owner);
  } finally {
    await owner.end();
  }
}

export async function createStorefrontRole(role: string, password: string): Promise<void> {
  await withGrantLock(async (owner) => {
    await owner.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${password}'`);
    const grants = spawnSync("psql", [
      "-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", `runtime_role=${role}`,
      "-f", fileURLToPath(new URL("../../../packages/db/sql/storefront-runtime-grants.sql", import.meta.url)),
      databaseUrl,
    ], { encoding: "utf8" });
    if (grants.status !== 0) throw new Error(`Storefront grants failed: ${grants.stderr}`);
  });
}

export async function dropStorefrontRole(role: string): Promise<void> {
  await withGrantLock(async (owner) => {
    await owner.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1", [role]);
    await owner.query(`DROP OWNED BY ${role}`);
    await owner.query(`DROP ROLE ${role}`);
  });
}

/** The same functions, each run with the website's rights. Error classes are left alone. */
export function asStorefrontRole<Code extends object>(code: Code): Code {
  return Object.fromEntries(Object.entries(code).map(([name, value]) => [
    name,
    typeof value === "function" && !(value.prototype instanceof Error)
      ? (...input: unknown[]) => websiteCode.run(true, () => value(...input))
      : value,
  ])) as Code;
}

/** For a stand-in that plays Ops while website code is waiting on it. */
export const asOwner = <Result>(work: () => Result): Result => websiteCode.exit(work);

/** Call once at the top of a test file that uses `asStorefrontRole`. */
export function actAsStorefrontRole(): void {
  const role = `storefront_test_${randomBytes(8).toString("hex")}`;
  const connect: () => Promise<PoolClient> = pool.connect.bind(pool);
  const connectAsCaller = async (statement: string): Promise<PoolClient> => {
    const client = await connect();
    await client.query(statement);
    return client;
  };
  before(async () => {
    await createStorefrontRole(role, randomBytes(16).toString("hex"));
    // `pool.query` and Drizzle both take their connections from here.
    pool.connect = ((callback?: (error: unknown, client?: PoolClient, release?: PoolClient["release"]) => void) => {
      const client = connectAsCaller(websiteCode.getStore() ? `SET ROLE ${role}` : "RESET ROLE");
      if (!callback) return client;
      client.then((ready) => callback(undefined, ready, ready.release), callback);
    }) as Pool["connect"];
  });
  after(async () => {
    pool.connect = connect as Pool["connect"];
    await dropStorefrontRole(role);
  });
}
