/**
 * Ops delivery-area write paths against a guarded disposable loopback
 * PostgreSQL database (COM-ADR-035): the single-PIN form with the 0022
 * columns, stale-form refusal, Telangana-only validation, and the bulk import
 * as one all-or-nothing transaction with its audit row.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

type Api = typeof import("@perfume-aura/db");
type Serviceability = typeof import("./commerce-serviceability");
type Import = typeof import("./serviceability-import");

/** PINs this file owns; nothing else in the suite writes 5061xx–5068xx. */
const singlePin = "506101";
const bulkPins = Array.from({ length: 501 }, (_, index) => String(506200 + index));

describe("Ops delivery serviceability", { concurrency: false }, () => {
  let api: Api;
  let service: Serviceability;
  let importer: Import;
  let actorUserId: string;

  async function clearOwnedPins() {
    await api.db.delete(api.shippingServiceability)
      .where(api.inArray(api.shippingServiceability.postalCode, [singlePin, ...bulkPins]));
  }

  async function pin(postalCode: string) {
    const [row] = await api.db.select().from(api.shippingServiceability)
      .where(api.eq(api.shippingServiceability.postalCode, postalCode));
    return row;
  }

  function form(overrides: Partial<Parameters<Serviceability["applyServiceabilityUpdate"]>[0]> = {}) {
    return {
      postalCode: singlePin,
      expectedUpdatedAt: "missing",
      stateCode: "TS",
      district: "Hyderabad",
      courier: "shiprocket",
      deliveryMinBusinessDays: "2",
      deliveryMaxBusinessDays: "4",
      active: true,
      ...overrides,
    };
  }

  before(async () => {
    api = (await import("./test-database")).database;
    service = await import("./commerce-serviceability");
    importer = await import("./serviceability-import");
    actorUserId = `ops-serviceability-staff-${randomUUID()}`;
    await api.db.insert(api.user).values({
      id: actorUserId,
      name: "Serviceability Staff",
      email: `${actorUserId}@example.invalid`,
      emailVerified: true,
      role: "staff",
    });
    await clearOwnedPins();
  });

  after(async () => {
    await clearOwnedPins();
    await api.pool.end();
  });

  it("saves one PIN with its courier, district and day range, then refuses a stale form", async () => {
    await service.applyServiceabilityUpdate(form(), actorUserId);
    const saved = await pin(singlePin);
    assert.ok(saved);
    assert.equal(saved.stateCode, "TS");
    assert.equal(saved.district, "Hyderabad");
    assert.equal(saved.courier, "shiprocket");
    assert.equal(saved.deliveryMinBusinessDays, 2);
    assert.equal(saved.deliveryMaxBusinessDays, 4);
    assert.equal(saved.active, true);
    assert.equal(saved.updatedBy, actorUserId);

    await assert.rejects(
      service.applyServiceabilityUpdate(form({ courier: "manual" }), actorUserId),
      { message: service.STALE_SERVICEABILITY_MESSAGE },
    );

    await service.applyServiceabilityUpdate(form({
      expectedUpdatedAt: saved.updatedAt.toISOString(),
      courier: "manual",
      district: "",
      deliveryMinBusinessDays: "1",
      deliveryMaxBusinessDays: "1",
      active: false,
    }), actorUserId);
    const edited = await pin(singlePin);
    assert.equal(edited?.courier, "manual");
    assert.equal(edited?.district, null);
    assert.equal(edited?.deliveryMaxBusinessDays, 1);
    assert.equal(edited?.active, false);

    const audits = await api.db.select().from(api.opsAuditEvents).where(api.and(
      api.eq(api.opsAuditEvents.actorUserId, actorUserId),
      api.eq(api.opsAuditEvents.action, "commerce.shipping.serviceability_updated"),
    ));
    assert.equal(audits.length, 2);
    assert.ok(audits.every((audit) => audit.targetId === singlePin));
  });

  it("refuses a PIN without an Indian state or with a bad day range, with field errors", async () => {
    await assert.rejects(
      service.applyServiceabilityUpdate(form({ postalCode: "400001", stateCode: "" }), actorUserId),
      (error: unknown) => {
        assert.ok(error instanceof service.ServiceabilityUpdateError);
        assert.match(error.fieldErrors?.stateCode?.[0] ?? "", /State must be/);
        return true;
      },
    );
    await assert.rejects(
      service.applyServiceabilityUpdate(form({ postalCode: "506102", deliveryMinBusinessDays: "6", deliveryMaxBusinessDays: "3" }), actorUserId),
      (error: unknown) => {
        assert.ok(error instanceof service.ServiceabilityUpdateError);
        assert.match(error.fieldErrors?.deliveryMinBusinessDays?.[0] ?? "", /Delivery days/);
        return true;
      },
    );
    assert.equal(await pin("400001"), undefined);
    assert.equal(await pin("506102"), undefined);
  });

  it("imports a file in one transaction, counting new and updated PINs, with one audit row", async () => {
    const csv = ["postal_code,state,district,courier,min_days,max_days", `${singlePin},Telangana,Hyderabad,shiprocket,3,5`]
      .concat(bulkPins.slice(0, 3).map((postalCode) => `${postalCode},TG,Rangareddy,manual,1,2`))
      .join("\n");
    const checked = importer.validateServiceabilityImport(csv);
    assert.deepEqual(checked.errors, []);
    assert.deepEqual(await service.countServiceabilityImport(checked.rows), { inserted: 3, updated: 1 });

    const counts = await service.applyServiceabilityImport(checked.rows, checked.digest, actorUserId);
    assert.deepEqual(counts, { inserted: 3, updated: 1 });
    const reactivated = await pin(singlePin);
    assert.equal(reactivated?.active, true, "an imported PIN becomes active");
    assert.equal(reactivated?.courier, "shiprocket");
    assert.equal(reactivated?.deliveryMinBusinessDays, 3);
    const added = await pin(bulkPins[0] ?? "");
    assert.equal(added?.courier, "manual");
    assert.equal(added?.district, "Rangareddy");

    const [audit] = await api.db.select().from(api.opsAuditEvents).where(api.and(
      api.eq(api.opsAuditEvents.actorUserId, actorUserId),
      api.eq(api.opsAuditEvents.action, "commerce.shipping.serviceability_imported"),
    ));
    assert.ok(audit);
    assert.equal(audit.targetId, null);
    assert.deepEqual(audit.metadata, {
      row_count: 4,
      inserted_count: 3,
      updated_count: 1,
      shiprocket_count: 1,
      manual_count: 3,
      import_digest: checked.digest,
    });
  });

  it("saves nothing when any chunk of an import fails", async () => {
    await clearOwnedPins();
    const rows = bulkPins.map((postalCode) => ({
      postalCode,
      stateCode: "TS" as const,
      district: null,
      courier: "shiprocket" as const,
      deliveryMinBusinessDays: 2,
      deliveryMaxBusinessDays: 4,
    }));
    // The last row is in the second chunk of 500 and breaks the database check.
    const last = rows.at(-1);
    assert.ok(last);
    rows[rows.length - 1] = { ...last, deliveryMinBusinessDays: 9, deliveryMaxBusinessDays: 2 };
    await assert.rejects(service.applyServiceabilityImport(rows, "0".repeat(64), actorUserId));
    const [stored] = await api.db.select({ total: api.count() }).from(api.shippingServiceability)
      .where(api.inArray(api.shippingServiceability.postalCode, bulkPins));
    assert.equal(Number(stored?.total), 0);
  });

  it("reads a page of PINs by prefix with deliverable counts", async () => {
    await clearOwnedPins();
    const checked = importer.validateServiceabilityImport(
      ["postal_code,state,district,courier,min_days,max_days", ...bulkPins.slice(0, 60).map((postalCode) => `${postalCode},Telangana,,shiprocket,2,4`)].join("\n"),
    );
    await service.applyServiceabilityImport(checked.rows, checked.digest, actorUserId);
    const page = await service.readServiceabilityPage("5062");
    assert.equal(page.prefix, "5062");
    assert.equal(page.matching, 60);
    assert.equal(page.rows.length, service.SERVICEABILITY_LIST_LIMIT);
    assert.equal(page.rows[0]?.postalCode, "506200");
    assert.ok(page.summary.deliverable >= 60);
    assert.equal((await service.readServiceabilityPage("abc")).prefix, null);
  });
});
