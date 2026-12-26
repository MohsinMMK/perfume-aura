/**
 * The oil page's numbers against a guarded disposable loopback PostgreSQL
 * database: every total must match the movements behind it.
 */
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

describe("oil page reads", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let reads: typeof import("./oil-reads");
  const ids: Record<"plenty" | "low" | "empty" | "none" | "retired" | "noSeries", string> = {
    plenty: "", low: "", empty: "", none: "", retired: "", noSeries: "",
  };
  const tag = randomUUID().slice(0, 8);
  const refIds = { invoice: "" };
  const invoiceNumber = `INV-2026-${randomInt(100_000_000, 1_000_000_000)}`;
  // The full gate shares one database, so nothing here may assume it is empty.
  let earlier: import("./oil-reads").OilOverview;
  const isMine = (row: { productName: string }) => row.productName.endsWith(tag);

  async function perfume(name: string, seriesId: string | null, sizes: number[] = []) {
    const [row] = await api.db
      .insert(api.products)
      .values({ name: `${name} ${tag}`, slug: `${name}-${tag}`.toLowerCase().replaceAll(" ", "-"), seriesId, status: "active" })
      .returning({ id: api.products.id });
    for (const sizeMl of sizes) {
      await api.db.insert(api.productVariants).values({
        productId: row!.id, sku: `${name}-${sizeMl}-${tag}`, sizeMl, retailCents: 100, costCents: 0, status: "active",
      });
    }
    return row!.id;
  }

  const add = (productId: string, containerMl: number, extra = {}) =>
    api.receiveOilLot({ productId, kgBottles: 1, containerMl, idempotencyKey: randomUUID(), ...extra });

  const sell = (productId: string, oilMl: number, refId: string) =>
    api.runDomainTransaction((tx) =>
      api.consumeOilInTransaction(tx, {
        demands: [{ productId, oilMl }], refType: "invoice", refId, idempotencyPrefix: `oil:test:${randomUUID()}`,
      }),
    );

  /** The ledger is append-only, so an old sale is written with its old date. */
  async function sellLongAgo(productId: string, takes: number[]) {
    const lots = await api.db
      .select().from(api.oilLots).where(api.eq(api.oilLots.productId, productId))
      .orderBy(api.asc(api.oilLots.createdAt), api.asc(api.oilLots.id));
    for (const [index, oilMl] of takes.entries()) {
      const lot = lots[index]!;
      const left = lot.remainingQuantityMl - oilMl;
      await api.db.update(api.oilLots).set({ remainingQuantityMl: left }).where(api.eq(api.oilLots.id, lot.id));
      await api.db.insert(api.oilMovements).values({
        lotId: lot.id, productId, type: "sale", quantityDeltaMl: -oilMl, quantityAfterMl: left,
        refType: "invoice", refId: randomUUID(), idempotencyKey: `oil:test:${randomUUID()}`,
        createdAt: new Date(Date.now() - 45 * 86_400_000),
      });
    }
  }

  before(async () => {
    api = (await import("./test-database")).database;
    reads = await import("./oil-reads");
    earlier = await reads.readOilOverview();
    const { seriesId } = await api.createProductSeries({
      name: `Reads ${tag}`, slug: `reads-${tag}`, oilConcentrationPercent: 40, oilReorderLevelMl: 100,
    });
    ids.plenty = await perfume("Amber plenty", seriesId, [50, 30]);
    ids.low = await perfume("Cedar low", seriesId, [50]);
    ids.empty = await perfume("Dune empty", seriesId);
    ids.none = await perfume("Elm none", seriesId);
    ids.retired = await perfume("Fig retired", seriesId);
    ids.noSeries = await perfume("Grape 100%", null, [50]);

    const [customer] = await api.db
      .insert(api.customers).values({ name: "Oil buyer" }).returning({ id: api.customers.id });
    const [invoice] = await api.db
      .insert(api.invoices)
      .values({ customerId: customer!.id, number: invoiceNumber, status: "issued", issueDate: "2026-12-01", issuedAt: new Date(), subtotalCents: 100, totalCents: 100 })
      .returning({ id: api.invoices.id });
    refIds.invoice = invoice!.id;

    await add(ids.plenty, 1000, { totalCostCents: 50_000, supplierName: "Oil house" });
    await add(ids.plenty, 2000);
    await sellLongAgo(ids.plenty, [1000, 100]);
    await sell(ids.plenty, 300, refIds.invoice);
    await api.correctOil({
      actorUserId: null, productId: ids.plenty, kind: "count", amountMl: 1500, recordedMl: 1600, idempotencyKey: randomUUID(),
    });
    const [openLot] = await api.db
      .select({ id: api.oilLots.id }).from(api.oilLots)
      .where(api.and(api.eq(api.oilLots.productId, ids.plenty), api.gt(api.oilLots.remainingQuantityMl, 0)));
    await api.db.update(api.oilLots).set({ reservedQuantityMl: 60 }).where(api.eq(api.oilLots.id, openLot!.id));

    await add(ids.low, 90);
    await add(ids.empty, 40);
    await sell(ids.empty, 40, refIds.invoice);
    await add(ids.retired, 70);
    await api.db.update(api.products).set({ status: "archived" }).where(api.eq(api.products.id, ids.retired));
    await add(ids.noSeries, 10);
  });

  after(async () => {
    await api.pool.end().catch(() => undefined);
  });

  it("totals equal the movements and the rows behind them", async () => {
    const overview = await reads.readOilOverview();
    const added = Object.fromEntries(
      Object.entries(overview).map(([key, value]) => [key, value - earlier[key as keyof typeof earlier]]),
    );
    assert.deepEqual(added, {
      leftMl: 1670,
      heldMl: 60,
      freeMl: 1610,
      usedLast30DaysMl: 340,
      receivedMl: 3210,
      correctedMl: -100,
      perfumesWithOil: 4,
      perfumesLow: 2,
      perfumesNeverBought: 1,
    });

    const { items } = await reads.readOilPerfumes({ filter: "all", q: tag });
    const sum = (pick: (row: (typeof items)[number]) => number) =>
      items.reduce((total, row) => total + pick(row), 0);
    assert.equal(sum((row) => row.leftMl), added.leftMl);
    assert.equal(sum((row) => row.heldMl), added.heldMl);
    assert.equal(sum((row) => row.usedLast30DaysMl), added.usedLast30DaysMl);
    const [ledger] = await api.db
      .select({ total: api.sql<number>`sum(${api.oilMovements.quantityDeltaMl})::int` })
      .from(api.oilMovements)
      .where(api.inArray(api.oilMovements.productId, Object.values(ids)));
    assert.equal(ledger!.total, added.leftMl);

    for (const [filter, total] of [
      ["with", overview.perfumesWithOil],
      ["low", overview.perfumesLow],
      ["none", overview.perfumesNeverBought],
    ] as const) {
      assert.equal((await reads.readOilPerfumes({ filter })).total, total, filter);
    }
  });

  it("shows what one perfume has, used, can make and how long it lasts", async () => {
    const { items } = await reads.readOilPerfumes({ filter: "with", q: `amber plenty ${tag}` });
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], {
      productId: ids.plenty,
      productName: `Amber plenty ${tag}`,
      seriesName: `Reads ${tag}`,
      leftMl: 1500,
      heldMl: 60,
      // The first 1000 ml purchase is used up.
      openedMl: 2000,
      lowAtMl: 160,
      usedLast30DaysMl: 300,
      usedMl: 1400,
      daysLeft: 144,
      // 40% oil: 12 ml and 20 ml a bottle from 1440 free ml.
      canMake: [{ sizeMl: 30, bottles: 120 }, { sizeMl: 50, bottles: 72 }],
      status: "ok",
    });
    const all = await reads.readOilPerfumes({ filter: "all", q: tag });
    const status = new Map(all.items.map((row) => [row.productId, row.status]));
    assert.deepEqual(
      [ids.low, ids.empty, ids.none, ids.retired, ids.noSeries].map((id) => status.get(id)),
      ["low", "out", "none", "archived", "ok"],
    );
    const noSeries = all.items.find((row) => row.productId === ids.noSeries);
    assert.deepEqual([noSeries?.lowAtMl, noSeries?.canMake, noSeries?.daysLeft], [null, [], null]);
  });

  it("agrees with What to buy on which oil is low", async () => {
    const { freeOilMl, lowOil } = await import("./low-stock");
    const rows = await api.db
      .select({ id: api.products.id, freeMl: freeOilMl })
      .from(api.products)
      .innerJoin(api.productSeries, api.eq(api.productSeries.id, api.products.seriesId))
      .innerJoin(api.oilLots, api.eq(api.oilLots.productId, api.products.id))
      .where(api.eq(api.products.status, "active"))
      .groupBy(api.products.id, api.productSeries.id)
      .having(lowOil);
    const low = await reads.readOilPerfumes({ filter: "low", q: tag });
    assert.deepEqual(low.items.map((row) => row.productId), [ids.empty, ids.low]);
    assert.deepEqual(new Set(rows.map((row) => row.id).filter((id) => Object.values(ids).includes(id))), new Set([ids.empty, ids.low]));
  });

  it("pages in a fixed order and takes search text literally", async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const result = await reads.readOilPerfumes({ filter: "all", q: tag, page, pageSize: 2 });
      assert.equal(result.total, 6);
      seen.push(...result.items.map((row) => row.productId));
    }
    assert.equal(new Set(seen).size, 6);
    const literal = await reads.readOilPerfumes({ filter: "all", q: `100% ${tag}` });
    assert.deepEqual(literal.items.map((row) => row.productId), [ids.noSeries]);
    // As a wildcard this would find "Amber plenty".
    assert.equal((await reads.readOilPerfumes({ filter: "all", q: `amber%${tag}` })).total, 0);
  });

  it("never sends purchase costs to staff", async () => {
    const staff = await reads.readOilPurchases({ canViewCost: false, pageSize: 100 });
    assert.equal(staff.items.filter(isMine).length, 6);
    assert.ok(staff.items.every((row) => row.totalCostCents === null));
    const owner = await reads.readOilPurchases({ canViewCost: true, pageSize: 100 });
    assert.equal(owner.items.filter(isMine).find((row) => row.supplierName === "Oil house")?.totalCostCents, 50_000);
  });

  it("history shows the perfume's oil after each change and links the sale", async () => {
    const history = await reads.readOilHistory({ pageSize: 100 });
    const rows = history.items.filter((row) => row.productName === `Amber plenty ${tag}`);
    assert.equal(rows[0]?.leftAfterMl, 1500);
    assert.match(rows[0]?.note ?? "", /^Counted 1,500 ml, record said 1,600 ml$/);
    assert.equal(rows[0]?.source, null);
    const sale = rows.find((row) => row.type === "sale" && row.source);
    assert.deepEqual(sale?.source, { label: invoiceNumber, href: `/invoices/${refIds.invoice}` });
    assert.equal(sale?.leftAfterMl, 1600);
  });

  it("offers every perfume that can take oil or still has some", async () => {
    const options = (await reads.readOilPerfumeOptions()).filter((row) => row.name.endsWith(tag));
    assert.equal(options.length, 6);
    assert.deepEqual(
      options.find((row) => row.id === ids.none),
      { id: ids.none, name: `Elm none ${tag}`, seriesName: `Reads ${tag}`, isArchived: false, hasPurchases: false, leftMl: 0, heldMl: 0 },
    );
  });
});
