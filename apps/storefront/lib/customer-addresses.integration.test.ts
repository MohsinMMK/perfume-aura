/** The customer address book, against a guarded disposable loopback PostgreSQL database. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  db,
  eq,
  inArray,
  pool,
  shippingServiceability,
  storefrontCustomerAddresses,
  storefrontCustomerProfile,
  storefrontUser,
} from "@perfume-aura/db";
import {
  AddressBookFullError,
  createCustomerAddress,
  deleteCustomerAddress,
  getCustomerAddress,
  listCustomerAddresses,
  saveCheckoutAddress,
  updateCustomerAddress,
} from "./customer-addresses";
import type { DeliveryAddress } from "./delivery-address";

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

const users: string[] = [];

async function customer(): Promise<string> {
  const id = `address-test-${randomUUID()}`;
  await db.insert(storefrontUser).values({ id, name: "Address test", email: `${id}@example.invalid`, emailVerified: true });
  users.push(id);
  return id;
}

const address = {
  addressType: "home",
  recipientName: "A Customer",
  phone: "+919876543210",
  alternatePhone: null,
  addressLine1: "Flat 4, Rose Residency",
  addressLine2: "Kondapur",
  landmark: null,
  city: "Hyderabad",
  stateCode: "TS",
  postalCode: "500084",
} as const satisfies DeliveryAddress;

const profile = {
  recipientName: "A Customer",
  phone: "+919876543210",
  addressLine1: "10 Old Road",
  addressLine2: "Kondapur",
  city: "Hyderabad",
  state: "Telangana",
  postalCode: "500084",
  country: "IN",
} as const;

async function profileExists(userId: string): Promise<boolean> {
  const rows = await db.select({ userId: storefrontCustomerProfile.userId }).from(storefrontCustomerProfile)
    .where(eq(storefrontCustomerProfile.userId, userId));
  return rows.length === 1;
}

after(async () => {
  if (users.length) await db.delete(storefrontUser).where(inArray(storefrontUser.id, users));
  await pool.end();
});

describe("customer address book", () => {
  it("makes the first address the default and moves the default on request", async () => {
    const userId = await customer();
    const first = await createCustomerAddress(userId, address);
    const second = await createCustomerAddress(userId, { ...address, addressLine1: "Office 2, Tech Park", stateCode: "KA" });
    assert.deepEqual([first.isDefault, second.isDefault, second.stateCode], [true, false, "TS"]);

    assert.equal((await updateCustomerAddress(userId, second.id, { ...address, isDefault: true }))?.isDefault, true);
    const moved = await listCustomerAddresses(userId);
    assert.deepEqual(moved.map((saved) => [saved.id, saved.isDefault]), [[second.id, true], [first.id, false]]);

    // The default cannot be switched off, only moved.
    assert.equal((await updateCustomerAddress(userId, second.id, { ...address, isDefault: false }))?.isDefault, true);
    assert.equal(await deleteCustomerAddress(userId, second.id), true);
    assert.deepEqual((await listCustomerAddresses(userId)).map((saved) => [saved.id, saved.isDefault]), [[first.id, true]]);
    assert.equal(await deleteCustomerAddress(userId, second.id), false);
  });

  it("never reads, changes or deletes another customer's address", async () => {
    const [owner, stranger] = [await customer(), await customer()];
    const saved = await createCustomerAddress(owner, address);
    assert.equal(await getCustomerAddress(stranger, saved.id), null);
    assert.equal(await updateCustomerAddress(stranger, saved.id, { ...address, city: "Elsewhere" }), null);
    assert.equal(await deleteCustomerAddress(stranger, saved.id), false);
    assert.deepEqual(await getCustomerAddress(owner, saved.id), saved);
  });

  it("holds ten addresses even when they are added at once, with one default", async () => {
    const userId = await customer();
    const results = await Promise.allSettled(Array.from({ length: 12 }, (_, index) =>
      createCustomerAddress(userId, { ...address, addressLine1: `House ${index}, Rose Lane`, isDefault: true })));
    const refused = results.filter((result) => result.status === "rejected");
    assert.equal(refused.length, 2);
    for (const result of refused) assert.ok(result.reason instanceof AddressBookFullError);
    const saved = await listCustomerAddresses(userId);
    assert.equal(saved.length, 10);
    assert.equal(saved.filter((entry) => entry.isDefault).length, 1);

    // A full address book must not stop an order.
    await db.transaction((transaction) => saveCheckoutAddress(transaction, userId, { ...address, city: "Warangal" }));
    assert.equal((await listCustomerAddresses(userId)).length, 10);
  });

  it("saves an address typed at checkout once", async () => {
    const userId = await customer();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await db.transaction((transaction) => saveCheckoutAddress(transaction, userId, address));
    }
    const saved = await listCustomerAddresses(userId);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]?.isDefault, true);
  });

  it("keeps an out-of-state address's state until its PIN changes", async () => {
    const userId = await customer();
    const [row] = await db.insert(storefrontCustomerAddresses)
      .values({ ...address, userId, stateCode: "KA", postalCode: "560001", isDefault: true })
      .returning({ id: storefrontCustomerAddresses.id });
    assert.ok(row);
    const samePin = await updateCustomerAddress(userId, row.id, { ...address, postalCode: "560001", phone: "9876543212" });
    assert.deepEqual([samePin?.stateCode, samePin?.phone], ["KA", "+919876543212"]);
    assert.equal((await updateCustomerAddress(userId, row.id, address))?.stateCode, "TS");
  });
});

describe("customer address PIN check", () => {
  const servedPin = "509903"; // Not used by any other integration file.
  const release = ["STOREFRONT_PUBLIC_RELEASE", "STOREFRONT_CHECKOUT_RELEASE_APPROVED"] as const;
  const previous = release.map((name) => process.env[name]);

  before(async () => {
    for (const name of release) process.env[name] = "true";
    await db.insert(shippingServiceability).values({
      postalCode: servedPin, stateCode: "TS", active: true, courier: "manual",
      deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 2,
    }).onConflictDoNothing();
  });
  after(async () => {
    release.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
    await db.delete(shippingServiceability).where(eq(shippingServiceability.postalCode, servedPin));
  });

  it("refuses a new PIN outside the delivery area but still edits an address that has one", async () => {
    const userId = await customer();
    const outside = { name: "ZodError", message: /Use a PIN code in our delivery area/ };
    await assert.rejects(createCustomerAddress(userId, { ...address, postalCode: "400001" }), outside);
    const saved = await createCustomerAddress(userId, { ...address, postalCode: servedPin });
    await assert.rejects(updateCustomerAddress(userId, saved.id, { ...address, postalCode: "400001" }), outside);
    assert.deepEqual(await getCustomerAddress(userId, saved.id), saved);

    await db.update(shippingServiceability).set({ active: false }).where(eq(shippingServiceability.postalCode, servedPin));
    const edited = await updateCustomerAddress(userId, saved.id, { ...address, postalCode: servedPin, city: "Narayanpet" });
    assert.equal(edited?.city, "Narayanpet");
  });
});

describe("single delivery profile move", () => {
  it("moves a profile saved after the migration into an empty address book", async () => {
    const userId = await customer();
    await db.insert(storefrontCustomerProfile).values({ ...profile, userId, state: "TG" });
    // Two pages opened at once still move it once.
    await Promise.all([listCustomerAddresses(userId), listCustomerAddresses(userId)]);
    const saved = await listCustomerAddresses(userId);
    assert.deepEqual(saved.map((entry) => [entry.addressLine1, entry.stateCode, entry.isDefault]), [["10 Old Road", "TS", true]]);
    assert.equal(await profileExists(userId), false);
  });

  it("keeps the newer of the profile and the copy migration 0021 made", async () => {
    const copiedAt = new Date("2026-12-01T00:00:00.000Z");
    for (const [profileAt, expected] of [
      [copiedAt, "Flat 4, Rose Residency"],
      [new Date("2026-12-10T00:00:00.000Z"), "10 Old Road"],
    ] as const) {
      const userId = await customer();
      await db.insert(storefrontCustomerAddresses).values({ ...address, userId, isDefault: true, updatedAt: copiedAt });
      await db.insert(storefrontCustomerProfile).values({ ...profile, userId, updatedAt: profileAt });
      const saved = await listCustomerAddresses(userId);
      assert.deepEqual(saved.map((entry) => entry.addressLine1), [expected]);
      assert.equal(await profileExists(userId), false);
    }
  });

  it("leaves a profile it cannot use in place until the customer adds an address", async () => {
    const userId = await customer();
    await db.insert(storefrontCustomerProfile).values({ ...profile, userId, addressLine2: null });
    assert.deepEqual(await listCustomerAddresses(userId), []);
    assert.equal(await profileExists(userId), true);
    await createCustomerAddress(userId, address);
    assert.equal(await profileExists(userId), false);
    assert.equal((await listCustomerAddresses(userId)).length, 1);
  });
});
