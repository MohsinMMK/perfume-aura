/**
 * Home and Reports numbers against a guarded disposable loopback PostgreSQL
 * database, in a window of time no other test file writes to.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

describe("home and report reads", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let home: typeof import("./home-reads");
  let reports: typeof import("./report-reads");
  const now = new Date("2086-03-10T09:00:00Z");
  const productIds: string[] = [];
  const variantIds: string[] = [];

  before(async () => {
    [api, home, reports] = await Promise.all([
      import("./test-database").then((module) => module.database),
      import("./home-reads"),
      import("./report-reads"),
    ]);
    await api.seedMainLocation();
    const [location] = await api.db.select({ id: api.locations.id }).from(api.locations)
      .where(api.eq(api.locations.code, api.MAIN_LOCATION_CODE));
    const [customer] = await api.db.insert(api.customers)
      .values({ name: `Home ${randomUUID()}` }).returning({ id: api.customers.id });
    assert.ok(location && customer);

    // Two perfumes that share a name must stay two rows.
    const name = `Same name ${randomUUID()}`;
    for (let index = 0; index < 2; index += 1) {
      const suffix = randomUUID();
      const [product] = await api.db.insert(api.products)
        .values({ name, slug: `home-${suffix}`, status: "active" }).returning({ id: api.products.id });
      assert.ok(product);
      const [variant] = await api.db.insert(api.productVariants)
        .values({ productId: product.id, sku: `HM-${suffix}`, sizeMl: 50, costCents: 0, retailCents: 10_000 })
        .returning({ id: api.productVariants.id });
      assert.ok(variant);
      productIds.push(product.id);
      variantIds.push(variant.id);
    }
    const sale = (index: number, quantity: number, refType: string) => ({
      variantId: variantIds[index]!,
      locationId: location.id,
      type: "sale" as const,
      quantityDelta: -quantity,
      quantityAfter: 0,
      refType,
      refId: randomUUID(),
      unitCostCents: 0,
      costBasis: "snapshot" as const,
      createdAt: now,
    });
    await api.db.insert(api.stockMovements).values([
      sale(0, 3, "invoice"), sale(0, 2, "commerce_order"), sale(1, 4, "invoice"),
    ]);

    for (const [index, issueDate] of ["2086-03-09", "2086-03-10"].entries()) {
      await api.db.insert(api.invoices).values({
        customerId: customer.id,
        number: `INV-2086-000${index + 1}`,
        status: "issued",
        subtotalCents: 12_345,
        totalCents: 12_345,
        issueDate,
        issuedAt: now,
      });
    }

    const [lot] = await api.db.insert(api.oilLots).values({
      productId: productIds[0]!, kgBottles: 1, receivedQuantityMl: 1_000, remainingQuantityMl: 900,
    }).returning({ id: api.oilLots.id });
    assert.ok(lot);
    await api.db.insert(api.oilMovements).values({
      lotId: lot.id, productId: productIds[0]!, type: "sale", quantityDeltaMl: -100, quantityAfterMl: 900,
      refType: "invoice", refId: randomUUID(), idempotencyKey: `home:${randomUUID()}`, createdAt: now,
    });
  });

  after(async () => {
    await api.pool.end();
  });

  it("gives staff the bottles sold today and no rupee value", async () => {
    const later = new Date(now.getTime() + 60_000);
    const staff = await home.readHomeToday({ canViewMoney: false }, later);
    assert.deepEqual(staff, { bottles: { shop: 7, website: 2, total: 9 }, sales: null });
    assert.doesNotMatch(JSON.stringify(staff), /Cents|24690|12345/);

    const owner = await home.readHomeToday({ canViewMoney: true }, later);
    assert.deepEqual(owner.bottles, staff.bottles);
    assert.deepEqual(owner.sales, { shopCents: 24_690, websiteCents: 0, totalCents: 24_690 });
  });

  it("chases an unpaid invoice from the day after it was issued", async () => {
    const onTheDay = await home.readPastDueInvoiceCount(now);
    const nextDay = await home.readPastDueInvoiceCount(new Date("2086-03-11T09:00:00Z"));
    assert.equal(nextDay - onTheDay, 1);
  });

  it("splits top perfumes by channel and keeps same-named perfumes apart", async () => {
    const report = await reports.readOperationsReport(
      { from: now, to: new Date(now.getTime() + 60_000) },
      30,
    );
    assert.deepEqual(
      report.topPerfumes.map(({ variantId, quantity, websiteQuantity }) => ({ variantId, quantity, websiteQuantity })),
      [
        { variantId: variantIds[0], quantity: 5, websiteQuantity: 2 },
        { variantId: variantIds[1], quantity: 4, websiteQuantity: 0 },
      ],
    );
    assert.equal(report.oilUsedMl, 100);
    assert.deepEqual(
      report.oilRunningOut.map(({ productId, freeMl, usedMl, daysLeft }) => ({ productId, freeMl, usedMl, daysLeft })),
      [{ productId: productIds[0], freeMl: 900, usedMl: 100, daysLeft: 270 }],
    );
    assert.deepEqual(report.shopPayments, []);
  });
});
