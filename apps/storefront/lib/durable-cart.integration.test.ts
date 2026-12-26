import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { checkoutSessions, commerceCarts, db, pool } from "@perfume-aura/db";
import { DurableCartClosedError, durableCartReference } from "./durable-cart";
import * as websiteDurableCart from "./durable-cart";
import { asStorefrontRole, actAsStorefrontRole } from "./storefront-role-test";

after(() => pool.end());

actAsStorefrontRole();
const { deleteExpiredCarts, isDurableCartSettled, readDurableCart, setDurableCartLine } = asStorefrontRole(websiteDurableCart);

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

describe("durable cart changes during checkout", () => {
  async function seedActiveCart(): Promise<Readonly<{ token: string; cartId: string }>> {
    const token = randomBytes(32).toString("base64url");
    const [cart] = await db.insert(commerceCarts).values({
      tokenDigest: createHash("sha256").update(token).digest("hex"),
      status: "active",
      expiresAt: new Date(Date.now() + 3_600_000),
    }).returning({ id: commerceCarts.id });
    assert.ok(cart);
    return { token, cartId: cart.id };
  }

  it("refuses a change to a cart that checkout has converted", async () => {
    const token = await seedCart("converted", "payment_pending");
    await assert.rejects(setDurableCartLine(token, randomUUID(), 0), DurableCartClosedError);
  });

  it("refuses a change that waited on the lock while checkout converted the cart", async () => {
    const { token, cartId } = await seedActiveCart();
    let releaseLock!: () => void;
    const lockHeld = new Promise<void>((resolve) => { releaseLock = resolve; });
    let lockTaken!: () => void;
    const locked = new Promise<void>((resolve) => { lockTaken = resolve; });
    const converting = db.transaction(async (transaction) => {
      await transaction.select({ id: commerceCarts.id }).from(commerceCarts)
        .where(eq(commerceCarts.id, cartId)).for("update");
      lockTaken();
      await lockHeld;
      await transaction.update(commerceCarts).set({ status: "converted" })
        .where(eq(commerceCarts.id, cartId));
    });
    await locked;
    const change = setDurableCartLine(token, randomUUID(), 0);
    const outcome = change.then(() => "applied", (error: unknown) => error);
    // Give the change time to queue on the row lock before checkout commits.
    await new Promise((resolve) => setTimeout(resolve, 150));
    releaseLock();
    await converting;
    assert.ok((await outcome) instanceof DurableCartClosedError);
  });

  it("still accepts changes to an active cart and names it by a one-way reference", async () => {
    const { token } = await seedActiveCart();
    const cart = await setDurableCartLine(token, randomUUID(), 0);
    assert.deepEqual(cart.lines, []);
    assert.equal(cart.cartRef, durableCartReference(token));
    assert.match(cart.cartRef ?? "", /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(cart.cartRef, token);
    assert.notEqual(cart.cartRef, durableCartReference(randomBytes(32).toString("base64url")));
  });
});

describe("durable cart storage", () => {
  const digest = (token: string) => createHash("sha256").update(token).digest("hex");
  const isSaved = async (token: string) => (await db.select({ id: commerceCarts.id }).from(commerceCarts)
    .where(eq(commerceCarts.tokenDigest, digest(token)))).length === 1;

  it("saves nothing when a new visitor only looks", async () => {
    const token = randomBytes(32).toString("base64url");
    const cart = await readDurableCart(token);
    assert.deepEqual(cart.lines, []);
    assert.equal(cart.cartRef, durableCartReference(token));
    assert.equal(await isSaved(token), false);
  });

  it("deletes expired carts, but none in use or behind a checkout", async () => {
    const past = new Date("2001-01-01T00:00:00.000Z");
    const abandoned = randomBytes(32).toString("base64url");
    await db.insert(commerceCarts).values({ tokenDigest: digest(abandoned), createdAt: past, expiresAt: new Date(past.getTime() + 1_000) });
    const active = randomBytes(32).toString("base64url");
    await setDurableCartLine(active, randomUUID(), 0);
    const checkedOut = await seedCart("converted", "cancelled");
    await db.update(commerceCarts).set({ createdAt: past, expiresAt: new Date(past.getTime() + 1_000) })
      .where(eq(commerceCarts.tokenDigest, digest(checkedOut)));
    assert.ok(await deleteExpiredCarts() >= 1);
    assert.deepEqual(
      await Promise.all([abandoned, active, checkedOut].map(isSaved)),
      [false, true, true],
    );
  });
});
