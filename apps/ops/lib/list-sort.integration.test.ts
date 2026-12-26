/**
 * Every column a list can be ordered by, both ways, against a guarded
 * disposable loopback PostgreSQL database. `perfumes` and `payments` are not
 * covered: their readers need a signed-in session.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";
import type { Sort, SortKey, SortList } from "./table-sort";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

type Value = string | number | Date | null;

describe("sorted lists", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  const tag = randomUUID().slice(0, 8);

  /** Reads the list by each column up and down and checks the values it shows. */
  async function checkColumns<L extends SortList, Row>(
    read: (sort: Sort<L>) => Promise<{ items: Row[] }>,
    columns: Readonly<Record<SortKey<L>, (row: Row) => Value>>,
  ) {
    for (const [key, value] of Object.entries(columns) as [SortKey<L>, (row: Row) => Value][]) {
      for (const sort of [key, `-${key}`] as Sort<L>[]) {
        const shown = (await read(sort)).items.map(value);
        const known = shown.filter((item) => item !== null);
        assert.ok(new Set(known.map(String)).size > 1, `${sort} has values to order`);
        const expected = known.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        if (sort.startsWith("-")) expected.reverse();
        assert.deepEqual(shown, [...expected, ...shown.filter((item) => item === null)], sort);
      }
    }
  }

  before(async () => {
    api = (await import("./test-database")).database;
    await api.seedMainLocation();
    const { seriesId } = await api.createProductSeries({
      name: `Sorted ${tag}`, slug: `sorted-${tag}`, oilConcentrationPercent: 40, oilReorderLevelMl: 10,
    });
    for (const [index, name] of ["b", "c", "a"].entries()) {
      const [product] = await api.db.insert(api.products)
        .values({ name: `${name} ${tag}`, slug: `${name}-${tag}`, seriesId, status: "active" })
        .returning({ id: api.products.id });
      const [variant] = await api.db.insert(api.productVariants)
        .values({ productId: product!.id, sku: `${name}-${tag}`, sizeMl: [50, 100, 30][index]!, retailCents: 48_000, costCents: 9_000, status: "active" })
        .returning({ id: api.productVariants.id });
      const lot = await api.receiveOilLot({
        productId: product!.id, kgBottles: 1, containerMl: [900, 500, 700][index]!, supplierName: "Oil house", idempotencyKey: randomUUID(),
      });
      assert.ok(lot);
      await api.runDomainTransaction((tx) =>
        api.consumeOilInTransaction(tx, {
          demands: [{ productId: product!.id, oilMl: [40, 20, 60][index]! }],
          refType: "invoice", refId: randomUUID(), idempotencyPrefix: `oil:test:${randomUUID()}`,
        }),
      );
      await api.applyMovement({ variantId: variant!.id, type: "receive", quantity: [7, 9, 4][index]!, idempotencyKey: randomUUID() });
      await api.applyMovement({
        variantId: variant!.id, type: "sale", quantity: [1, 3, 2][index]!, refType: "commerce_order", refId: randomUUID(), idempotencyKey: randomUUID(),
      });

      const [customer] = await api.db.insert(api.customers)
        .values({ name: `${name} buyer ${tag}`, city: index === 0 ? null : `${name} town` })
        .returning({ id: api.customers.id });
      if (index === 0) continue;
      for (const part of [1, 2].slice(0, index)) {
        await api.db.insert(api.invoices).values({
          customerId: customer!.id, number: `INV-2026-8${index}0${part}`, status: "issued",
          issueDate: `2026-12-0${index + part}`, dueDate: `2026-12-1${5 - index - part}`,
          issuedAt: new Date(`2026-12-0${index + part}T06:00:00Z`),
          subtotalCents: 1_000 * (index + part), totalCents: 1_000 * (index + part), amountPaidCents: 100 * part,
        });
      }
    }
    // The fourth order is an older one from the first buyer; the fifth was never paid.
    for (const [index, recipientName] of ["m", "k", "z", "old name", "never paid"].entries()) {
      const key = `sort-${tag}-${index}`;
      const expiresAt = new Date(Date.now() + 3_600_000);
      const [cart] = await api.db.insert(api.commerceCarts)
        .values({ tokenDigest: `cart-${key}`, status: "converted", expiresAt })
        .returning({ id: api.commerceCarts.id });
      const [checkout] = await api.db.insert(api.checkoutSessions)
        .values({
          cartId: cart!.id, tokenDigest: `checkout-${key}`, requestId: randomUUID(), payloadDigest: `payload-${key}`,
          status: "completed", expiresAt, completedAt: new Date(),
        })
        .returning({ id: api.checkoutSessions.id });
      await api.db.insert(api.commerceOrders).values({
        orderNumber: `PA-${key}`, accessTokenDigest: `order-${key}`, checkoutSessionId: checkout!.id,
        guestEmail: index === 3 ? ` SORT-${tag}-0@example.test` : `${key}@example.test`,
        status: index === 4 ? "pending" : "confirmed", paymentState: index === 4 ? "unpaid" : "paid",
        subtotalAmountMinor: 1_000 + index, totalAmountMinor: 1_000 + index,
        shippingAddressSnapshot: { recipientName, city: `${tag} town`, phone: `+9198765432${index}0` }, placedAt: new Date(Date.UTC(2026, 11, 3 - index)),
      });
    }
  });

  after(async () => {
    await api.pool.end();
  });

  it("orders bottles", async () => {
    const { readBottles } = await import("./bottles");
    await checkColumns<"bottles", Awaited<ReturnType<typeof readBottles>>["items"][number]>(
      (sort) => readBottles({ q: tag, sort }),
      {
        name: (row) => row.productName,
        size: (row) => row.sizeMl,
        stock: (row) => row.quantityOnHand,
        sold: (row) => row.soldInPeriod,
      },
    );
  });

  it("orders oil", async () => {
    const { readOilPerfumes } = await import("./oil-reads");
    await checkColumns<"oil", Awaited<ReturnType<typeof readOilPerfumes>>["items"][number]>(
      (sort) => readOilPerfumes({ filter: "with", q: tag, sort }),
      { name: (row) => row.productName, left: (row) => row.leftMl, used: (row) => row.usedLast30DaysMl },
    );
  });

  it("orders customers, and never by what they owe for people who may not see it", async () => {
    const { readCustomers } = await import("./customer-reads");
    const read = (sort: Sort<"customers"> | undefined, canSeeMoney = true) =>
      readCustomers({ search: tag, sort, canSeeMoney });
    await checkColumns<"customers", Awaited<ReturnType<typeof readCustomers>>["items"][number]>(read, {
      name: (row) => row.name,
      city: (row) => row.city,
      last: (row) => row.lastBoughtAt,
      invoices: (row) => row.invoiceCount,
      owed: (row) => row.owedCents,
    });
    const names = async (sort?: Sort<"customers">) => (await read(sort, false)).items.map((row) => row.name);
    assert.deepEqual(await names("owed"), await names());
    assert.deepEqual(await names("-owed"), await names());
  });

  it("orders invoices and unpaid invoices", async () => {
    const { readInvoices, readUnpaidInvoices } = await import("./invoice-reads");
    await checkColumns<"invoices", Awaited<ReturnType<typeof readInvoices>>["items"][number]>(
      (sort) => readInvoices({ search: tag, sort }),
      {
        number: (row) => row.number,
        customer: (row) => row.customerName,
        date: (row) => row.issueDate,
        total: (row) => row.totalCents,
        paid: (row) => row.amountPaidCents,
        left: (row) => row.balanceCents,
      },
    );
    await checkColumns<"unpaid", Awaited<ReturnType<typeof readUnpaidInvoices>>["items"][number]>(
      async (sort) => {
        // This list has no search, and other tests leave unpaid invoices behind.
        const { items } = await readUnpaidInvoices({ today: "2026-12-20", sort });
        return { items: items.filter((row) => row.customerName?.includes(tag)) };
      },
      {
        customer: (row) => row.customerName,
        due: (row) => row.dueDate,
        total: (row) => row.totalCents,
        left: (row) => row.balanceCents,
      },
    );
  });

  it("lists each paying website buyer once, under their newest order", async () => {
    const { readWebsiteBuyers } = await import("./website-buyers");
    await checkColumns<"websiteBuyers", Awaited<ReturnType<typeof readWebsiteBuyers>>["items"][number]>(
      (sort) => readWebsiteBuyers({ search: tag, sort }),
      { name: (row) => row.name, last: (row) => row.lastOrderedAt, orders: (row) => row.orderCount },
    );
    const { items, total } = await readWebsiteBuyers({ search: "old name" });
    assert.equal(total, 1);
    assert.deepEqual([items[0]?.name, items[0]?.orderCount, items[0]?.orderNumber], ["m", 2, `PA-sort-${tag}-0`]);
    assert.equal((await readWebsiteBuyers({ search: "987654322" })).total, 1);
    assert.equal((await readWebsiteBuyers({ search: "never paid" })).total, 0);
  });

  it("orders online orders, and never by total for people who may not see payments", async () => {
    const { readCommerceOrders } = await import("./commerce-order-list");
    const read = (sort: Sort<"orders"> | undefined, canManagePayments = true) =>
      readCommerceOrders({ search: tag, sort, page: 1, canManagePayments });
    await checkColumns<"orders", Awaited<ReturnType<typeof readCommerceOrders>>["items"][number]>(read, {
      date: (row) => row.placedAt,
      customer: (row) => row.customerName,
      total: (row) => row.totalAmountMinor,
    });
    const numbers = async (sort?: Sort<"orders">) => (await read(sort, false)).items.map((row) => row.orderNumber);
    assert.deepEqual(await numbers("total"), await numbers());
  });
});
