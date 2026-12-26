/**
 * Invoice and customer reads against a guarded disposable loopback PostgreSQL
 * database: search, unpaid totals, and what each role may see. Other test files
 * may have filled the same database, so every check looks at its own tagged rows.
 */
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

describe("invoice and customer reads", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let invoiceReads: typeof import("./invoice-reads");
  let customerReads: typeof import("./customer-reads");
  let unpaidBefore: Awaited<ReturnType<typeof invoiceReads.readUnpaidTotals>>;
  const tag = randomUUID().slice(0, 8);
  const digits = String(randomInt(1_000_000, 9_999_999));
  const ashaPhone = `98${digits}0`;
  const ashaEmail = `asha-${tag}@example.invalid`;
  let nextNumber = randomInt(10_000_000, 900_000_000);
  const firstNumber = `INV-2099-${nextNumber}`;
  const people = { asha: "", bilal: "", nobody: "" };

  async function customer(name: string, email: string | null, phone: string | null) {
    const [row] = await api.db
      .insert(api.customers)
      .values({ name, email, phone })
      .returning({ id: api.customers.id });
    return row!.id;
  }

  async function invoice(
    customerId: string,
    status: "draft" | "issued" | "paid" | "void",
    totalCents: number,
    paidCents: number,
    issueDate = "2026-12-20",
    dueDate: string | null = null,
  ) {
    const at = new Date(`${issueDate}T06:00:00Z`);
    const [row] = await api.db
      .insert(api.invoices)
      .values({
        customerId,
        status,
        number: status === "draft" ? null : `INV-2099-${nextNumber++}`,
        issueDate: status === "draft" ? null : issueDate,
        issuedAt: status === "draft" ? null : at,
        paidAt: status === "paid" ? at : null,
        voidedAt: status === "void" ? at : null,
        dueDate,
        subtotalCents: totalCents,
        totalCents,
        amountPaidCents: paidCents,
      })
      .returning({ id: api.invoices.id, number: api.invoices.number });
    return row!;
  }

  async function websiteOrder(guestEmail: string, phone: string) {
    const suffix = randomUUID();
    const expiresAt = new Date(Date.now() + 3_600_000);
    const [cart] = await api.db
      .insert(api.commerceCarts)
      .values({ tokenDigest: `cart-${suffix}`, status: "converted", expiresAt })
      .returning({ id: api.commerceCarts.id });
    const [checkout] = await api.db
      .insert(api.checkoutSessions)
      .values({
        cartId: cart!.id, tokenDigest: `checkout-${suffix}`, requestId: randomUUID(),
        payloadDigest: `payload-${suffix}`, status: "completed", expiresAt, completedAt: new Date(),
      })
      .returning({ id: api.checkoutSessions.id });
    const orderNumber = `PA-ORD-${suffix.slice(0, 13).toUpperCase()}`;
    await api.db.insert(api.commerceOrders).values({
      orderNumber, accessTokenDigest: `access-${suffix}`, checkoutSessionId: checkout!.id,
      guestEmail, status: "confirmed", paymentState: "paid",
      subtotalAmountMinor: 777, totalAmountMinor: 777,
      shippingAddressSnapshot: { phone },
    });
    return orderNumber;
  }

  before(async () => {
    api = (await import("./test-database")).database;
    invoiceReads = await import("./invoice-reads");
    customerReads = await import("./customer-reads");
    unpaidBefore = await invoiceReads.readUnpaidTotals();
    people.asha = await customer(
      `Asha 100% Oud ${tag}`,
      ` ${ashaEmail.toUpperCase()} `,
      `${ashaPhone.slice(0, 5)} ${ashaPhone.slice(5)}`,
    );
    people.bilal = await customer(`Bilal ${tag}`, null, null);
    people.nobody = await customer(`Nobody ${tag}`, null, null);
    await invoice(people.asha, "issued", 1_000, 400, "2026-12-20");
    await invoice(people.asha, "issued", 5_000, 0, "2026-12-01", "2026-12-22");
    await invoice(people.asha, "paid", 2_000, 2_000);
    await invoice(people.bilal, "issued", 300, 0, "2026-12-10");
    await invoice(people.bilal, "void", 9_000, 0);
    await invoice(people.bilal, "draft", 8_000, 0);
  });

  after(async () => {
    await api.pool.end().catch(() => undefined);
  });

  it("totals only what is still owed", async () => {
    const now = await invoiceReads.readUnpaidTotals();
    assert.deepEqual(
      {
        totalCents: now.totalCents - unpaidBefore.totalCents,
        invoiceCount: now.invoiceCount - unpaidBefore.invoiceCount,
        customerCount: now.customerCount - unpaidBefore.customerCount,
      },
      { totalCents: 5_900, invoiceCount: 3, customerCount: 2 },
    );
  });

  it("lists the longest overdue first, by due date or else issue date", async () => {
    const read = (page: number) =>
      invoiceReads.readUnpaidInvoices({ today: "2026-12-23", page });
    const first = await read(1);
    assert.equal(first.total, unpaidBefore.invoiceCount + 3);
    const rows = [...first.items];
    for (let page = 2; page <= first.totalPages; page += 1) rows.push(...(await read(page)).items);
    assert.deepEqual(
      rows.filter((row) => row.customerName.endsWith(tag)).map((row) => [row.dueDate, row.daysLate, row.balanceCents]),
      [["2026-12-10", 13, 300], ["2026-12-20", 3, 600], ["2026-12-22", 1, 5_000]],
    );
  });

  it("filters by status, and searches number and customer as typed", async () => {
    const total = async (opts: Parameters<typeof invoiceReads.readInvoices>[0]) =>
      (await invoiceReads.readInvoices(opts)).total;
    assert.equal(await total({ search: tag }), 6);
    assert.equal(await total({ search: tag, filter: "unpaid" }), 3);
    assert.equal(await total({ search: tag, filter: "cancelled" }), 1);
    assert.equal(await total({ search: tag, filter: "paid" }), 1);
    assert.equal(await total({ search: tag, filter: "draft" }), 1);
    assert.equal(await total({ search: `bilal ${tag}` }), 3);
    assert.equal(await total({ search: firstNumber }), 1);
    assert.equal(await total({ search: `100% Oud ${tag}` }), 3);
    assert.equal(await total({ search: `Bilal%${tag}` }), 0, "% is plain text");
    assert.equal(await total({ search: `Bilal_${tag}` }), 0, "_ is plain text");
    assert.equal(await total({ customerId: people.asha }), 3);
  });

  it("bounds each page and never repeats a row", async () => {
    const pages = await Promise.all(
      [1, 2, 3].map((page) => invoiceReads.readInvoices({ search: tag, page, pageSize: 2 })),
    );
    const ids = pages.flatMap((page) => page.items.map((row) => row.id));
    assert.deepEqual(pages.map((page) => page.items.length), [2, 2, 2]);
    assert.equal(new Set(ids).size, 6);
  });

  it("names a bottle on the invoice when no words are typed", async () => {
    const [product] = await api.db
      .insert(api.products)
      .values({ name: `Oud ${tag}`, slug: `oud-${tag}` })
      .returning({ id: api.products.id });
    const [variant] = await api.db
      .insert(api.productVariants)
      .values({ productId: product!.id, sku: `OUD-${tag}`, sizeMl: 50, costCents: 100, retailCents: 500 })
      .returning({ id: api.productVariants.id });
    const draft = await invoice(people.nobody, "draft", 0, 0);
    const line = { invoiceId: draft.id, description: "", quantity: 1, unitPriceCents: 500 };
    const { lineId } = await api.addInvoiceLine({ ...line, variantId: variant!.id });
    const [saved] = await api.db
      .select({ description: api.invoiceLines.description })
      .from(api.invoiceLines)
      .where(eq(api.invoiceLines.id, lineId));
    assert.match(saved!.description, new RegExp(`^Oud ${tag} · 50 ml`));
    await assert.rejects(api.addInvoiceLine(line));
  });

  it("gives staff no money totals from the query itself", async () => {
    const overview = (canSeeMoney: boolean) =>
      customerReads.readCustomerOverview(people.asha, { canSeeMoney });
    const [owner, staff] = await Promise.all([overview(true), overview(false)]);
    assert.equal(owner.lifetimeValueCents, 8_000);
    assert.equal(owner.openBalanceCents, 5_600);
    assert.equal(staff.invoiceCount, 3);
    assert.ok(staff.lastPurchaseAt instanceof Date);
    assert.deepEqual(
      [staff.lifetimeValueCents, staff.amountPaidCents, staff.openBalanceCents],
      [null, null, null],
    );

    const list = async (canSeeMoney: boolean) =>
      new Map(
        (await customerReads.readCustomers({ search: tag, canSeeMoney })).items.map((row) => [row.id, row]),
      );
    const [ownerList, staffList] = await Promise.all([list(true), list(false)]);
    assert.equal(ownerList.get(people.asha)?.owedCents, 5_600);
    assert.equal(ownerList.get(people.nobody)?.owedCents, 0);
    assert.equal(ownerList.get(people.bilal)?.invoiceCount, 1, "drafts and cancelled do not count");
    for (const row of staffList.values()) assert.equal(row.owedCents, null);
  });

  it("finds possible website orders without amounts or payment state", async () => {
    const byEmail = await websiteOrder(ashaEmail, "+919000000001");
    const byPhone = await websiteOrder("someone.else@example.invalid", `+91${ashaPhone}`);
    await websiteOrder(`someone.${ashaEmail}`, "+919000000002");
    await websiteOrder("someone.else@example.invalid", `+9198${digits}1`);

    const matches = await customerReads.readPossibleWebsiteOrders(people.asha);
    assert.deepEqual(matches.map((row) => row.orderNumber).sort(), [byEmail, byPhone].sort());
    for (const match of matches) {
      assert.deepEqual(
        Object.keys(match).sort(),
        ["orderNumber", "placedAt", "shipmentStatus", "status"],
      );
    }
    assert.deepEqual(await customerReads.readPossibleWebsiteOrders(people.nobody), []);
    assert.deepEqual(await customerReads.readPossibleWebsiteOrders(randomUUID()), []);
  });

  it("stops at ten possible orders", async () => {
    for (let index = 0; index < 11; index += 1) await websiteOrder("someone.else@example.invalid", `+91${ashaPhone}`);
    assert.equal((await customerReads.readPossibleWebsiteOrders(people.asha)).length, 10);
  });
});
