import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { checkoutSessions, commerceCarts, db } from "@perfume-aura/db";
import { isDurableCartSettled, setDurableCartLine } from "./durable-cart";

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

type CartStatus = "active" | "converted";
type CheckoutStatus = "payment_pending" | "completed" | "cancelled";

async function seedCart(cartStatus: CartStatus, checkoutStatus: CheckoutStatus): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const [cart] = await db.insert(commerceCarts).values({
    tokenDigest: createHash("sha256").update(token).digest("hex"),
    status: cartStatus,
    expiresAt: new Date(Date.now() + 3_600_000),
  }).returning({ id: commerceCarts.id });
  assert.ok(cart);
  const suffix = randomUUID();
  await db.insert(checkoutSessions).values({
    cartId: cart.id,
    tokenDigest: `durable-cart-checkout-${suffix}`,
    requestId: randomUUID(),
    payloadDigest: `durable-cart-payload-${suffix}`,
    status: checkoutStatus,
    expiresAt: new Date(Date.now() + 3_600_000),
    completedAt: checkoutStatus === "completed" ? new Date() : null,
  });
  return token;
}

describe("durable cart settlement", () => {
  it("retires a cart only after its checkout payment has completed", async () => {
    assert.equal(await isDurableCartSettled(await seedCart("converted", "completed")), true);
  });

  it("keeps a cart whose payment is still open, or was cancelled and reactivated", async () => {
    assert.equal(await isDurableCartSettled(await seedCart("converted", "payment_pending")), false);
    assert.equal(await isDurableCartSettled(await seedCart("active", "cancelled")), false);
    assert.equal(await isDurableCartSettled(randomBytes(32).toString("base64url")), false);
  });
});

describe("durable cart creation", () => {
  it("lets concurrent first writes to one new token share a single cart", async () => {
    // Open every pooled connection first so the writes really overlap.
    await Promise.all(Array.from({ length: 6 }, () => db.execute(sql`SELECT pg_sleep(0.05)`)));
    for (let round = 0; round < 5; round += 1) {
      const token = randomBytes(32).toString("base64url");
      const carts = await Promise.all(
        Array.from({ length: 6 }, () => setDurableCartLine(token, randomUUID(), 0)),
      );
      for (const cart of carts) assert.deepEqual(cart.lines, []);
      const rows = await db
        .select({ id: commerceCarts.id })
        .from(commerceCarts)
        .where(eq(commerceCarts.tokenDigest, createHash("sha256").update(token).digest("hex")));
      assert.equal(rows.length, 1);
    }
  });
});
