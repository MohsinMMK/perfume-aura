/** Checkout rules on a guarded disposable loopback PostgreSQL database. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";
import type { CommerceSettingsInput } from "./commerce-settings";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const rules: CommerceSettingsInput = {
  flatShippingAmountMinor: 9_900,
  freeShippingThresholdMinor: 200_000,
  taxTreatment: "prices_include_approved_tax",
  taxPolicyApproved: false,
  taxApprovalReference: "",
  catalogLegalApproved: false,
  legalApprovalReference: "",
  supportChannel: "support@perfumeaura.com",
  supportOperationsApproved: false,
  shippingPolicyApproved: false,
  returnsPolicyApproved: false,
  cancellationPolicyApproved: false,
  checkoutEnabled: false,
};

describe("saving the checkout rules", { concurrency: false }, () => {
  let database: typeof import("@perfume-aura/db");
  let settings: typeof import("./commerce-settings");
  const ownerId = `settings-owner-${randomUUID().slice(0, 8)}`;

  before(async () => {
    ({ database } = await import("./test-database"));
    settings = await import("./commerce-settings");
    await database.db.insert(database.user).values({
      id: ownerId, name: "Owner", email: `${ownerId}@example.invalid`, emailVerified: true,
    });
  });
  after(async () => {
    await database.pool.end();
  });

  async function saved() {
    const { commerceSettings, db, eq } = database;
    const [row] = await db.select().from(commerceSettings).where(eq(commerceSettings.id, "primary"));
    return row;
  }
  const version = async () => (await saved())?.updatedAt.toISOString() ?? settings.NO_SAVED_SETTINGS;

  it("refuses a form opened before someone else saved, and keeps their rules", async () => {
    const opened = await version();
    await settings.saveCommerceSettings({ ...rules, flatShippingAmountMinor: 7_500 }, opened, ownerId);
    await assert.rejects(
      settings.saveCommerceSettings({ ...rules, flatShippingAmountMinor: 100 }, opened, ownerId),
      /changed after the page loaded/,
    );
    assert.equal((await saved())?.flatShippingAmountMinor, 7_500);

    await settings.saveCommerceSettings(rules, await version(), ownerId);
    assert.equal((await saved())?.flatShippingAmountMinor, 9_900);
    const { db, eq, opsAuditEvents } = database;
    const audit = await db.select({ action: opsAuditEvents.action }).from(opsAuditEvents)
      .where(eq(opsAuditEvents.actorUserId, ownerId));
    assert.deepEqual(audit.map((row) => row.action), ["commerce.settings.updated", "commerce.settings.updated"]);
  });
});
