import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl();

describe("saving a new customer", { concurrency: false }, () => {
  let db: typeof import("./client").db;
  let pool: typeof import("./client").pool;
  let customers: typeof import("./schema/index").customers;
  let api: typeof import("./customer-workflows");

  const newNumber = () => `94${randomInt(10_000_000, 99_999_999)}`;
  const named = (name: string) =>
    db.select().from(customers).where(eq(customers.name, name));
  const matchesOf = async (input: Parameters<typeof api.createCustomer>[0]) => {
    try {
      await api.createCustomer(input);
    } catch (error) {
      assert.ok(error instanceof api.CustomerPhoneTakenError);
      return error.matches.map((match) => match.id);
    }
    return assert.fail("the customer was saved");
  };

  before(async () => {
    ({ db, pool } = await import("./client"));
    ({ customers } = await import("./schema/index"));
    api = await import("./customer-workflows");
  });
  after(async () => {
    await pool.end();
  });

  it("matches the number however either side spelled it", async () => {
    const digits = newNumber();
    const spellings = [
      digits,
      `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
      `0${digits.slice(0, 5)}-${digits.slice(5)}`,
      `0091${digits}`,
      `+91 (0) ${digits}`,
    ];
    for (const saved of spellings) {
      const name = `Saved ${randomUUID()}`;
      const id = await api.createCustomer({ name, phone: saved, allowSharedPhone: true });
      for (const typed of spellings) {
        assert.deepEqual(await matchesOf({ name: "Typed", phone: typed }), [id], `${saved} / ${typed}`);
      }
      await db.delete(customers).where(eq(customers.id, id));
    }
  });

  it("writes nothing when it asks, and saves a separate customer when told to", async () => {
    const phone = newNumber();
    const name = `Shared ${randomUUID()}`;
    const first = await api.createCustomer({ name: "First", phone });
    assert.deepEqual(await matchesOf({ name, phone }), [first]);
    assert.equal((await named(name)).length, 0);

    const second = await api.createCustomer({ name, phone, allowSharedPhone: true });
    assert.notEqual(second, first);
    const [saved] = await named(name);
    assert.equal(saved?.phone, phone);
    assert.deepEqual(await matchesOf({ name: "Third", phone }), [first, second]);
  });

  it("never asks about customers without a phone", async () => {
    const name = `No phone ${randomUUID()}`;
    for (const phone of [undefined, null, "", "  "]) await api.createCustomer({ name, phone });
    const saved = await named(name);
    assert.equal(saved.length, 4);
    assert.ok(saved.every((row) => row.phone === null));
    assert.deepEqual(await api.findCustomersByPhone(""), []);
  });

  it("ignores archived customers and other numbers", async () => {
    const phone = newNumber();
    const id = await api.createCustomer({ name: "Archived", phone });
    await db.update(customers).set({ status: "archived" }).where(eq(customers.id, id));
    assert.deepEqual(await api.findCustomersByPhone(phone), []);
    const active = await api.createCustomer({ name: "Active", phone });
    assert.deepEqual((await api.findCustomersByPhone(phone)).map((row) => row.id), [active]);
    assert.deepEqual(await api.findCustomersByPhone(phone.slice(0, 9)), []);
  });

  it("lists a few matches at most", async () => {
    const phone = newNumber();
    for (let index = 0; index <= api.MAX_PHONE_MATCHES; index += 1) {
      await api.createCustomer({ name: `Family ${index}`, phone, allowSharedPhone: true });
    }
    assert.equal((await matchesOf({ name: "One more", phone })).length, api.MAX_PHONE_MATCHES);
  });

  it("lets only one of two people save the same new number at once", async () => {
    const phone = newNumber();
    const names = [`Till one ${randomUUID()}`, `Till two ${randomUUID()}`];
    const results = await Promise.allSettled(
      names.map((name) => api.createCustomer({ name, phone })),
    );
    assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
    const saved = await db.select().from(customers).where(inArray(customers.name, names));
    assert.equal(saved.length, 1);
  });

  it("asks before an edit takes another customer's number, and only then", async () => {
    const [taken, own] = [newNumber(), newNumber()];
    const other = await api.createCustomer({ name: "Has it", phone: taken });
    const name = `Edited ${randomUUID()}`;
    const id = await api.createCustomer({ name, phone: own, city: "Hyderabad" });
    const saved = async () =>
      (await db.select().from(customers).where(eq(customers.id, id)))[0]!;

    await assert.rejects(
      api.updateCustomer(id, { name, phone: `+91 ${taken}`, city: "Pune" }),
      (error) =>
        error instanceof api.CustomerPhoneTakenError &&
        error.matches.length === 1 &&
        error.matches[0]!.id === other,
    );
    assert.equal((await saved()).phone, own);
    assert.equal((await saved()).city, "Hyderabad");

    await api.updateCustomer(id, { name, phone: taken, allowSharedPhone: true });
    assert.equal((await saved()).phone, taken);
    assert.equal((await saved()).city, null);

    // Sharing was agreed once, so other edits and spellings do not ask again.
    await api.updateCustomer(id, { name, phone: `0${taken}`, city: "Pune" });
    assert.equal((await saved()).city, "Pune");
    await api.updateCustomer(id, { name, phone: "" });
    assert.equal((await saved()).phone, null);
  });

  it("refuses an edit from a form opened before someone else saved", async () => {
    const id = await api.createCustomer({ name: "Two editors" });
    const read = async () =>
      (await db.select().from(customers).where(eq(customers.id, id)))[0]!;
    const opened = (await read()).updatedAt.toISOString();
    await api.updateCustomer(id, { name: "Two editors", city: "Pune", expectedUpdatedAt: opened });
    await assert.rejects(
      api.updateCustomer(id, { name: "Two editors", city: "Delhi", expectedUpdatedAt: opened }),
      /Someone else changed this customer/,
    );
    assert.equal((await read()).city, "Pune");
  });

  it("brings an archived customer back, unless someone else now has the number", async () => {
    const phone = newNumber();
    const archived = async (name: string) => {
      const id = await api.createCustomer({ name, phone });
      await db.update(customers).set({ status: "archived" }).where(eq(customers.id, id));
      return id;
    };
    const statusOf = async (id: string) =>
      (await db.select({ status: customers.status }).from(customers).where(eq(customers.id, id)))[0]?.status;

    const back = await archived("Came back");
    const old = await archived("Older record");
    await api.restoreCustomer(back);
    assert.equal(await statusOf(back), "active");
    await api.restoreCustomer(back);

    await assert.rejects(
      api.restoreCustomer(old),
      (error: unknown) =>
        error instanceof api.CustomerPhoneTakenError && error.matches[0]?.id === back,
    );
    assert.equal(await statusOf(old), "archived");
    await assert.rejects(api.restoreCustomer(randomUUID()), /Customer not found/);
  });

  it("refuses to edit a customer who does not exist", async () => {
    await assert.rejects(
      api.updateCustomer(randomUUID(), { name: "Nobody" }),
      /Customer not found/,
    );
  });
});
