/** The launch check's queries, run as the storefront runs them, on a guarded disposable database. */
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db, eq, pool, shippingServiceability } from "@perfume-aura/db";
import { loadLaunchReadiness } from "./launch-readiness";

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);

const pin = "507901";

after(async () => {
  await db.delete(shippingServiceability).where(eq(shippingServiceability.postalCode, pin));
  await pool.end();
});

it("counts deliverable PIN codes and stays closed with nothing configured", async () => {
  const earlier = await loadLaunchReadiness({});
  await db.insert(shippingServiceability).values({
    postalCode: pin, stateCode: "TS", courier: "shiprocket", deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 4, active: true,
  });
  const report = await loadLaunchReadiness({});
  assert.equal(report.deliverablePinCount, earlier.deliverablePinCount + 1);
  assert.equal(report.checks.find((item) => item.name === "Delivery PIN codes")?.isReady, true);
  assert.equal(report.isReadyToOpen, false);
  assert.equal(report.isOpen, false);
  assert.ok(Object.values(report.switches).every((isOn) => !isOn));
});
