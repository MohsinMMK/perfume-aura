/** Messages, returns and reviews on a guarded disposable database: a count is always the rows its list pages through. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

describe("Website inbox", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let inbox: typeof import("./commerce-inbox");

  before(async () => {
    api = (await import("./test-database")).database;
    inbox = await import("./commerce-inbox");
  });
  after(async () => {
    await api.pool.end();
  });

  async function allIds(read: (page: number) => Promise<{ items: readonly { id: string }[]; total: number; totalPages: number }>) {
    const ids: string[] = [];
    for (let page = 1; ; page += 1) {
      const result = await read(page);
      ids.push(...result.items.map((item) => item.id));
      if (page >= result.totalPages) {
        assert.equal(new Set(ids).size, ids.length, "no row is on two pages");
        assert.equal(result.total, ids.length);
        return ids;
      }
    }
  }

  it("pages past the first screen and counts what each status lists", async () => {
    const createdAt = new Date();
    const added = await api.db.insert(api.commerceInquiries).values(Array.from({ length: 60 }, (_, index) => ({
      kind: "contact" as const,
      status: index % 3 === 0 ? "resolved" as const : "new" as const,
      name: `Customer ${index}`,
      email: `inbox-${randomUUID()}@example.invalid`,
      message: "Do you deliver here?",
      consentVersion: "test",
      // One moment for all, so only the id keeps the pages apart.
      createdAt,
    }))).returning({ id: api.commerceInquiries.id, status: api.commerceInquiries.status });
    for (const status of [undefined, ...inbox.MESSAGE_STATUSES]) {
      const ids = await allIds((page) => inbox.readMessages({ status, page }));
      assert.equal(await inbox.readMessageCount(status), ids.length);
      for (const row of added) assert.equal(ids.includes(row.id), status === undefined || row.status === status);
    }
  });

  it("counts returns and reviews as their lists do", async () => {
    const suffix = randomUUID();
    const { db } = api;
    const [cart] = await db.insert(api.commerceCarts).values({
      tokenDigest: `inbox-cart-${suffix}`, status: "converted", expiresAt: new Date(Date.now() + 3_600_000),
    }).returning({ id: api.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await db.insert(api.checkoutSessions).values({
      cartId: cart.id, tokenDigest: `inbox-checkout-${suffix}`, requestId: randomUUID(), payloadDigest: `inbox-${suffix}`,
      status: "completed", expiresAt: new Date(Date.now() + 3_600_000), completedAt: new Date(),
    }).returning({ id: api.checkoutSessions.id });
    assert.ok(checkout);
    const [order] = await db.insert(api.commerceOrders).values({
      orderNumber: `PA-INBOX-${suffix.slice(0, 8).toUpperCase()}`, accessTokenDigest: `inbox-access-${suffix}`,
      checkoutSessionId: checkout.id, guestEmail: `inbox-${suffix}@example.invalid`, status: "delivered", paymentState: "paid",
      subtotalAmountMinor: 30_000, totalAmountMinor: 30_000, shippingAddressSnapshot: {},
    }).returning({ id: api.commerceOrders.id });
    assert.ok(order);
    const items = await db.insert(api.commerceOrderItems).values([0, 1, 2].map((index) => ({
      orderId: order.id, productNameSnapshot: `Inbox Scent ${index}`, skuSnapshot: `INBOX-${index}`, sizeMlSnapshot: 50,
      unitPriceAmountMinor: 10_000, quantity: 1, lineTotalAmountMinor: 10_000,
    }))).returning({ id: api.commerceOrderItems.id });
    const reviewRows = await db.insert(api.reviews).values(inbox.REVIEW_STATUSES.map((status, index) => {
      const item = items[index];
      assert.ok(item);
      return { orderItemId: item.id, rating: 5, body: "Lovely", status };
    })).returning({ id: api.reviews.id, status: api.reviews.status });
    for (const status of [undefined, ...inbox.REVIEW_STATUSES]) {
      const ids = await allIds((page) => inbox.readReviews({ status, page }));
      assert.equal(await inbox.readReviewCount(status), ids.length);
      for (const row of reviewRows) assert.equal(ids.includes(row.id), status === undefined || row.status === status);
    }

    const [returned] = await db.insert(api.commerceReturns).values({ orderId: order.id, status: "requested", reason: "Broken" })
      .returning({ id: api.commerceReturns.id });
    assert.ok(returned && items[0]);
    await db.insert(api.commerceReturnItems).values({ returnId: returned.id, orderItemId: items[0].id, quantity: 1 });
    const holds = async (filter?: "open" | "finished") => {
      const ids = await allIds((page) => inbox.readReturns({ filter, page }));
      assert.equal(await inbox.readReturnCount(filter), ids.length);
      return ids.includes(returned.id);
    };
    for (const status of api.returnStatusEnum.enumValues) {
      await db.update(api.commerceReturns).set({ status }).where(api.eq(api.commerceReturns.id, returned.id));
      const isOpen = ["requested", "approved", "received"].includes(status);
      assert.deepEqual([await holds(), await holds("open"), await holds("finished")], [true, isOpen, !isOpen], status);
    }
    const page = await inbox.readReturns({ page: 1 });
    assert.deepEqual(page.items.find((row) => row.id === returned.id)?.items.map((item) => item.productName), ["Inbox Scent 0"]);
  });
});
