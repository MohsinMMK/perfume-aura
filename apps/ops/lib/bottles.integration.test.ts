/**
 * Bottle, packaging and perfume numbers against a guarded disposable loopback
 * PostgreSQL database.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

describe("bottle and packaging reads", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let bottles: typeof import("./bottles");
  let supplies: typeof import("./supplies");
  let summary: typeof import("./perfume-summary");
  let catalog: typeof import("./commerce-catalog");
  const tag = randomUUID().slice(0, 8);
  const ids = { series: "", other: "", made: "", madeSize: "", stocked: "", stockedSize: "", invoice: "", order: "", orderNumber: `PA-${tag}` };

  async function perfume(name: string, seriesId: string | null, sizeMl: number, reorderLevel: number) {
    const [product] = await api.db.insert(api.products)
      .values({ name: `${name} ${tag}`, slug: `${name}-${tag}`.toLowerCase(), seriesId, status: "active" })
      .returning({ id: api.products.id });
    const [variant] = await api.db.insert(api.productVariants)
      .values({ productId: product!.id, sku: `${name}-${tag}`, sizeMl, retailCents: 48_000, costCents: 9_000, reorderLevel, status: "active" })
      .returning({ id: api.productVariants.id });
    return [product!.id, variant!.id] as const;
  }

  /** The lines "What to buy" shows, counted the way the page does. */
  async function listedRows(): Promise<number> {
    const [alerts, low] = await Promise.all([supplies.readMaterialAlerts(), bottles.readLowBottles()]);
    return alerts.supplies.length + alerts.oil.length + low.length;
  }

  /** Low bottles of this test only: earlier suites may share the database. */
  async function ownLowBottles() {
    return (await bottles.readLowBottles()).filter((row) => row.productName.endsWith(tag));
  }

  before(async () => {
    api = (await import("./test-database")).database;
    bottles = await import("./bottles");
    supplies = await import("./supplies");
    summary = await import("./perfume-summary");
    catalog = await import("./commerce-catalog");
    await api.seedMainLocation();
    const fill = async (supplyId: string, quantity: number) => {
      await api.receiveSupply({ supplyId, quantity, totalCostCents: 70_000, supplierName: "Glass house", idempotencyKey: randomUUID() });
      return supplyId;
    };
    const packaging = async (kind: "bottle" | "box", quantity: number) => {
      const { supplyId } = await api.createSupplyItem({ kind, name: `${kind} ${tag}`, sizeMl: 50, reorderLevel: 5 });
      return fill(supplyId, quantity);
    };
    const bottleSupplyId = await packaging("bottle", 40);
    const boxSupplyId = await packaging("box", 5);
    // The migrations bring the one base mixture there can be.
    const [base] = await api.db.select({ id: api.supplyItems.id }).from(api.supplyItems).where(api.eq(api.supplyItems.kind, "base"));
    await fill(base!.id, 5_000);
    ids.series = (await api.createProductSeries({
      name: `Shelf ${tag}`, slug: `shelf-${tag}`, oilConcentrationPercent: 40, oilReorderLevelMl: 100,
    })).seriesId;
    ids.other = (await api.createProductSeries({
      name: `Other ${tag}`, slug: `other-${tag}`, oilConcentrationPercent: 40, oilReorderLevelMl: 100,
    })).seriesId;
    await api.upsertSeriesSize({ seriesId: ids.series, sizeMl: 50, defaultRetailCents: 48_000, bottleSupplyId, boxSupplyId, isActive: true });
    [ids.made, ids.madeSize] = await perfume("Made", ids.series, 50, 0);
    [ids.stocked, ids.stockedSize] = await perfume("Stocked", null, 100, 4);
    await perfume("Unbought", ids.series, 50, 0);

    await api.receiveOilLot({ productId: ids.made, kgBottles: 1, containerMl: 90, supplierName: "Oil house", idempotencyKey: randomUUID() });
    await api.applyMovement({ variantId: ids.stockedSize, type: "receive", quantity: 10, unitCostCents: 9_000, idempotencyKey: randomUUID() });

    const [customer] = await api.db.insert(api.customers).values({ name: "Shop buyer" }).returning({ id: api.customers.id });
    const [invoice] = await api.db.insert(api.invoices)
      .values({ customerId: customer!.id, number: "INV-2026-9101", status: "issued", issueDate: "2026-12-01", issuedAt: new Date(), subtotalCents: 100, totalCents: 100 })
      .returning({ id: api.invoices.id });
    ids.invoice = invoice!.id;
  });
  after(async () => {
    await api.pool.end();
  });

  it("counts in the menu exactly the lines What to buy lists", async () => {
    // Low oil (90 of 100 ml) and boxes (5 of 5); the bottles and base are fine.
    const before = await listedRows();
    assert.ok(before >= 2);
    assert.equal(await bottles.countLowStock(), before);
    const { lowSizes } = await bottles.readBottleTotals();
    assert.deepEqual(await ownLowBottles(), []);

    await api.applyMovement({ variantId: ids.stockedSize, type: "adjust", quantityDelta: -6, expectedOnHand: 10, note: "Counted", idempotencyKey: randomUUID() });
    const low = await ownLowBottles();
    assert.deepEqual(low.map(({ variantId, free, reorderLevel }) => ({ variantId, free, reorderLevel })), [
      { variantId: ids.stockedSize, free: 4, reorderLevel: 4 },
    ]);
    assert.equal(await listedRows(), before + 1);
    assert.equal(await bottles.countLowStock(), before + 1);
    assert.equal((await bottles.readBottleTotals()).lowSizes, lowSizes + 1);
  });

  it("treats held bottles as not free, so holds can make a size low", async () => {
    const hold = (qtyReserved: number) =>
      api.db.update(api.productVariants).set({ qtyReserved }).where(api.eq(api.productVariants.id, ids.stockedSize));
    await api.applyMovement({ variantId: ids.stockedSize, type: "receive", quantity: 2, idempotencyKey: randomUUID() });
    assert.equal((await ownLowBottles()).length, 0);
    await hold(3);
    assert.deepEqual((await ownLowBottles()).map((row) => row.free), [3]);
    const { items } = await bottles.readBottles({ q: tag, show: "low" });
    assert.deepEqual(items.map((row) => [row.variantId, row.qtyReserved, row.isLow]), [[ids.stockedSize, 3, true]]);
    await hold(0);
  });

  it("never calls a made-at-sale size low while no reorder level is set", async () => {
    const { items } = await bottles.readBottles({ q: `Made ${tag}` });
    assert.deepEqual(items.map((row) => [row.quantityOnHand, row.isLow]), [[0, false]]);
  });

  it("says how many more can be made for the sizes of one page", async () => {
    const { items } = await bottles.readBottles({ q: tag });
    const capacity = await api.loadVariantCapacity(items.map((row) => row.variantId));
    assert.equal(capacity.size, items.length);
    // 50 ml at 40% takes 20 ml of oil: 90 ml makes 4, fewer than the 5 boxes.
    assert.equal(capacity.get(ids.madeSize)?.canMake, 4);
    assert.equal(capacity.get(ids.madeSize)?.limitedBy, "oil");
    assert.equal(capacity.get(ids.stockedSize)?.canMake, 0);
  });

  it("counts sales by where they happened and links history to its sale", async () => {
    await api.applyMovement({
      variantId: ids.stockedSize, type: "sale", quantity: 2, refType: "invoice", refId: ids.invoice, idempotencyKey: randomUUID(),
    });
    await api.applyMovement({
      variantId: ids.stockedSize, type: "sale", quantity: 1, refType: "commerce_order", refId: randomUUID(), idempotencyKey: randomUUID(),
    });
    const activity = await summary.readPerfumeActivity(ids.stocked, { canViewOrders: false });
    assert.deepEqual(activity.soldInPeriod, { shop: 2, website: 1 });
    assert.deepEqual(activity.soldBySize, { [ids.stockedSize]: 3 });
    assert.equal(activity.recentOrders, null);

    const items = (await bottles.readBottleHistory({ canViewCost: true })).items
      .filter((row) => row.productId === ids.stocked);
    const shopSale = items.find((row) => row.source !== null);
    assert.deepEqual(shopSale?.source, { label: "INV-2026-9101", href: `/invoices/${ids.invoice}` });
    // An order that no longer exists gives no link, not a broken one.
    assert.equal(items.find((row) => row.refType === "commerce_order")?.source, null);
  });

  it("keeps purchase costs and prices out of what staff read", async () => {
    const history = async (canViewCost: boolean) =>
      (await bottles.readBottleHistory({ canViewCost })).items.map((row) => row.unitCostCents);
    assert.ok((await history(true)).some((cost) => cost === 9_000));
    assert.ok((await history(false)).every((cost) => cost === null));

    const purchases = async (canViewCost: boolean) =>
      (await supplies.readSupplyHistory({ canViewCost })).items.map((row) => row.totalCostCents);
    assert.ok((await purchases(true)).some((cost) => cost === 70_000));
    assert.ok((await purchases(false)).every((cost) => cost === null));

    const price = async (canViewPrice: boolean) =>
      (await summary.readPerfumeStock([ids.stocked], { canViewPrice })).sizes.get(ids.stocked);
    assert.deepEqual(await price(true), [{ sizeMl: 100, retailCents: 48_000 }]);
    assert.deepEqual(await price(false), [{ sizeMl: 100, retailCents: null }]);
  });

  it("counts perfumes with no oil bought, without calling them low", async () => {
    const alerts = await supplies.readMaterialAlerts();
    assert.ok(alerts.oilNeverBought >= 1);
    assert.deepEqual(
      alerts.oil.filter((row) => row.productName.endsWith(tag)).map((row) => [row.productId, row.availableMl]),
      [[ids.made, 90]],
    );
  });

  it("moves a published perfume to its new series page and leaves hand-made collections alone", async () => {
    const { db, eq, commerceCollectionProducts, commerceCollections, productPublications } = api;
    const move = (seriesId: string | null) =>
      api.assignProductSeries({ productId: ids.made, seriesId }, (tx) => catalog.moveSeriesCollection(tx, ids.made));
    const listedIn = async () =>
      (await db.select({ slug: commerceCollections.slug }).from(commerceCollectionProducts)
        .innerJoin(commerceCollections, eq(commerceCollections.id, commerceCollectionProducts.collectionId))
        .where(eq(commerceCollectionProducts.productId, ids.made))).map((row) => row.slug).sort();
    const setPublication = (status: "published" | "withdrawn") =>
      db.insert(productPublications).values({ productId: ids.made, status, publishedAt: new Date() })
        .onConflictDoUpdate({ target: productPublications.productId, set: { status } });

    const [gifts] = await db.insert(commerceCollections)
      .values({ name: `Gifts ${tag}`, slug: `gifts-${tag}` }).returning({ id: commerceCollections.id });
    await db.insert(commerceCollectionProducts).values({ collectionId: gifts!.id, productId: ids.made, position: 0 });

    await setPublication("published");
    await db.transaction((tx) => catalog.placeInSeriesCollection(tx, ids.made));
    assert.deepEqual(await listedIn(), [`gifts-${tag}`, `shelf-${tag}`]);

    await move(ids.other);
    assert.deepEqual(await listedIn(), [`gifts-${tag}`, `other-${tag}`]);
    await move(null);
    assert.deepEqual(await listedIn(), [`gifts-${tag}`]);

    await setPublication("withdrawn");
    await move(ids.series);
    assert.deepEqual(await listedIn(), [`gifts-${tag}`], "an unpublished perfume is not listed");
  });
});
