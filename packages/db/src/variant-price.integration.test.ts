/**
 * One price per size: every writer keeps the shop price and the website price
 * equal. Runs only against a guarded disposable loopback database.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl();

describe("one price per size", { concurrency: false }, () => {
  let api: typeof import("./index");
  const actorUserId = `price-owner-${randomUUID()}`;

  before(async () => {
    api = await import("./index");
    await api.seedMainLocation();
    await api.db.insert(api.user).values({
      id: actorUserId,
      name: "Price owner",
      email: `${actorUserId}@example.invalid`,
    });
  });
  after(async () => {
    await api.pool.end();
  });

  async function read(variantId: string) {
    const [row] = await api.db
      .select({
        retailCents: api.productVariants.retailCents,
        version: api.productVariants.version,
        price: api.variantPrices,
      })
      .from(api.productVariants)
      .leftJoin(api.variantPrices, eq(api.variantPrices.variantId, api.productVariants.id))
      .where(eq(api.productVariants.id, variantId));
    assert.ok(row?.price, "every size has a price row");
    return { ...row, price: row.price };
  }

  /** Asserts both columns hold `paise` and the price is approved unless it is 0. */
  async function assertPrice(variantId: string, paise: number, active: boolean) {
    const row = await read(variantId);
    assert.deepEqual(
      {
        shop: row.retailCents,
        website: row.price.amountMinor,
        currency: row.price.currency,
        active: row.price.active,
        approved: row.price.approvedAt !== null && Boolean(row.price.approvalReference?.trim()),
      },
      { shop: paise, website: paise, currency: "INR", active, approved: paise > 0 },
    );
    return row;
  }

  const audits = (variantId: string) =>
    api.db
      .select({
        action: api.opsAuditEvents.action,
        actorUserId: api.opsAuditEvents.actorUserId,
        metadata: api.opsAuditEvents.metadata,
      })
      .from(api.opsAuditEvents)
      .where(eq(api.opsAuditEvents.targetId, variantId))
      .orderBy(api.opsAuditEvents.occurredAt);

  async function createSize(retailCents = 48_000) {
    const suffix = randomUUID();
    const sku = `PRICE-${suffix}`;
    const { productId, variantId } = await api.createProductWithInitialVariant({
      actorUserId,
      name: `Price ${suffix}`,
      slug: `price-${suffix}`,
      initialVariant: { sku, sizeMl: 50, costCents: 10_000, retailCents, reorderLevel: 0 },
    });
    assert.ok(variantId);
    const target = { actorUserId, productId, variantId };
    return {
      ...target,
      sku,
      /** The Commerce > Catalog price form. */
      savePrice: (expectedVersion: number, paise: number, active: boolean) =>
        api.updateVariantPrice({ ...target, expectedVersion, retailCents: paise, active }),
      /** The product page "Edit variant" form. */
      saveVariant: (expectedVersion: number, paise: number, costCents = 10_000) =>
        api.updateProductVariant({
          ...target, expectedVersion, sku, sizeMl: 50, costCents, retailCents: paise, reorderLevel: 0,
        }),
    };
  }

  const isError = (code: string) => (error: unknown) =>
    error instanceof api.DomainError && error.code === code;

  it("saves the same approved price in both places from every writer, and starts off sale", async () => {
    const size = await createSize();
    await assertPrice(size.variantId, 48_000, false);

    const added = await api.createProductVariant(size.productId, {
      actorUserId, sku: `${size.sku}-100`, sizeMl: 100, costCents: 0, retailCents: 90_000, reorderLevel: 0,
    });
    await assertPrice(added.variantId, 90_000, false);

    const suffix = randomUUID();
    const { seriesId } = await api.createProductSeries({
      name: `Price series ${suffix}`, slug: `price-series-${suffix}`, oilConcentrationPercent: 50, oilReorderLevelMl: 0,
    });
    const series = await api.createSeriesProduct({
      actorUserId, name: `Series ${suffix}`, slug: `series-${suffix}`, seriesId,
      variants: [
        { sizeMl: 30, sku: `S30-${suffix}`, retailCents: 30_000, costCents: 0, reorderLevel: 0 },
        { sizeMl: 50, sku: `S50-${suffix}`, retailCents: 0, costCents: 0, reorderLevel: 0 },
      ],
    });
    const [first, second] = series.variantIds;
    assert.ok(first && second);
    await assertPrice(first, 30_000, false);
    await assertPrice(second, 0, false);

    await size.saveVariant(0, 50_000);
    await assertPrice(size.variantId, 50_000, false);
    assert.deepEqual(await size.savePrice(1, 52_000, true), { version: 2 });
    await assertPrice(size.variantId, 52_000, true);
  });

  it("refuses an invoice line for a size nobody has priced", async () => {
    const size = await createSize(0);
    const customerId = await api.createCustomer({ name: `Unpriced ${randomUUID()}` });
    const { invoiceId } = await api.createInvoiceDraft({ customerId });
    const addLine = (unitPriceCents: number) =>
      api.addInvoiceLine({ invoiceId, variantId: size.variantId, description: "", quantity: 1, unitPriceCents });

    await assert.rejects(() => addLine(0), (error: unknown) =>
      isError("INVALID_INPUT")(error) && /has no price yet/u.test((error as Error).message));
    await addLine(45_000);
  });

  it("keeps a size on sale when its price changes, and approves again only then", async () => {
    const size = await createSize();
    await size.savePrice(0, 48_000, true);
    const approvedAt = new Date("2026-01-01T00:00:00.000Z");
    await api.db
      .update(api.variantPrices)
      .set({ approvedAt, approvalReference: "COM-ADR-036" })
      .where(eq(api.variantPrices.variantId, size.variantId));

    await size.saveVariant(1, 48_000, 12_000);
    await size.savePrice(2, 48_000, false);
    await size.savePrice(3, 48_000, true);
    const kept = await assertPrice(size.variantId, 48_000, true);
    assert.deepEqual(
      [kept.price.approvedAt, kept.price.approvalReference],
      [approvedAt, "COM-ADR-036"],
      "the same price keeps its approval",
    );

    await size.saveVariant(4, 50_000, 12_000);
    const changed = await assertPrice(size.variantId, 50_000, true);
    assert.ok(changed.price.approvedAt && changed.price.approvedAt > approvedAt);
    assert.notEqual(changed.price.approvalReference, "COM-ADR-036");
  });

  it("allows a ₹0 price only off sale", async () => {
    const size = await createSize(0);
    await assertPrice(size.variantId, 0, false);
    await assert.rejects(size.savePrice(0, 0, true), isError("INVALID_INPUT"));
    await size.savePrice(0, 48_000, true);
    await assert.rejects(size.savePrice(1, 0, true), isError("INVALID_INPUT"));
    await assert.rejects(size.saveVariant(1, 0), isError("INVALID_INPUT"));
    assert.equal((await assertPrice(size.variantId, 48_000, true)).version, 1);
    await size.savePrice(1, 0, false);
    await assertPrice(size.variantId, 0, false);
  });

  it("refuses a price that is not a whole, storable amount of paise", async () => {
    const size = await createSize();
    for (const paise of [-1, 10.5, Number.NaN, 2_147_483_648]) {
      await assert.rejects(size.savePrice(0, paise, false), isError("INVALID_INPUT"), String(paise));
    }
    await assertPrice(size.variantId, 48_000, false);
  });

  it("lets neither form overwrite a newer price saved in the other", async () => {
    const size = await createSize();
    await size.savePrice(0, 50_000, true);
    await assert.rejects(size.saveVariant(0, 48_000), isError("STALE_WRITE"));
    await assertPrice(size.variantId, 50_000, true);

    await size.saveVariant(1, 52_000);
    await assert.rejects(size.savePrice(1, 50_000, false), isError("STALE_WRITE"));
    await assertPrice(size.variantId, 52_000, true);

    const together = await Promise.allSettled([size.savePrice(2, 60_000, true), size.saveVariant(2, 70_000)]);
    assert.deepEqual(together.map((result) => result.status).toSorted(), ["fulfilled", "rejected"]);
    const winner = together[0]?.status === "fulfilled" ? 60_000 : 70_000;
    assert.equal((await assertPrice(size.variantId, winner, true)).version, 3);
  });

  it("refuses a size of another product", async () => {
    const [size, other] = await Promise.all([createSize(), createSize()]);
    await assert.rejects(
      api.updateVariantPrice({
        actorUserId, productId: other.productId, variantId: size.variantId, expectedVersion: 0, retailCents: 1, active: false,
      }),
      isError("NOT_FOUND"),
    );
    await assertPrice(size.variantId, 48_000, false);
  });

  it("records who changed the price or put the size on sale, with old and new values", async () => {
    const size = await createSize();
    await size.savePrice(0, 50_000, false);
    await size.savePrice(1, 50_000, true);
    await size.savePrice(2, 50_000, true);
    const shared = {
      product_id: size.productId, sku: size.sku, to_cost_paise: 10_000,
    };
    assert.deepEqual(await audits(size.variantId), [
      {
        action: "catalog.variant.prices_set",
        actorUserId,
        metadata: { ...shared, from_cost_paise: null, from_retail_paise: null, to_retail_paise: 48_000, from_active: null, to_active: false },
      },
      {
        action: "catalog.variant.prices_updated",
        actorUserId,
        metadata: { ...shared, from_cost_paise: 10_000, from_retail_paise: 48_000, to_retail_paise: 50_000, from_active: false, to_active: false },
      },
      {
        action: "catalog.variant.prices_updated",
        actorUserId,
        metadata: { ...shared, from_cost_paise: 10_000, from_retail_paise: 50_000, to_retail_paise: 50_000, from_active: false, to_active: true },
      },
    ]);
  });

  it("changes neither price when the save fails after both were written", async () => {
    const size = await createSize();
    await size.savePrice(0, 48_000, true);
    const before = await read(size.variantId);
    // The audit row is written last; an unknown staff member makes it fail.
    const target = { actorUserId: `missing-${randomUUID()}`, productId: size.productId, variantId: size.variantId, expectedVersion: 1, retailCents: 99_000 };
    await assert.rejects(api.updateVariantPrice({ ...target, active: false }));
    await assert.rejects(api.updateProductVariant({ ...target, sku: size.sku, sizeMl: 50, costCents: 1, reorderLevel: 0 }));
    assert.deepEqual(await read(size.variantId), before);
    assert.equal((await audits(size.variantId)).length, 2);
  });

  it("repairs a size saved before both prices shared one writer", async () => {
    const size = await createSize();
    await api.db.update(api.variantPrices).set({ amountMinor: 45_000, approvedAt: null, approvalReference: null })
      .where(eq(api.variantPrices.variantId, size.variantId));
    await size.saveVariant(0, 48_000);
    await assertPrice(size.variantId, 48_000, false);
    assert.equal((await audits(size.variantId)).at(-1)?.metadata.from_website_paise, 45_000);

    await api.db.delete(api.variantPrices).where(eq(api.variantPrices.variantId, size.variantId));
    await size.saveVariant(1, 48_000);
    await assertPrice(size.variantId, 48_000, false);
  });

  it("uses the new price for new sales and invoices, and leaves earlier ones alone", async () => {
    const size = await createSize();
    await api.db.update(api.productVariants).set({ quantityOnHand: 5 }).where(eq(api.productVariants.id, size.variantId));
    // A year no other suite uses, so document numbers never collide.
    const now = new Date("2088-05-01T12:00:00.000Z");
    const sell = () => api.completeOpsSale({
      customer: { name: "Price customer" },
      lines: [{ variantId: size.variantId, quantity: 1 }],
      idempotencyKey: randomUUID(),
      now,
    });
    const [customer] = await api.db.insert(api.customers).values({ name: "Price customer" }).returning({ id: api.customers.id });
    assert.ok(customer);
    const draft = async () => {
      const { invoiceId } = await api.createInvoiceDraft({ customerId: customer.id, createdBy: actorUserId });
      await api.addInvoiceLine({ invoiceId, variantId: size.variantId, description: "", quantity: 1, unitPriceCents: 0 });
      return invoiceId;
    };
    const total = async (invoiceId: string) => {
      const [invoice] = await api.db.select({ totalCents: api.invoices.totalCents }).from(api.invoices).where(eq(api.invoices.id, invoiceId));
      return invoice?.totalCents;
    };

    const oldSale = await sell();
    const oldDraft = await draft();
    const { version } = await read(size.variantId);
    await size.savePrice(version, 50_000, true);
    const newSale = await sell();
    const newDraft = await draft();

    assert.deepEqual(
      await Promise.all([oldSale.invoiceId, oldDraft, newSale.invoiceId, newDraft].map(total)),
      [48_000, 48_000, 50_000, 50_000],
    );
  });
});
