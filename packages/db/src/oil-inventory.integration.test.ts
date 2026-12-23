/**
 * Oil lot receive/consume against disposable loopback PostgreSQL.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { asc, eq } from "drizzle-orm";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl();
process.env.DATABASE_URL = testDatabaseUrl;

describe("oil inventory integration", () => {
  let db: typeof import("./client").db;
  let pool: typeof import("./client").pool;
  let products: typeof import("./schema/index").products;
  let oilLots: typeof import("./schema/index").oilLots;
  let oilMovements: typeof import("./schema/index").oilMovements;
  let receiveOilLot: typeof import("./oil-inventory").receiveOilLot;
  let consumeOilInTransaction: typeof import("./oil-inventory").consumeOilInTransaction;
  let correctOil: typeof import("./oil-inventory").correctOil;
  let opsAuditEvents: typeof import("./schema/index").opsAuditEvents;
  let oilDemandForVariant: typeof import("./oil-inventory").oilDemandForVariant;
  let OilInventoryError: typeof import("./oil-inventory").OilInventoryError;
  let runDomainTransaction: typeof import("./transactions").runDomainTransaction;

  let productId: string;

  before(async () => {
    ({ db, pool } = await import("./client"));
    ({ products, oilLots, oilMovements, opsAuditEvents } = await import("./schema/index"));
    ({
      receiveOilLot,
      consumeOilInTransaction,
      correctOil,
      oilDemandForVariant,
      OilInventoryError,
    } = await import("./oil-inventory"));
    ({ runDomainTransaction } = await import("./transactions"));

    const suffix = randomUUID();
    const [product] = await db
      .insert(products)
      .values({
        name: `Oil test ${suffix}`,
        slug: `oil-test-${suffix}`,
        status: "active",
      })
      .returning({ id: products.id });
    assert.ok(product);
    productId = product.id;
  });

  after(async () => {
    await pool.end().catch(() => undefined);
  });

  it("receives 1 kg as 1000 ml and deducts 50 ml for a 100 ml sale", async () => {
    const received = await receiveOilLot({
      productId,
      kgBottles: 1,
      idempotencyKey: randomUUID(),
      note: "opening concentrate",
    });
    assert.equal(received.receivedQuantityMl, 1000);
    assert.equal(received.remainingQuantityMl, 1000);

    const consumed = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId, sizeMl: 100, quantity: 1 })],
        refType: "invoice",
        refId: randomUUID(),
        idempotencyPrefix: `oil:test:${randomUUID()}`,
      }),
    );
    assert.equal(consumed.consumedMl, 50);

    const [lot] = await db
      .select({ remaining: oilLots.remainingQuantityMl })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));
    assert.equal(lot?.remaining, 950);
  });

  it("stores oil purchase provenance and rejects a conflicting retry", async () => {
    const key = randomUUID();
    const received = await receiveOilLot({
      productId,
      kgBottles: 2,
      supplierName: "Concentrate Supplier",
      supplierReference: "BILL-204",
      totalCostCents: 84_000,
      receivedDate: "2094-03-05",
      note: "Sealed bottles",
      idempotencyKey: key,
    });
    const [lot] = await db
      .select()
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));
    assert.equal(lot?.supplierName, "Concentrate Supplier");
    assert.equal(lot?.supplierReference, "BILL-204");
    assert.equal(lot?.totalCostCents, 84_000);
    assert.equal(lot?.receivedDate, "2094-03-05");

    await assert.rejects(
      () =>
        receiveOilLot({
          productId,
          kgBottles: 2,
          supplierName: "Different supplier",
          idempotencyKey: key,
        }),
      (error: unknown) =>
        error instanceof OilInventoryError && error.code === "IDEMPOTENCY_CONFLICT",
    );
  });

  it("blocks a sale when oil is insufficient and leaves the lot unchanged", async () => {
    const suffix = randomUUID();
    const [product] = await db
      .insert(products)
      .values({
        name: `Oil short ${suffix}`,
        slug: `oil-short-${suffix}`,
        status: "active",
      })
      .returning({ id: products.id });
    assert.ok(product);
    const received = await receiveOilLot({
      productId: product.id,
      kgBottles: 1,
      idempotencyKey: randomUUID(),
    });
    await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId: product.id, sizeMl: 100, quantity: 19 })],
        refType: "invoice",
        refId: randomUUID(),
        idempotencyPrefix: `oil:test:${randomUUID()}`,
      }),
    );

    const before = await db
      .select({ remaining: oilLots.remainingQuantityMl })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));

    await assert.rejects(
      () =>
        runDomainTransaction((tx) =>
          consumeOilInTransaction(tx, {
            demands: [oilDemandForVariant({ productId: product.id, sizeMl: 100, quantity: 2 })],
            refType: "invoice",
            refId: randomUUID(),
            idempotencyPrefix: `oil:test:${randomUUID()}`,
          }),
        ),
      (error: unknown) =>
        error instanceof OilInventoryError && error.code === "INSUFFICIENT_OIL",
    );

    const after = await db
      .select({ remaining: oilLots.remainingQuantityMl })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));
    assert.equal(after[0]?.remaining, before[0]?.remaining);
  });

  it("does not let owner-side invoices consume storefront-held oil", async () => {
    const suffix = randomUUID();
    const [product] = await db
      .insert(products)
      .values({
        name: `Oil held ${suffix}`,
        slug: `oil-held-${suffix}`,
        status: "active",
      })
      .returning({ id: products.id });
    assert.ok(product);
    const received = await receiveOilLot({
      productId: product.id,
      kgBottles: 1,
      idempotencyKey: randomUUID(),
    });
    await db
      .update(oilLots)
      .set({ reservedQuantityMl: 975 })
      .where(eq(oilLots.id, received.lotId));

    const before = await db
      .select({
        remaining: oilLots.remainingQuantityMl,
        reserved: oilLots.reservedQuantityMl,
      })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));

    await assert.rejects(
      () =>
        runDomainTransaction((tx) =>
          consumeOilInTransaction(tx, {
            demands: [
              oilDemandForVariant({
                productId: product.id,
                sizeMl: 100,
                quantity: 1,
              }),
            ],
            refType: "invoice",
            refId: randomUUID(),
            idempotencyPrefix: `oil:test:${randomUUID()}`,
          }),
        ),
      (error: unknown) =>
        error instanceof OilInventoryError &&
        error.code === "INSUFFICIENT_OIL" &&
        error.message.includes("available 25 ml, needed 50 ml"),
    );

    const afterRejected = await db
      .select({
        remaining: oilLots.remainingQuantityMl,
        reserved: oilLots.reservedQuantityMl,
      })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));
    assert.deepEqual(afterRejected, before);

    const consumed = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [
          oilDemandForVariant({
            productId: product.id,
            sizeMl: 50,
            quantity: 1,
          }),
        ],
        refType: "invoice",
        refId: randomUUID(),
        idempotencyPrefix: `oil:test:${randomUUID()}`,
      }),
    );
    assert.equal(consumed.consumedMl, 25);

    const [afterConsumed] = await db
      .select({
        remaining: oilLots.remainingQuantityMl,
        reserved: oilLots.reservedQuantityMl,
      })
      .from(oilLots)
      .where(eq(oilLots.id, received.lotId));
    assert.deepEqual(afterConsumed, { remaining: 975, reserved: 975 });
  });

  it("replays the same consume key without double-deducting", async () => {
    await receiveOilLot({
      productId,
      kgBottles: 1,
      idempotencyKey: randomUUID(),
    });
    const refId = randomUUID();
    const prefix = `oil:test:${refId}`;
    const first = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId, sizeMl: 30, quantity: 1 })],
        refType: "invoice",
        refId,
        idempotencyPrefix: prefix,
      }),
    );
    const replay = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId, sizeMl: 30, quantity: 1 })],
        refType: "invoice",
        refId,
        idempotencyPrefix: prefix,
      }),
    );
    assert.equal(first.consumedMl, 15);
    assert.equal(replay.idempotent, true);
    assert.equal(replay.consumedMl, 15);

    const movements = await db
      .select({ id: oilMovements.id })
      .from(oilMovements)
      .where(eq(oilMovements.refId, refId));
    assert.equal(movements.length, 1);
  });

  it("replays a drained lot without asking for more oil", async () => {
    const suffix = randomUUID();
    const [product] = await db
      .insert(products)
      .values({
        name: `Oil last ${suffix}`,
        slug: `oil-last-${suffix}`,
        status: "active",
      })
      .returning({ id: products.id });
    assert.ok(product);
    await receiveOilLot({
      productId: product.id,
      kgBottles: 1,
      idempotencyKey: randomUUID(),
    });
    const refId = randomUUID();
    const prefix = `oil:test:${refId}`;
    const first = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId: product.id, sizeMl: 100, quantity: 20 })],
        refType: "invoice",
        refId,
        idempotencyPrefix: prefix,
      }),
    );
    const replay = await runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [oilDemandForVariant({ productId: product.id, sizeMl: 100, quantity: 20 })],
        refType: "invoice",
        refId,
        idempotencyPrefix: prefix,
      }),
    );
    assert.equal(first.consumedMl, 1000);
    assert.equal(replay.idempotent, true);
    assert.equal(replay.consumedMl, 1000);
  });

  // ── Part bottles ──────────────────────────────────────────────────────────

  async function newPerfume(label: string): Promise<string> {
    const suffix = randomUUID();
    const [product] = await db
      .insert(products)
      .values({ name: `${label} ${suffix}`, slug: `oil-${suffix}`, status: "active" })
      .returning({ id: products.id });
    assert.ok(product);
    return product.id;
  }

  /** Lots oldest first, as [received, left, held]. */
  async function shelf(id: string): Promise<number[][]> {
    const lots = await db
      .select()
      .from(oilLots)
      .where(eq(oilLots.productId, id))
      .orderBy(asc(oilLots.createdAt), asc(oilLots.id));
    return lots.map((lot) => [
      lot.receivedQuantityMl,
      lot.remainingQuantityMl,
      lot.reservedQuantityMl,
    ]);
  }

  async function assertLedgerMatches(id: string): Promise<void> {
    const rows = await db
      .select({ delta: oilMovements.quantityDeltaMl })
      .from(oilMovements)
      .where(eq(oilMovements.productId, id));
    const left = (await shelf(id)).reduce((total, lot) => total + lot[1]!, 0);
    assert.equal(rows.reduce((total, row) => total + row.delta, 0), left);
  }

  function sell(id: string, oilMl: number) {
    const refId = randomUUID();
    return runDomainTransaction((tx) =>
      consumeOilInTransaction(tx, {
        demands: [{ productId: id, oilMl }],
        refType: "invoice",
        refId,
        idempotencyPrefix: `oil:test:${refId}`,
      }),
    );
  }

  const failsWith = (code: string, message?: RegExp) => (error: unknown) => {
    assert.ok(error instanceof OilInventoryError, String(error));
    assert.equal(error.code, code);
    if (message) assert.match(error.message, message);
    return true;
  };

  it("adds part bottles, and replays only the same amount", async () => {
    const id = await newPerfume("Part bottles");
    const request = { productId: id, kgBottles: 5, containerMl: 500, idempotencyKey: randomUUID() };
    const received = await receiveOilLot(request);
    assert.equal(received.receivedQuantityMl, 2500);
    const [lot] = await db.select().from(oilLots).where(eq(oilLots.id, received.lotId));
    assert.equal(lot?.remainingQuantityMl, 2500);
    assert.equal(lot?.kgBottles, 3);

    const replay = await receiveOilLot(request);
    assert.deepEqual([replay.lotId, replay.idempotent], [received.lotId, true]);
    await assert.rejects(
      receiveOilLot({ ...request, containerMl: 1000 }),
      failsWith("IDEMPOTENCY_CONFLICT"),
    );
    // Three 1 kg bottles round to the same stored count, but not the same oil.
    await assert.rejects(
      receiveOilLot({ ...request, kgBottles: 3, containerMl: undefined }),
      failsWith("IDEMPOTENCY_CONFLICT"),
    );
    assert.deepEqual(await shelf(id), [[2500, 2500, 0]]);

    const small = await receiveOilLot({ productId: id, kgBottles: 1, containerMl: 50, idempotencyKey: randomUUID() });
    assert.equal(small.remainingQuantityMl, 50);
    await assert.rejects(
      receiveOilLot({ productId: id, kgBottles: 1001, idempotencyKey: randomUUID() }),
      failsWith("INVALID_INPUT", /1,000 litres/),
    );
  });

  // ── Corrections ───────────────────────────────────────────────────────────

  async function perfumeWithLots(label: string, ...sizes: number[]): Promise<string> {
    const id = await newPerfume(label);
    for (const containerMl of sizes) {
      await receiveOilLot({ productId: id, kgBottles: 1, containerMl, idempotencyKey: randomUUID() });
    }
    return id;
  }

  const correction = (
    productId_: string,
    kind: "count" | "spill" | "test",
    amountMl: number,
    recordedMl?: number,
  ) => ({
    actorUserId: null,
    productId: productId_,
    kind,
    amountMl,
    recordedMl,
    idempotencyKey: randomUUID(),
  });

  it("counts down from the oldest purchase, and back up into the newest", async () => {
    const id = await perfumeWithLots("Count", 100, 200, 300);
    const down = await correctOil({ ...correction(id, "count", 250, 600), note: "Shelf check" });
    assert.deepEqual(down, { deltaMl: -350, remainingMl: 250, idempotent: false });
    assert.deepEqual(await shelf(id), [[100, 0, 0], [200, 0, 0], [300, 250, 0]]);

    const up = await correctOil(correction(id, "count", 320, 250));
    assert.deepEqual(up, { deltaMl: 70, remainingMl: 320, idempotent: false });
    assert.deepEqual(await shelf(id), [[100, 0, 0], [200, 20, 0], [300, 300, 0]]);

    const rows = await db.select().from(oilMovements).where(eq(oilMovements.productId, id));
    const adjusted = rows.filter((row) => row.type === "adjust");
    assert.equal(adjusted.length, 5);
    assert.ok(adjusted.every((row) => row.refType === "oil_count"));
    assert.ok(adjusted.some((row) => row.note === "Counted 250 ml, record said 600 ml. Shelf check"));
    await assertLedgerMatches(id);

    const audit = await db.select().from(opsAuditEvents).where(eq(opsAuditEvents.targetId, id));
    assert.equal(audit.length, 2);
    assert.ok(audit.every((row) => row.action === "stock.oil.corrected"));
  });

  it("takes spills and testing off, never below what is held", async () => {
    const id = await perfumeWithLots("Held", 100, 200);
    const lots = await db
      .select({ id: oilLots.id })
      .from(oilLots)
      .where(eq(oilLots.productId, id))
      .orderBy(asc(oilLots.createdAt), asc(oilLots.id));
    await db.update(oilLots).set({ reservedQuantityMl: 80 }).where(eq(oilLots.id, lots[0]!.id));

    const spill = await correctOil(correction(id, "spill", 30));
    assert.deepEqual([spill.deltaMl, spill.remainingMl], [-30, 270]);
    assert.deepEqual(await shelf(id), [[100, 80, 80], [200, 190, 0]]);
    await correctOil(correction(id, "test", 10));

    const before = await shelf(id);
    await assert.rejects(
      correctOil(correction(id, "count", 79, 260)),
      failsWith("INSUFFICIENT_OIL", /80 ml is held for website checkouts, so at most 180 ml/),
    );
    await assert.rejects(correctOil(correction(id, "spill", 181)), failsWith("INSUFFICIENT_OIL"));
    assert.deepEqual(await shelf(id), before);
    await correctOil(correction(id, "count", 80, 260));
    assert.deepEqual(await shelf(id), [[100, 80, 80], [200, 0, 0]]);
    await assertLedgerMatches(id);
  });

  it("refuses a count above what was added, a stale count, and no change", async () => {
    const id = await perfumeWithLots("Refused", 100, 200);
    await sell(id, 50);
    await assert.rejects(
      correctOil(correction(id, "count", 340, 250)),
      failsWith("INVALID_STATE", /Add the extra 40 ml as new oil/),
    );
    await assert.rejects(
      correctOil(correction(id, "count", 240, 300)),
      failsWith("STALE_WRITE", /now 250 ml/),
    );
    await assert.rejects(
      correctOil(correction(id, "count", 250, 250)),
      failsWith("INVALID_INPUT", /Nothing to change/),
    );
    await assert.rejects(correctOil(correction(id, "spill", 0)), failsWith("INVALID_INPUT"));
    await assert.rejects(correctOil(correction(id, "count", 200)), failsWith("INVALID_INPUT"));
    assert.deepEqual(await shelf(id), [[100, 50, 0], [200, 200, 0]]);
  });

  it("saves a correction once, however often it is sent", async () => {
    const id = await perfumeWithLots("Replay", 100, 200);
    const request = correction(id, "count", 150, 300);
    const results = await Promise.all([correctOil(request), correctOil(request)]);
    assert.deepEqual(results.map((row) => row.idempotent).sort(), [false, true]);
    // Still answered after the shelf moved on.
    await sell(id, 50);
    const late = await correctOil(request);
    assert.deepEqual(late, { deltaMl: -150, remainingMl: 100, idempotent: true });

    // The same key with another amount, kind, note or perfume is refused.
    const other = await perfumeWithLots("Replay other", 300);
    for (const changed of [
      { amountMl: 140 },
      { kind: "spill" as const },
      { note: "Different" },
      { productId: other },
    ]) {
      await assert.rejects(
        correctOil({ ...request, ...changed }),
        failsWith("IDEMPOTENCY_CONFLICT"),
      );
    }
    await assertLedgerMatches(id);
  });

  it("keeps the ledger right when a count meets a sale", async () => {
    for (let round = 0; round < 8; round += 1) {
      const id = await perfumeWithLots("Race", 100, 200);
      const count = correctOil(correction(id, "count", 180, 300));
      const sale = sell(id, 60);
      const [counted, sold] = await Promise.allSettled([count, sale]);
      assert.equal(sold.status, "fulfilled");
      const left = (await shelf(id)).reduce((total, lot) => total + lot[1]!, 0);
      if (counted.status === "fulfilled") {
        assert.equal(left, 120);
      } else {
        failsWith("STALE_WRITE")(counted.reason);
        assert.equal(left, 240);
      }
      await assertLedgerMatches(id);
    }
  });
});
