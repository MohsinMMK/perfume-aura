import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  checkoutSessions,
  commerceCarts,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceReturnItems,
  commerceReturns,
  db,
  eq,
  notificationOutbox,
  pool,
  reviews,
  shipments,
  storefrontUser,
} from "@perfume-aura/db";
import { lockCommerceForTest } from "./commerce-test-lock";
import * as websiteCustomerReviews from "./customer-reviews";
import * as websiteCustomerReturns from "./customer-returns";
import * as websiteOrderEmailOutbox from "./order-email-outbox";
import { asStorefrontRole, actAsStorefrontRole } from "./storefront-role-test";

after(() => pool.end());

actAsStorefrontRole();
const { submitCustomerReview } = asStorefrontRole(websiteCustomerReviews);
const { requestCustomerOrderReturn } = asStorefrontRole(websiteCustomerReturns);
const { drainOrderEmailOutbox } = asStorefrontRole(websiteOrderEmailOutbox);

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["postgres:", "postgresql:"].includes(integrationDatabaseUrl.protocol));
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(
  integrationDatabaseUrl.pathname,
  /^\/perfume_aura_phase\d{2}_[a-z0-9]+(?:_[a-z0-9]+)*$/,
);
assert.equal(integrationDatabaseUrl.search, "");
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

async function seedDeliveredOrder() {
  const suffix = randomUUID();
  const userId = `return-user-${suffix}`;
  await db.insert(storefrontUser).values({
    id: userId,
    name: "Return Test",
    email: `return-${suffix}@example.invalid`,
    emailVerified: true,
  });
  const [cart] = await db.insert(commerceCarts).values({
    tokenDigest: `return-cart-${suffix}`,
    customerUserId: userId,
    status: "converted",
    expiresAt: new Date(Date.now() + 3_600_000),
  }).returning({ id: commerceCarts.id });
  assert.ok(cart);
  const [checkout] = await db.insert(checkoutSessions).values({
    cartId: cart.id,
    tokenDigest: `return-checkout-${suffix}`,
    requestId: randomUUID(),
    payloadDigest: `return-payload-${suffix}`,
    status: "completed",
    expiresAt: new Date(Date.now() + 3_600_000),
    completedAt: new Date(),
  }).returning({ id: checkoutSessions.id });
  assert.ok(checkout);
  const orderNumber = `PA-RETURN-${suffix}`;
  const [order] = await db.insert(commerceOrders).values({
    orderNumber,
    accessTokenDigest: `return-access-${suffix}`,
    checkoutSessionId: checkout.id,
    customerUserId: userId,
    status: "delivered",
    paymentState: "paid",
    subtotalAmountMinor: 10_000,
    totalAmountMinor: 10_000,
    shippingAddressSnapshot: { postalCode: "400001" },
  }).returning({ id: commerceOrders.id });
  assert.ok(order);
  await db.insert(shipments).values({
    orderId: order.id,
    status: "delivered",
    deliveredAt: new Date(),
  });
  const [item] = await db.insert(commerceOrderItems).values({
    orderId: order.id,
    productNameSnapshot: "Return Test Scent",
    skuSnapshot: `RETURN-${suffix}`,
    sizeMlSnapshot: 50,
    unitPriceAmountMinor: 5_000,
    quantity: 2,
    lineTotalAmountMinor: 10_000,
    fulfilledQuantity: 2,
  }).returning({ id: commerceOrderItems.id });
  assert.ok(item);
  return { itemId: item.id, orderId: order.id, orderNumber, userId };
}

