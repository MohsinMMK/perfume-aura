import { pool } from "@perfume-aura/db";

/**
 * Integration files run in parallel against one database. The ones that set
 * the single `commerce_settings` row or reconcile every open payment hold this
 * lock while they run. Tests only.
 */
export async function lockCommerceForTest(): Promise<() => Promise<void>> {
  const client = await pool.connect();
  const key = "storefront-commerce-integration-tests";
  await client.query("SELECT pg_advisory_lock(hashtext($1))", [key]);
  return async () => {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [key]);
    client.release();
  };
}
