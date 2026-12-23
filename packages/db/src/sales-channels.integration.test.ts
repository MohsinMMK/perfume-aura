/**
 * Sales by channel and the cost of bottles that come back, on a guarded
 * disposable loopback database. Every test owns a window of time that no other
 * test file writes to, so the exact totals hold on a shared database.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl();
process.env.DATABASE_URL = testDatabaseUrl;

const timeZone = "Asia/Kolkata";

describe("sales by channel", { concurrency: false }, () => {
  let api: typeof import("./index");
  let locationId: string;
  let customerId: string;
  let invoiceNumber = 0;

  before(async () => {
    api = await import("./index");
    await api.seedMainLocation();
    const [location] = await api.db
      .select({ id: api.locations.id })
      .from(api.locations)
      .where(api.eq(api.locations.code, api.MAIN_LOCATION_CODE));
    assert.ok(location);
    locationId = location.id;
    const [customer] = await api.db
      .insert(api.customers)
      .values({ name: `Channel customer ${randomUUID()}` })
      .returning({ id: api.customers.id });
    assert.ok(customer);
    customerId = customer.id;
  });

  after(async () => {
    await api.pool.end();
  });

  async function addVariant(costCents: number, quantityOnHand = 50) {
    const suffix = randomUUID();
    const [product] = await api.db
      .insert(api.products)
      .values({ name: `Channel ${suffix}`, slug: `channel-${suffix}` })
      .returning({ id: api.products.id });
    assert.ok(product);
    const [variant] = await api.db
      .insert(api.productVariants)
      .values({ productId: product.id, sku: `CH-${suffix}`, sizeMl: 50, costCents, retailCents: 10_000, quantityOnHand })
      .returning({ id: api.productVariants.id });
    assert.ok(variant);
    return variant.id;
  }

  async function addInvoice(issuedAt: Date, totalCents: number, line?: { variantId: string; quantity: number }) {
    invoiceNumber += 1;
    const [invoice] = await api.db
      .insert(api.invoices)
      .values({
        customerId,
        number: `INV-2087-${String(invoiceNumber).padStart(4, "0")}`,
        status: "issued",
        subtotalCents: totalCents,
        totalCents,
        issuedAt,
      })
      .returning({ id: api.invoices.id });
    assert.ok(invoice);
    if (!line) return { invoiceId: invoice.id, lineId: "" };
    const unitPriceCents = totalCents / line.quantity;
    const [row] = await api.db
      .insert(api.invoiceLines)
      .values({
        invoiceId: invoice.id,
        variantId: line.variantId,
        description: "Channel bottle",
        quantity: line.quantity,
        unitPriceCents,
        lineTotalCents: totalCents,
        quantityFulfilled: line.quantity,
      })
      .returning({ id: api.invoiceLines.id });
    assert.ok(row);
    return { invoiceId: invoice.id, lineId: row.id };
  }

  /** `paidAt` holds one succeeded attempt per date; failed ones are added first. */
  async function addOrder(input: {
    paidAt: readonly Date[];
    failedAttempts?: number;
    goodsCents: number;
    deliveryCents?: number;
    discountCents?: number;
    item?: { variantId: string; quantity: number };
  }) {
    const suffix = randomUUID();
    const [cart] = await api.db
      .insert(api.commerceCarts)
      .values({ tokenDigest: `channel-cart-${suffix}`, status: "converted", expiresAt: new Date() })
      .returning({ id: api.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await api.db
      .insert(api.checkoutSessions)
      .values({ cartId: cart.id, tokenDigest: `channel-checkout-${suffix}`, status: "completed", expiresAt: new Date() })
      .returning({ id: api.checkoutSessions.id });
    assert.ok(checkout);
    const deliveryCents = input.deliveryCents ?? 0;
    const discountCents = input.discountCents ?? 0;
    const totalAmountMinor = input.goodsCents + deliveryCents - discountCents;
    const [order] = await api.db
      .insert(api.commerceOrders)
      .values({
        orderNumber: `PA-CH-${suffix}`,
        accessTokenDigest: `channel-access-${suffix}`,
        checkoutSessionId: checkout.id,
        guestEmail: `channel-${suffix}@example.invalid`,
        status: "confirmed",
        paymentState: "paid",
        subtotalAmountMinor: input.goodsCents,
        shippingAmountMinor: deliveryCents,
        discountAmountMinor: discountCents,
        totalAmountMinor,
        shippingAddressSnapshot: { country: "IN" },
      })
      .returning({ id: api.commerceOrders.id });
    assert.ok(order);
    const attempts = [
      ...Array.from({ length: input.failedAttempts ?? 0 }, () => ({ status: "failed" as const, verifiedAt: null })),
      ...input.paidAt.map((verifiedAt) => ({ status: "succeeded" as const, verifiedAt })),
    ];
    const attemptIds: string[] = [];
    for (const attempt of attempts) {
      const [row] = await api.db
        .insert(api.paymentAttempts)
        .values({ orderId: order.id, provider: "cashfree", idempotencyKey: randomUUID(), amountMinor: totalAmountMinor, ...attempt })
        .returning({ id: api.paymentAttempts.id });
      assert.ok(row);
      attemptIds.push(row.id);
    }
    let itemId = "";
    if (input.item) {
      const unitPriceAmountMinor = input.goodsCents / input.item.quantity;
      const [item] = await api.db
        .insert(api.commerceOrderItems)
        .values({
          orderId: order.id,
          variantId: input.item.variantId,
          productNameSnapshot: "Channel bottle",
          skuSnapshot: `CH-${suffix}`,
          sizeMlSnapshot: 50,
          unitPriceAmountMinor,
          quantity: input.item.quantity,
          lineTotalAmountMinor: input.goodsCents,
        })
        .returning({ id: api.commerceOrderItems.id });
      assert.ok(item);
      itemId = item.id;
    }
    return { orderId: order.id, itemId, attemptId: attemptIds.at(-1)! };
  }

  async function addRefund(attemptId: string, amountMinor: number, processedAt: Date | null) {
    await api.db.insert(api.commerceRefunds).values({
      paymentAttemptId: attemptId,
      idempotencyKey: randomUUID(),
      status: processedAt ? "succeeded" : "processing",
      amountMinor,
      reason: "Channel test",
      processedAt,
    });
  }

  async function addSale(input: {
    variantId: string;
    quantity: number;
    costCents: number;
    createdAt: Date;
    ref?: { type: "invoice" | "commerce_order"; id: string };
  }) {
    await api.db.insert(api.stockMovements).values({
      variantId: input.variantId,
      locationId,
      type: "sale",
      quantityDelta: -input.quantity,
      quantityAfter: 1,
      refType: input.ref?.type ?? null,
      refId: input.ref?.id ?? null,
      unitCostCents: input.costCents,
      costBasis: "snapshot",
      createdAt: input.createdAt,
    });
  }

  /** The ledger is append-only and stamps its own time, so workflow returns are read by when they ran. */
  async function databaseNow() {
    const result = await api.db.execute<{ at: string }>(api.sql`select clock_timestamp()::text as at`);
    return new Date(result.rows[0]!.at);
  }

  const days = (from: string, to: string) => ({
    from: new Date(`${from}T00:00:00+05:30`),
    to: new Date(`${to}T00:00:00+05:30`),
  });

  it("counts an order once across attempts, and a linked order through its invoice only", async () => {
    const at = new Date("2087-01-05T06:00:00Z");
    const later = new Date("2087-01-15T06:00:00Z");
    const variantId = await addVariant(0);
    const invoice = await addInvoice(at, 50_000);
    await addSale({ variantId, quantity: 5, costCents: 0, createdAt: at, ref: { type: "invoice", id: invoice.invoiceId } });
    await addSale({ variantId, quantity: 1, costCents: 0, createdAt: at });

    // Failed tries, then two succeeded ones, the second in the next period.
    const retried = await addOrder({ paidAt: [at, later], failedAttempts: 2, goodsCents: 20_000, deliveryCents: 4_000, discountCents: 1_000 });
    await addSale({ variantId, quantity: 2, costCents: 0, createdAt: at, ref: { type: "commerce_order", id: retried.orderId } });
    await addOrder({ paidAt: [], failedAttempts: 1, goodsCents: 99_000 });

    const linked = await addOrder({ paidAt: [at], goodsCents: 30_000, deliveryCents: 5_000 });
    const linkedInvoice = await addInvoice(at, 35_000);
    await api.linkCommerceOrderInvoice({ orderId: linked.orderId, invoiceId: linkedInvoice.invoiceId, transition: "prepaid_paid" });
    await addRefund(linked.attemptId, 5_000, at);

    const sales = await api.getSalesByChannel(days("2087-01-01", "2087-01-11"));
    assert.deepEqual(sales, {
      shop: { orders: 2, bottles: 6, salesCents: 85_000, deliveryCents: 0, refundedCents: 5_000, netCents: 80_000 },
      website: { orders: 1, bottles: 2, salesCents: 19_000, deliveryCents: 4_000, refundedCents: 0, netCents: 23_000 },
      total: { orders: 3, bottles: 8, salesCents: 104_000, deliveryCents: 4_000, refundedCents: 5_000, netCents: 103_000 },
    });
    assert.deepEqual(await api.getBottlesByChannel(days("2087-01-01", "2087-01-11")), { shop: 6, website: 2, total: 8 });

    const next = await api.getSalesByChannel(days("2087-01-11", "2087-01-21"));
    assert.equal(next.total.orders, 0);
    assert.equal(next.total.netCents, 0);
  });

  it("dates a refund by when the money went back, and a full refund nets to zero", async () => {
    const order = await addOrder({ paidAt: [new Date("2087-02-05T06:00:00Z")], goodsCents: 20_000, deliveryCents: 4_000 });
    await addRefund(order.attemptId, 6_000, new Date("2087-02-06T06:00:00Z"));
    await addRefund(order.attemptId, 18_000, new Date("2087-02-15T06:00:00Z"));
    await addRefund(order.attemptId, 1_000, null);

    const first = await api.getSalesByChannel(days("2087-02-01", "2087-02-11"));
    assert.equal(first.website.refundedCents, 6_000);
    assert.equal(first.website.netCents, 18_000);

    const second = await api.getSalesByChannel(days("2087-02-11", "2087-02-21"));
    assert.equal(second.website.orders, 0);
    assert.equal(second.website.refundedCents, 18_000);
    assert.equal(second.website.netCents, -18_000);

    const both = await api.getSalesByChannel(days("2087-02-01", "2087-02-21"));
    assert.equal(both.website.netCents, 0);
    assert.equal(both.total.netCents, 0);
  });

  it("starts and ends a period at business midnight", async () => {
    const now = new Date("2087-03-10T12:00:00+05:30");
    for (const issuedAt of [
      "2087-03-03T23:59:59.999+05:30",
      "2087-03-04T00:00:00.000+05:30",
      "2087-03-09T23:59:59.999+05:30",
      "2087-03-10T00:00:00.000+05:30",
    ]) {
      await addInvoice(new Date(issuedAt), 1_000);
    }
    await addOrder({ paidAt: [new Date("2087-03-03T23:59:59.999+05:30")], goodsCents: 500 });
    await addOrder({ paidAt: [new Date("2087-03-04T00:00:00.000+05:30")], goodsCents: 500 });

    const week = await api.getSalesByChannel(api.businessPeriodBounds(7, now, timeZone));
    assert.equal(week.shop.orders, 3);
    assert.equal(week.website.orders, 1);
    const today = await api.getSalesByChannel(api.businessPeriodBounds(1, now, timeZone));
    assert.equal(today.shop.orders, 1);
    assert.equal(today.website.orders, 0);
  });

  it("gives back the cost each bottle was sold at, for shop returns and website restocks", async () => {
    const soldAt = new Date("2087-04-05T06:00:00Z");
    const from = await databaseNow();

    // One size sold in two rows at different costs: (1 × 100 + 3 × 200) / 4 = 175.
    const shopVariant = await addVariant(100);
    const invoice = await addInvoice(soldAt, 40_000, { variantId: shopVariant, quantity: 4 });
    const invoiceRef = { type: "invoice" as const, id: invoice.invoiceId };
    await addSale({ variantId: shopVariant, quantity: 1, costCents: 100, createdAt: soldAt, ref: invoiceRef });
    await addSale({ variantId: shopVariant, quantity: 3, costCents: 200, createdAt: soldAt, ref: invoiceRef });
    await api.receiveInvoiceLineReturn({
      invoiceId: invoice.invoiceId,
      lineId: invoice.lineId,
      quantity: 2,
      reason: "Wrong size",
      idempotencyKey: randomUUID(),
    });

    const webVariant = await addVariant(300);
    async function soldOrder(quantity: number) {
      const order = await addOrder({ paidAt: [soldAt], goodsCents: quantity * 10_000, item: { variantId: webVariant, quantity } });
      await addSale({ variantId: webVariant, quantity, costCents: 300, createdAt: soldAt, ref: { type: "commerce_order", id: order.orderId } });
      return order;
    }
    async function restock(order: { orderId: string; itemId: string }, quantity: number, idempotencyPrefix: string) {
      await api.runDomainTransaction((tx) =>
        api.restockOrderItemsInTransaction(tx, {
          orderId: order.orderId,
          lines: [{ orderItemId: order.itemId, quantity }],
          idempotencyPrefix,
          note: "Channel test",
          actorUserId: "channel-test",
        }),
      );
    }
    await restock(await soldOrder(3), 3, "commerce-order-cancel");
    await restock(await soldOrder(2), 1, `commerce-return:${randomUUID()}`);
    await restock(await soldOrder(1), 1, "commerce-rto");

    // A return that names no sale has no cost to give back.
    await api.applyMovement({ variantId: webVariant, type: "return", quantity: 1, refType: "test", refId: "channel-unknown" });

    // The price paid today must not matter.
    await api.db.update(api.productVariants).set({ costCents: 99_999 })
      .where(api.inArray(api.productVariants.id, [shopVariant, webVariant]));

    const to = new Date((await databaseNow()).getTime() + 1);
    assert.deepEqual(await api.getReturnedBottles({ from, to }), {
      byCustomers: { bottles: 5, costCents: 2 * 175 + 300 + 300 },
      cancelled: { bottles: 3, costCents: 900 },
      withoutCost: 1,
    });
  });

  it("takes returned cost off the period the bottle came back in", async () => {
    const soldAt = new Date("2087-06-05T06:00:00Z");
    const variantId = await addVariant(9_999);
    const order = await addOrder({ paidAt: [soldAt], goodsCents: 40_000, item: { variantId, quantity: 4 } });
    await addSale({ variantId, quantity: 4, costCents: 300, createdAt: soldAt, ref: { type: "commerce_order", id: order.orderId } });
    await api.db.insert(api.stockMovements).values({
      variantId,
      locationId,
      type: "return",
      quantityDelta: 3,
      quantityAfter: 4,
      refType: "commerce_order_item",
      refId: order.itemId,
      idempotencyKey: `commerce-return:${randomUUID()}:${order.itemId}`,
      createdAt: new Date("2087-06-15T06:00:00Z"),
    });

    const now = new Date("2087-06-20T12:00:00+05:30");
    const whole = await api.getFinanceSnapshot(20, { now, timeZone });
    assert.equal(whole.cogsTotalCents, 1_200);
    assert.equal(whole.netCostCents, 300);
    assert.equal(whole.sales.total.netCents, 40_000);
    assert.equal(whole.profitCents, 39_700);
    assert.equal(whole.bottlesSoldWithoutCost, 0);

    // The sale was in an earlier period, so only the cost coming back shows.
    const later = await api.getFinanceSnapshot(8, { now, timeZone });
    assert.equal(later.cogsTotalCents, 0);
    assert.equal(later.netCostCents, -900);
    assert.equal(later.profitCents, 900);
  });

  it("reports bottles and oil whose cost was never entered instead of guessing", async () => {
    const before = await api.getStockValue();
    const freeVariant = await addVariant(0, 4);
    await addVariant(500, 2);
    const archived = await addVariant(500, 3);
    await api.db.update(api.productVariants).set({ status: "archived" })
      .where(api.eq(api.productVariants.id, archived));
    await addSale({ variantId: freeVariant, quantity: 2, costCents: 0, createdAt: new Date("2087-05-05T06:00:00Z") });

    const [variant] = await api.db.select({ productId: api.productVariants.productId })
      .from(api.productVariants).where(api.eq(api.productVariants.id, freeVariant));
    assert.ok(variant);
    const lot = { productId: variant.productId, kgBottles: 1, receivedQuantityMl: 1_000 };
    await api.db.insert(api.oilLots).values([
      { ...lot, remainingQuantityMl: 250, totalCostCents: 400_000 },
      { ...lot, remainingQuantityMl: 500, totalCostCents: null },
      { ...lot, remainingQuantityMl: 0, totalCostCents: null },
    ]);

    const finance = await api.getFinanceSnapshot(10, { now: new Date("2087-05-09T12:00:00+05:30"), timeZone });
    assert.equal(finance.bottlesSoldWithoutCost, 2);
    assert.equal(finance.stock.bottles - before.bottles, 6);
    assert.equal(finance.stock.bottlesCostCents - before.bottlesCostCents, 1_000);
    assert.equal(finance.stock.bottlesRetailCents - before.bottlesRetailCents, 60_000);
    assert.equal(finance.stock.bottlesWithoutCost - before.bottlesWithoutCost, 4);
    assert.equal(finance.stock.archivedBottles - before.archivedBottles, 3);
    assert.equal(finance.stock.oilCostCents - before.oilCostCents, 100_000);
    assert.equal(finance.stock.oilPurchasesWithoutCost - before.oilPurchasesWithoutCost, 1);
  });
});
