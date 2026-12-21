import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl();

type Line = Readonly<{ variantId: string; quantity: number }>;

describe("storefront checkout makes bottles at sale", () => {
  let db: typeof import("./client").db;
  let pool: typeof import("./client").pool;
  let schema: typeof import("./schema/index");
  let production: typeof import("./production");
  let receiveOilLot: typeof import("./oil-inventory").receiveOilLot;
  let reservations: typeof import("./commerce-reservations");
  let DomainError: typeof import("./domain-errors").DomainError;
  let baseId = "";

  const expiresAt = () => new Date(Date.now() + 30 * 60_000);
  const hasCode = (code: string) => (error: unknown) =>
    error instanceof DomainError && error.code === code;

  before(async () => {
    ({ db, pool } = await import("./client"));
    schema = await import("./schema/index");
    production = await import("./production");
    ({ receiveOilLot } = await import("./oil-inventory"));
    reservations = await import("./commerce-reservations");
    ({ DomainError } = await import("./domain-errors"));
    await db.insert(schema.locations).values({ code: "MAIN", name: "Main" }).onConflictDoNothing();
    const [base] = await db.select({ id: schema.supplyItems.id }).from(schema.supplyItems)
      .where(and(eq(schema.supplyItems.kind, "base"), eq(schema.supplyItems.status, "active")));
    assert.ok(base);
    baseId = base.id;
    await production.receiveSupply({
      supplyId: baseId,
      quantity: 100_000,
      idempotencyKey: randomUUID(),
    });
  });

  after(async () => {
    await pool.end().catch(() => undefined);
  });

  async function seedSeries(options: Readonly<{
    percent: number;
    bottles: number;
    boxes?: number;
  }>) {
    const suffix = randomUUID();
    const { seriesId } = await production.createProductSeries({
      name: `Make ${suffix}`,
      slug: `make-${suffix}`,
      oilConcentrationPercent: options.percent,
      oilReorderLevelMl: 0,
    });
    const supply = async (kind: "bottle" | "box", quantity: number) => {
      const { supplyId } = await production.createSupplyItem({
        kind,
        name: `${kind} ${suffix}`,
        sizeMl: 50,
        reorderLevel: 0,
      });
      if (quantity > 0) {
        await production.receiveSupply({ supplyId, quantity, idempotencyKey: randomUUID() });
      }
      return supplyId;
    };
    const bottleId = await supply("bottle", options.bottles);
    const boxId = options.boxes === undefined ? null : await supply("box", options.boxes);
    await production.upsertSeriesSize({
      actorUserId: null,
      seriesId,
      sizeMl: 50,
      defaultRetailCents: 100_000,
      bottleSupplyId: bottleId,
      boxSupplyId: boxId,
      isActive: true,
    });
    return { seriesId, bottleId, boxId };
  }

  /** A sellable 50 ml variant with `finished` bottles and `oilMl` of concentrate. */
  async function seedVariant(options: Readonly<{
    seriesId: string | null;
    finished: number;
    oilMl: number;
  }>) {
    const suffix = randomUUID();
    const [product] = await db.insert(schema.products).values({
      name: `Make at sale ${suffix}`,
      slug: `make-at-sale-${suffix}`,
      seriesId: options.seriesId,
      status: "active",
    }).returning({ id: schema.products.id });
    assert.ok(product);
    const [variant] = await db.insert(schema.productVariants).values({
      productId: product.id,
      sku: `MAS-${suffix}`,
      sizeMl: 50,
      costCents: 30_000,
      retailCents: 100_000,
      quantityOnHand: options.finished,
      status: "active",
    }).returning({ id: schema.productVariants.id });
    assert.ok(variant);
    const approvedAt = new Date();
    await db.insert(schema.productPublications).values({
      productId: product.id,
      publicName: `Make at sale ${suffix}`,
      publicSlug: `make-at-sale-${suffix}`,
      status: "published",
      legalApprovedAt: approvedAt,
      legalApprovalReference: "legal",
      contentApprovedAt: approvedAt,
      contentApprovalReference: "content",
      mediaApprovedAt: approvedAt,
      mediaApprovalReference: "media",
      publishedAt: approvedAt,
    });
    await db.insert(schema.variantPrices).values({
      variantId: variant.id,
      amountMinor: 100_000,
      approvedAt,
      approvalReference: "price",
      active: true,
    });
    if (options.oilMl > 0) {
      const { lotId } = await receiveOilLot({
        productId: product.id,
        kgBottles: 1,
        idempotencyKey: randomUUID(),
      });
      await db.update(schema.oilLots).set({ remainingQuantityMl: options.oilMl })
        .where(eq(schema.oilLots.id, lotId));
    }
    return { productId: product.id, variantId: variant.id };
  }

  async function seedCheckout(lines: readonly Line[]) {
    const suffix = randomUUID();
    const [cart] = await db.insert(schema.commerceCarts).values({
      tokenDigest: `cart-${suffix}`,
      expiresAt: new Date(Date.now() + 60 * 60_000),
    }).returning({ id: schema.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await db.insert(schema.checkoutSessions).values({
      cartId: cart.id,
      tokenDigest: `checkout-${suffix}`,
      requestId: randomUUID(),
      payloadDigest: `payload-${suffix}`,
      expiresAt: new Date(Date.now() + 40 * 60_000),
    }).returning({ id: schema.checkoutSessions.id });
    assert.ok(checkout);
    const total = lines.reduce((sum, line) => sum + line.quantity * 100_000, 0);
    const [order] = await db.insert(schema.commerceOrders).values({
      orderNumber: `PA-MAS-${suffix}`,
      accessTokenDigest: `access-${suffix}`,
      checkoutSessionId: checkout.id,
      guestEmail: "make-at-sale@example.invalid",
      paymentState: "prepaid_pending",
      subtotalAmountMinor: total,
      totalAmountMinor: total,
      shippingAddressSnapshot: { postalCode: "500001" },
    }).returning({ id: schema.commerceOrders.id });
    assert.ok(order);
    await db.insert(schema.commerceOrderItems).values(lines.map((line) => ({
      orderId: order.id,
      variantId: line.variantId,
      productNameSnapshot: "Make at sale",
      skuSnapshot: `MAS-${suffix}`,
      sizeMlSnapshot: 50,
      unitPriceAmountMinor: 100_000,
      quantity: line.quantity,
      lineTotalAmountMinor: line.quantity * 100_000,
    })));
    return {
      checkoutSessionId: checkout.id,
      orderId: order.id,
      reserve: () => reservations.reserveCheckoutStock({
        checkoutSessionId: checkout.id,
        items: lines,
        expiresAt: expiresAt(),
      }),
      settle: () => reservations.consumeCheckoutReservations({
        checkoutSessionId: checkout.id,
        orderId: order.id,
      }),
      release: () => reservations.releaseCheckoutReservations({
        checkoutSessionId: checkout.id,
        reason: "cancelled",
      }),
    };
  }

  async function supply(id: string) {
    const [row] = await db.select({
      onHand: schema.supplyItems.quantityOnHand,
      reserved: schema.supplyItems.reservedQuantity,
    }).from(schema.supplyItems).where(eq(schema.supplyItems.id, id));
    assert.ok(row);
    return row;
  }

  async function oil(productId: string) {
    const [row] = await db.select({
      remaining: sql<number>`sum(${schema.oilLots.remainingQuantityMl})::int`,
      reserved: sql<number>`sum(${schema.oilLots.reservedQuantityMl})::int`,
    }).from(schema.oilLots).where(eq(schema.oilLots.productId, productId));
    assert.ok(row);
    return row;
  }

  async function finished(variantId: string) {
    const [row] = await db.select({
      onHand: schema.productVariants.quantityOnHand,
      reserved: schema.productVariants.qtyReserved,
    }).from(schema.productVariants).where(eq(schema.productVariants.id, variantId));
    assert.ok(row);
    return row;
  }

  async function available(variantId: string): Promise<number> {
    const [row] = await db.select({
      available: reservations.availableToOrder(schema.productVariants.id),
    }).from(schema.productVariants).where(eq(schema.productVariants.id, variantId));
    return Number(row?.available);
  }

  it("holds and sells bottles made at the series' own oil share", async () => {
    const series = await seedSeries({ percent: 35, bottles: 20, boxes: 20 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 1_000 });
    const base = await supply(baseId);
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 3 }]);

    // 3 x 50 ml at 35% = 52.5, rounded up to 53 ml of oil and 97 ml of base.
    const first = await checkout.reserve();
    const replay = await checkout.reserve();
    assert.equal(first.idempotent, false);
    assert.equal(replay.idempotent, true);
    assert.deepEqual(replay.reservations.map((row) => row.id), first.reservations.map((row) => row.id));
    assert.deepEqual(await finished(item.variantId), { onHand: 0, reserved: 0 });
    assert.deepEqual(await oil(item.productId), { remaining: 1_000, reserved: 53 });
    assert.deepEqual(await supply(series.bottleId), { onHand: 20, reserved: 3 });
    assert.deepEqual(await supply(series.boxId!), { onHand: 20, reserved: 3 });
    assert.deepEqual(await supply(baseId), { onHand: base.onHand, reserved: base.reserved + 97 });

    // The paid order keeps its recipe even if the series is changed meanwhile.
    await db.update(schema.productSeries).set({ oilConcentrationPercent: 80, status: "archived" })
      .where(eq(schema.productSeries.id, series.seriesId));
    assert.deepEqual(await checkout.settle(), { consumedCount: 1, idempotent: false });
    assert.deepEqual(await checkout.settle(), { consumedCount: 0, idempotent: true });
    assert.deepEqual(await finished(item.variantId), { onHand: 0, reserved: 0 });
    assert.deepEqual(await oil(item.productId), { remaining: 947, reserved: 0 });
    assert.deepEqual(await supply(series.bottleId), { onHand: 17, reserved: 0 });
    assert.deepEqual(await supply(series.boxId!), { onHand: 17, reserved: 0 });
    assert.deepEqual(await supply(baseId), { onHand: base.onHand - 97, reserved: base.reserved });

    const movements = await db.select({
      type: schema.stockMovements.type,
      delta: schema.stockMovements.quantityDelta,
      after: schema.stockMovements.quantityAfter,
      refType: schema.stockMovements.refType,
      cost: schema.stockMovements.unitCostCents,
    }).from(schema.stockMovements).where(eq(schema.stockMovements.refId, checkout.orderId))
      .orderBy(schema.stockMovements.type);
    assert.deepEqual(movements, [
      { type: "receive", delta: 3, after: 3, refType: "fill", cost: null },
      { type: "sale", delta: -3, after: 0, refType: "commerce_order", cost: 30_000 },
    ]);
    const supplies = await db.select({
      supplyId: schema.supplyMovements.supplyId,
      type: schema.supplyMovements.type,
      delta: schema.supplyMovements.quantityDelta,
    }).from(schema.supplyMovements)
      .where(like(schema.supplyMovements.idempotencyKey, `supply:commerce-order:${checkout.orderId}:%`));
    assert.deepEqual(
      new Map(supplies.map((row) => [row.supplyId, [row.type, row.delta]])),
      new Map([
        [series.bottleId, ["sale", -3]],
        [series.boxId!, ["sale", -3]],
        [baseId, ["sale", -97]],
      ]),
    );
  });

  it("uses finished bottles first and makes only the rest", async () => {
    const series = await seedSeries({ percent: 40, bottles: 5 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 2, oilMl: 100 });
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 5 }]);
    await checkout.reserve();
    assert.deepEqual(await finished(item.variantId), { onHand: 2, reserved: 2 });
    assert.deepEqual(await oil(item.productId), { remaining: 100, reserved: 60 });
    assert.deepEqual(await supply(series.bottleId), { onHand: 5, reserved: 3 });
    await checkout.settle();
    assert.deepEqual(await finished(item.variantId), { onHand: 0, reserved: 0 });
    assert.deepEqual(await oil(item.productId), { remaining: 40, reserved: 0 });
    assert.deepEqual(await supply(series.bottleId), { onHand: 2, reserved: 0 });
  });

  it("sells finished bottles without touching oil or supplies", async () => {
    const item = await seedVariant({ seriesId: null, finished: 4, oilMl: 0 });
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 4 }]);
    await checkout.reserve();
    assert.equal((await checkout.reserve()).idempotent, true);
    await checkout.settle();
    assert.deepEqual(await finished(item.variantId), { onHand: 0, reserved: 0 });
    const holds = await db.select().from(schema.supplyReservations)
      .where(eq(schema.supplyReservations.checkoutSessionId, checkout.checkoutSessionId));
    assert.equal(holds.length, 0);
  });

  it("makes a pure oil series without the base mixture", async () => {
    const series = await seedSeries({ percent: 100, bottles: 2 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 100 });
    const base = await supply(baseId);
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 2 }]);
    await checkout.reserve();
    await checkout.settle();
    assert.deepEqual(await oil(item.productId), { remaining: 0, reserved: 0 });
    assert.deepEqual(await supply(baseId), base);
  });

  it("returns every hold when a checkout is released or expires", async () => {
    const series = await seedSeries({ percent: 30, bottles: 9, boxes: 9 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 1, oilMl: 500 });
    const base = await supply(baseId);
    const untouched = async () => {
      assert.deepEqual(await finished(item.variantId), { onHand: 1, reserved: 0 });
      assert.deepEqual(await oil(item.productId), { remaining: 500, reserved: 0 });
      assert.deepEqual(await supply(series.bottleId), { onHand: 9, reserved: 0 });
      assert.deepEqual(await supply(series.boxId!), { onHand: 9, reserved: 0 });
      assert.deepEqual(await supply(baseId), base);
    };
    const cancelled = await seedCheckout([{ variantId: item.variantId, quantity: 4 }]);
    await cancelled.reserve();
    assert.deepEqual(await cancelled.release(), { releasedCount: 1, idempotent: false });
    assert.deepEqual(await cancelled.release(), { releasedCount: 0, idempotent: true });
    await untouched();
    await assert.rejects(() => cancelled.settle());

    const expired = await seedCheckout([{ variantId: item.variantId, quantity: 4 }]);
    await expired.reserve();
    await db.update(schema.checkoutSessions).set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.checkoutSessions.id, expired.checkoutSessionId));
    await reservations.expireAbandonedCheckouts({ now: new Date(), limit: 100 });
    await untouched();
    const holds = await db.select({ status: schema.supplyReservations.status })
      .from(schema.supplyReservations)
      .where(eq(schema.supplyReservations.checkoutSessionId, expired.checkoutSessionId));
    assert.deepEqual([...new Set(holds.map((hold) => hold.status))], ["expired"]);
  });

  it("names which material is short and leaves nothing held", async () => {
    const cases = [
      { code: "INSUFFICIENT_OIL", bottles: 5, boxes: 5, oilMl: 39 },
      { code: "INSUFFICIENT_SUPPLIES", bottles: 1, boxes: 5, oilMl: 100 },
      { code: "INSUFFICIENT_SUPPLIES", bottles: 5, boxes: 1, oilMl: 100 },
    ];
    for (const short of cases) {
      const series = await seedSeries({ percent: 40, bottles: short.bottles, boxes: short.boxes });
      const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: short.oilMl });
      const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 2 }]);
      await assert.rejects(checkout.reserve, hasCode(short.code));
      assert.equal((await supply(series.bottleId)).reserved, 0);
      assert.equal((await oil(item.productId)).reserved, 0);
      assert.equal(await available(item.variantId), 1);
    }

    const series = await seedSeries({ percent: 40, bottles: 5 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 100 });
    const base = await supply(baseId);
    await db.update(schema.supplyItems)
      .set({ quantityOnHand: base.reserved + 59 })
      .where(eq(schema.supplyItems.id, baseId));
    try {
      const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 2 }]);
      await assert.rejects(checkout.reserve, hasCode("INSUFFICIENT_SUPPLIES"));
      assert.equal(await available(item.variantId), 1);
    } finally {
      await db.update(schema.supplyItems).set({ quantityOnHand: base.onHand })
        .where(eq(schema.supplyItems.id, baseId));
    }
  });

  it("counts a bottle shared by two lines once per bottle", async () => {
    const series = await seedSeries({ percent: 40, bottles: 3 });
    const left = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 100 });
    const right = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 100 });
    const lines = (quantity: number) => [
      { variantId: left.variantId, quantity },
      { variantId: right.variantId, quantity: 1 },
    ];
    // Each line fits alone, but together they need four of the three bottles.
    assert.equal(await available(left.variantId), 3);
    const tooMany = await seedCheckout(lines(3));
    await assert.rejects(tooMany.reserve, hasCode("INSUFFICIENT_SUPPLIES"));
    const fits = await seedCheckout(lines(2));
    await fits.reserve();
    assert.deepEqual(await supply(series.bottleId), { onHand: 3, reserved: 3 });
    assert.equal(await available(left.variantId), 0);
    await fits.settle();
    assert.deepEqual(await supply(series.bottleId), { onHand: 0, reserved: 0 });
  });

  it("never sells or counts away materials held for a checkout", async () => {
    const series = await seedSeries({ percent: 40, bottles: 3 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 500 });
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 2 }]);
    await checkout.reserve();

    const capacity = await production.loadVariantCapacity([item.variantId]);
    assert.equal(capacity.get(item.variantId)?.canMake, 1);
    await assert.rejects(
      () => db.transaction((tx) => production.makeBottlesInTransaction(tx, {
        lines: [{ lineId: "one", variantId: item.variantId, quantity: 2 }],
        refType: "test",
        refId: randomUUID(),
      })),
      hasCode("INSUFFICIENT_SUPPLIES"),
    );
    await assert.rejects(
      () => production.adjustSupply({
        supplyId: series.bottleId,
        quantityDelta: -2,
        note: "Recount",
        idempotencyKey: randomUUID(),
      }),
      (error: unknown) => hasCode("INSUFFICIENT_SUPPLIES")(error)
        && /2 are held for open website checkouts/.test((error as Error).message),
    );
    await checkout.settle();
    assert.deepEqual(await supply(series.bottleId), { onHand: 1, reserved: 0 });
  });

  it("lets only one of several racing checkouts take the last materials", async () => {
    const series = await seedSeries({ percent: 40, bottles: 3 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 1, oilMl: 500 });
    const checkouts = await Promise.all(Array.from({ length: 4 }, () =>
      seedCheckout([{ variantId: item.variantId, quantity: 2 }])));
    const results = await Promise.allSettled([
      ...checkouts.map((checkout) => checkout.reserve()),
      production.adjustSupply({
        supplyId: series.bottleId,
        quantityDelta: -1,
        note: "Broken",
        idempotencyKey: randomUUID(),
      }),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        assert.ok(hasCode("INSUFFICIENT_SUPPLIES")(result.reason), String(result.reason));
      }
    }
    // One finished bottle plus three empties cover at most two orders of two.
    const held = await db.select({ quantity: schema.stockReservations.quantity })
      .from(schema.stockReservations)
      .where(inArray(
        schema.stockReservations.checkoutSessionId,
        checkouts.map((checkout) => checkout.checkoutSessionId),
      ));
    const bottles = await supply(series.bottleId);
    assert.ok(held.length === 1 || held.length === 2);
    assert.equal(bottles.reserved, held.length * 2 - 1);
    assert.ok(bottles.reserved <= bottles.onHand);
  });

  it("refuses to settle holds that no longer match the order's recipe", async () => {
    const series = await seedSeries({ percent: 40, bottles: 3 });
    const item = await seedVariant({ seriesId: series.seriesId, finished: 0, oilMl: 500 });
    const checkout = await seedCheckout([{ variantId: item.variantId, quantity: 2 }]);
    await checkout.reserve();
    await db.update(schema.supplyReservations).set({ quantity: 1 }).where(and(
      eq(schema.supplyReservations.checkoutSessionId, checkout.checkoutSessionId),
      eq(schema.supplyReservations.supplyId, series.bottleId),
    ));
    await assert.rejects(checkout.settle, /exact active material reservation set/);
    await assert.rejects(checkout.reserve, /different material reservation set/);
  });

  it("shows shoppers the same capacity as Ops, capped at a cart line", async () => {
    for (const percent of [1, 33, 35, 50, 99, 100]) {
      for (const oilMl of [0, 17, 18, 49, 50, 51, 99, 100, 175, 249]) {
        const series = await seedSeries({ percent, bottles: 7 });
        const item = await seedVariant({ seriesId: series.seriesId, finished: 1, oilMl });
        const capacity = await production.loadVariantCapacity([item.variantId]);
        const canMake = capacity.get(item.variantId)?.canMake;
        assert.ok(canMake !== undefined);
        assert.equal(
          await available(item.variantId),
          Math.min(10, 1 + canMake),
          `${percent}% with ${oilMl} ml of oil`,
        );
      }
    }
    const stocked = await seedVariant({ seriesId: null, finished: 40, oilMl: 0 });
    assert.equal(await available(stocked.variantId), 10);
    await db.update(schema.products).set({ status: "archived" })
      .where(eq(schema.products.id, stocked.productId));
    assert.equal(await available(stocked.variantId), 0);
    assert.equal(await available(randomUUID()).catch(() => 0) || 0, 0);
  });
});
