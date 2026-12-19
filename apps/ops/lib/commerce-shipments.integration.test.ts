/**
 * Ops shipment write path against a guarded disposable loopback PostgreSQL
 * database: blank courier/AWB keeps saved values, the deliberate clear, the
 * shipped requirement and the same-transaction audit rows.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

type Api = typeof import("@perfume-aura/db");
type Shipments = typeof import("./commerce-shipments");

describe("Ops shipment updates", { concurrency: false }, () => {
  let api: Api;
  let shipmentsModule: Shipments;
  let actorUserId: string;

  before(async () => {
    api = await import("@perfume-aura/db");
    shipmentsModule = await import("./commerce-shipments");
    actorUserId = `ops-shipment-staff-${randomUUID()}`;
    await api.db.insert(api.user).values({
      id: actorUserId,
      name: "Shipment Staff",
      email: `${actorUserId}@example.invalid`,
      emailVerified: true,
      role: "staff",
    });
  });

  after(async () => {
    await api.pool.end();
  });

  async function seedPaidOrder(shipment?: {
    status: "pending" | "booked" | "shipped" | "delivered" | "rto" | "cancelled";
    courier: string | null;
    trackingNumber: string | null;
  }) {
    const suffix = randomUUID();
    const [cart] = await api.db.insert(api.commerceCarts).values({
      tokenDigest: `ops-shipment-cart-${suffix}`,
      status: "converted",
      expiresAt: new Date(Date.now() + 3_600_000),
    }).returning({ id: api.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await api.db.insert(api.checkoutSessions).values({
      cartId: cart.id,
      tokenDigest: `ops-shipment-checkout-${suffix}`,
      requestId: randomUUID(),
      payloadDigest: `ops-shipment-payload-${suffix}`,
      status: "completed",
      expiresAt: new Date(Date.now() + 3_600_000),
      completedAt: new Date(),
    }).returning({ id: api.checkoutSessions.id });
    assert.ok(checkout);
    const orderNumber = `PA-SHIP-${suffix.slice(0, 8).toUpperCase()}`;
    const shipped = shipment && ["shipped", "delivered", "rto"].includes(shipment.status);
    const [order] = await api.db.insert(api.commerceOrders).values({
      orderNumber,
      accessTokenDigest: `ops-shipment-access-${suffix}`,
      checkoutSessionId: checkout.id,
      guestEmail: `ops-shipment-${suffix}@example.invalid`,
      status: shipped ? "shipped" : "confirmed",
      paymentState: "paid",
      subtotalAmountMinor: 10_000,
      totalAmountMinor: 10_000,
      shippingAddressSnapshot: { postalCode: "400001", phone: "9876543210" },
    }).returning({ id: api.commerceOrders.id });
    assert.ok(order);
    await api.db.insert(api.commerceOrderItems).values({
      orderId: order.id,
      productNameSnapshot: "Shipment Test Scent",
      skuSnapshot: `SHIP-${suffix}`,
      sizeMlSnapshot: 50,
      unitPriceAmountMinor: 5_000,
      quantity: 2,
      lineTotalAmountMinor: 10_000,
    });
    if (shipment) {
      await api.db.insert(api.shipments).values({ orderId: order.id, ...shipment });
    }
    return { orderId: order.id, orderNumber };
  }

  async function savedShipment(orderId: string) {
    const [row] = await api.db.select({
      id: api.shipments.id,
      status: api.shipments.status,
      courier: api.shipments.courier,
      trackingNumber: api.shipments.trackingNumber,
      shippedAt: api.shipments.shippedAt,
    }).from(api.shipments).where(api.eq(api.shipments.orderId, orderId));
    assert.ok(row);
    return row;
  }

  async function auditRows(shipmentId: string) {
    return api.db.select({
      action: api.opsAuditEvents.action,
      actorUserId: api.opsAuditEvents.actorUserId,
      metadata: api.opsAuditEvents.metadata,
    }).from(api.opsAuditEvents)
      .where(api.and(
        api.eq(api.opsAuditEvents.targetType, "commerce_shipment"),
        api.eq(api.opsAuditEvents.targetId, shipmentId),
      ))
      .orderBy(api.opsAuditEvents.occurredAt);
  }

  it("keeps the saved courier when the courier field is left blank", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    const outcome = await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "booked", trackingNumber: "AWB-2" },
      actorUserId,
    );
    assert.deepEqual(outcome, { changed: true });
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, "Delhivery");
    assert.equal(row.trackingNumber, "AWB-2");
    const audit = await auditRows(row.id);
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.action, "commerce.shipment.tracking_updated");
    assert.equal(audit[0]?.actorUserId, actorUserId);
    assert.deepEqual(audit[0]?.metadata, {
      order_number: seeded.orderNumber,
      status: "booked",
      from_courier: "Delhivery",
      to_courier: "Delhivery",
      from_tracking_number: "AWB-1",
      to_tracking_number: "AWB-2",
    });
  });

  it("keeps the saved AWB when the AWB field is left blank", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "booked", courier: "Blue Dart" },
      actorUserId,
    );
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, "Blue Dart");
    assert.equal(row.trackingNumber, "AWB-1");
  });

  it("writes nothing when a save changes nothing", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    const outcome = await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "booked" },
      actorUserId,
    );
    assert.deepEqual(outcome, { changed: false });
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, "Delhivery");
    assert.equal(row.trackingNumber, "AWB-1");
    assert.equal((await auditRows(row.id)).length, 0);
  });

  it("clears courier and AWB deliberately and records the clear", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    await shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId }, actorUserId);
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, null);
    assert.equal(row.trackingNumber, null);
    assert.equal(row.status, "booked");
    const audit = await auditRows(row.id);
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.action, "commerce.shipment.tracking_cleared");
    assert.equal(audit[0]?.actorUserId, actorUserId);
    assert.deepEqual(audit[0]?.metadata, {
      order_number: seeded.orderNumber,
      status: "booked",
      from_courier: "Delhivery",
      from_tracking_number: "AWB-1",
    });
  });

  it("refuses to clear courier and AWB once the shipment has shipped", async () => {
    const seeded = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    await assert.rejects(
      shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        /cannot be cleared once the shipment has shipped/.test(error.message),
    );
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, "Delhivery");
    assert.equal(row.trackingNumber, "AWB-1");
    assert.equal((await auditRows(row.id)).length, 0);
  });

  it("still rejects marking a shipment shipped without courier or AWB", async () => {
    const withoutCourier = await seedPaidOrder({ status: "booked", courier: null, trackingNumber: "AWB-1" });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: withoutCourier.orderId, status: "shipped" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.fields.includes("courier") &&
        !error.fields.includes("trackingNumber"),
    );
    const withoutAwb = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: null });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: withoutAwb.orderId, status: "shipped" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.fields.includes("trackingNumber"),
    );
    const row = await savedShipment(withoutAwb.orderId);
    assert.equal(row.status, "booked");
    assert.equal((await auditRows(row.id)).length, 0);
  });

  it("ships with saved values and audits the status change once", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "shipped" }, actorUserId);
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.status, "shipped");
    assert.equal(row.courier, "Delhivery");
    assert.ok(row.shippedAt);
    const firstShippedAt = row.shippedAt.getTime();
    const audit = await auditRows(row.id);
    assert.deepEqual(audit.map((entry) => entry.action), ["commerce.shipment.status_updated"]);
    assert.deepEqual(audit[0]?.metadata, {
      order_number: seeded.orderNumber,
      from_status: "booked",
      to_status: "shipped",
    });
    const [order] = await api.db.select({ status: api.commerceOrders.status })
      .from(api.commerceOrders).where(api.eq(api.commerceOrders.id, seeded.orderId));
    assert.equal(order?.status, "shipped");

    // Correcting the AWB later keeps the original shipped time.
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "shipped", trackingNumber: "AWB-9" },
      actorUserId,
    );
    const corrected = await savedShipment(seeded.orderId);
    assert.equal(corrected.trackingNumber, "AWB-9");
    assert.equal(corrected.shippedAt?.getTime(), firstShippedAt);
  });

  it("creates a shipment, cancels it and audits both", async () => {
    const seeded = await seedPaidOrder();
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "pending" }, actorUserId);
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "cancelled" }, actorUserId);
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.status, "cancelled");
    const audit = await auditRows(row.id);
    assert.deepEqual(audit.map((entry) => entry.action), [
      "commerce.shipment.status_updated",
      "commerce.shipment.cancelled",
    ]);
    assert.equal(audit[0]?.metadata.from_status, null);
    assert.equal(audit[1]?.metadata.from_status, "pending");
  });

  it("returns a readable refusal when a shipment would move backwards", async () => {
    const seeded = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "booked" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.message === "Shipment cannot move from shipped to booked." &&
        error.fields.includes("status"),
    );
  });
});
