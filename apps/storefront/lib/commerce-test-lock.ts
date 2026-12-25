import { pool } from "@perfume-aura/db";

/** Integration files run in parallel against one database, so some take turns. Tests only. */
async function lockForTest(key: string): Promise<() => Promise<void>> {
  const client = await pool.connect();
  await client.query("SELECT pg_advisory_lock(hashtext($1))", [key]);
  return async () => {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [key]);
    client.release();
  };
}

/** For files that set the single `commerce_settings` row, reconcile every open payment or send queued emails. */
export const lockCommerceForTest = () => lockForTest("storefront-commerce-integration-tests");

/** For files that count or clear the shared account-email and code limits. */
export const lockAccountEmailsForTest = () => lockForTest("storefront-account-email-integration-tests");