describe("customer return requests", () => {
  let unlockCommerce: () => Promise<void>;
  before(async () => {
    unlockCommerce = await lockCommerceForTest();
    // Emails left by another suite would fill the batch this file sends.
    await db.update(notificationOutbox).set({ status: "sent", sentAt: new Date() });
  });
  after(() => unlockCommerce());

  it("creates one request for the chosen bottles and rejects concurrent duplicates", async () => {
    const seeded = await seedDeliveredOrder();
    const attempts = await Promise.allSettled([
      requestCustomerOrderReturn(seeded.userId, {
        orderNumber: seeded.orderNumber,
        reason: "The unopened item is no longer needed",
        items: [{ orderItemId: seeded.itemId, quantity: 1 }],
      }),
      requestCustomerOrderReturn(seeded.userId, {
        orderNumber: seeded.orderNumber,
        reason: "The unopened item is no longer needed",
        items: [{ orderItemId: seeded.itemId, quantity: 1 }],
      }),
    ]);
    assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);

    const storedReturns = await db.select({ id: commerceReturns.id })
      .from(commerceReturns).where(eq(commerceReturns.orderId, seeded.orderId));
    assert.equal(storedReturns.length, 1);
    const returnedItems = await db.select({
      orderItemId: commerceReturnItems.orderItemId,
      quantity: commerceReturnItems.quantity,
    }).from(commerceReturnItems)
      .where(eq(commerceReturnItems.returnId, storedReturns[0]!.id));
    assert.deepEqual(returnedItems, [{ orderItemId: seeded.itemId, quantity: 1 }]);
    const queued = await db.select({ kind: notificationOutbox.kind }).from(notificationOutbox)
      .innerJoin(commerceOrderEvents, eq(commerceOrderEvents.id, notificationOutbox.orderEventId))
      .where(eq(commerceOrderEvents.orderId, seeded.orderId));
    assert.deepEqual(queued.map((row) => row.kind).sort(), ["return_requested", "staff_return_requested"]);

    // The approval carries the message staff wrote; support gets the alert.
    await db.update(commerceReturns).set({ status: "approved", resolutionNotes: "Send it to the Kondapur store" })
      .where(eq(commerceReturns.id, storedReturns[0]!.id));
    const [approved] = await db.insert(commerceOrderEvents).values({
      orderId: seeded.orderId, eventType: "return_approved", idempotencyKey: `return-approved-${randomUUID()}`,
    }).returning({ id: commerceOrderEvents.id });
    await db.insert(notificationOutbox).values({ orderEventId: approved!.id, kind: "return_approved" });
    await db.update(commerceOrders).set({ guestEmail: "buyer@example.invalid" }).where(eq(commerceOrders.id, seeded.orderId));
    const sent: string[] = [];
    await drainOrderEmailOutbox({
      limit: 100,
      sendImplementation: async (mail) => {
        if (mail.orderNumber === seeded.orderNumber) sent.push([mail.kind, ...mail.details ?? []].join(": "));
      },
      sendAlertImplementation: async (alert) => {
        if (alert.orderNumber === seeded.orderNumber) sent.push("alert");
      },
    });
    assert.deepEqual(sent.sort(), ["alert", "return_approved: Send it to the Kondapur store", "return_requested"]);
  });

  it("refuses more bottles than were bought and items of another order", async () => {
    const seeded = await seedDeliveredOrder();
    for (const items of [
      [{ orderItemId: seeded.itemId, quantity: 3 }],
      [{ orderItemId: randomUUID(), quantity: 1 }],
      [{ orderItemId: seeded.itemId, quantity: 1 }, { orderItemId: seeded.itemId, quantity: 1 }],
    ]) {
      await assert.rejects(
        requestCustomerOrderReturn(seeded.userId, { orderNumber: seeded.orderNumber, reason: "Not needed", items }),
        /do not match this order/,
      );
    }
  });

  it("fails closed when the order is not delivered", async () => {
    const seeded = await seedDeliveredOrder();
    await db.update(commerceOrders).set({ status: "shipped" }).where(eq(commerceOrders.id, seeded.orderId));
    await assert.rejects(
      requestCustomerOrderReturn(seeded.userId, {
        orderNumber: seeded.orderNumber,
        reason: "Request before delivery",
        items: [{ orderItemId: seeded.itemId, quantity: 1 }],
      }),
      /only after delivery/,
    );
  });

  it("fails closed after the seven-day request window", async () => {
    const seeded = await seedDeliveredOrder();
    await db.update(shipments).set({ deliveredAt: new Date("2026-08-01T00:00:00.000Z") })
      .where(eq(shipments.orderId, seeded.orderId));
    await assert.rejects(
      requestCustomerOrderReturn(
        seeded.userId,
        {
          orderNumber: seeded.orderNumber,
          reason: "Request after the return window",
          items: [{ orderItemId: seeded.itemId, quantity: 1 }],
        },
        new Date("2026-08-09T00:00:00.000Z"),
      ),
      /seven-day return request window has closed/,
    );
  });
});

describe("customer reviews", () => {
  it("accepts one verified delivered-item review and leaves it pending", async () => {
    const seeded = await seedDeliveredOrder();
    await submitCustomerReview(seeded.userId, {
      orderItemId: seeded.itemId,
      rating: 5,
      title: "A composed scent",
      body: "The delivered perfume matched the approved product details.",
    });
    const [stored] = await db.select({
      status: reviews.status,
      rating: reviews.rating,
    }).from(reviews).where(eq(reviews.orderItemId, seeded.itemId));
    assert.deepEqual(stored, { status: "pending", rating: 5 });
    await assert.rejects(
      submitCustomerReview(seeded.userId, {
        orderItemId: seeded.itemId,
        rating: 4,
        body: "A second review must not be accepted for this order item.",
      }),
    );
  });

  it("rejects an unfulfilled order item", async () => {
    const seeded = await seedDeliveredOrder();
    await db.update(commerceOrderItems).set({ fulfilledQuantity: 1 })
      .where(eq(commerceOrderItems.id, seeded.itemId));
    await assert.rejects(
      submitCustomerReview(seeded.userId, {
        orderItemId: seeded.itemId,
        rating: 3,
        body: "This item is not eligible because fulfillment is incomplete.",
      }),
      /not eligible/,
    );
  });
});
