/**
 * The serviceability rule checkout and the public PIN check share
 * (COM-ADR-035), against a guarded disposable loopback PostgreSQL database.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { db, inArray, pool, shippingServiceability } from "@perfume-aura/db";
import { findServiceablePin, pinCheckResponse } from "./delivery-serviceability";

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

/** PINs this file owns; nothing else in the suite writes 5069xx or 5309xx. */
const pins = { active: "506901", inactive: "506902", legacy: "506903", otherState: "530901", unknown: "506909" } as const;

async function clear() {
  await db.delete(shippingServiceability).where(inArray(shippingServiceability.postalCode, Object.values(pins)));
}

describe("delivery serviceability lookup", { concurrency: false }, () => {
  before(async () => {
    await clear();
    await db.insert(shippingServiceability).values([
      { postalCode: pins.active, stateCode: "TS", district: "Hanumakonda", courier: "shiprocket", deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 4, active: true },
      { postalCode: pins.inactive, stateCode: "TS", courier: "manual", deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 1, active: false },
      // A row carried over from before 0022: no courier or state, so it stays inactive.
      { postalCode: pins.legacy, deliveryMinBusinessDays: 3, deliveryMaxBusinessDays: 7, active: false },
      // Saved for another state (the database admits every state code); not deliverable.
      { postalCode: pins.otherState, stateCode: "AP", courier: "shiprocket", deliveryMinBusinessDays: 3, deliveryMaxBusinessDays: 5, active: true },
    ]);
  });

  after(async () => {
    await clear();
    await pool.end();
  });

  it("serves an active Telangana PIN with its own day range and courier", async () => {
    assert.deepEqual(await findServiceablePin(db, pins.active), {
      stateCode: "TS",
      district: "Hanumakonda",
      courier: "shiprocket",
      deliveryMinBusinessDays: 2,
      deliveryMaxBusinessDays: 4,
    });
  });

  it("gives the same no for inactive, legacy, other-state, unknown and malformed PINs", async () => {
    for (const postalCode of [pins.inactive, pins.legacy, pins.otherState, pins.unknown, "012345", "50690"]) {
      const pin = await findServiceablePin(db, postalCode);
      assert.equal(pin, null, postalCode);
      assert.deepEqual(pinCheckResponse(pin), { deliverable: false, minDays: null, maxDays: null });
    }
  });

  it("refuses an active row without a courier at the database", async () => {
    await assert.rejects(
      db.insert(shippingServiceability).values({ postalCode: pins.unknown, stateCode: "TS", deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 4, active: true }),
      (error: unknown) => {
        const cause = (error as { cause?: { constraint?: string } }).cause;
        assert.equal(cause?.constraint, "shipping_serviceability_active_check");
        return true;
      },
    );
  });
});
