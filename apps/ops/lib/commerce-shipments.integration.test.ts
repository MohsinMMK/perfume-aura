/**
 * Ops shipment write path and order detail read against a guarded disposable
 * loopback PostgreSQL database: blank courier/AWB keeps saved values, the
 * deliberate clear, the shipped requirement, stale-form refusal, partly
 * refunded corrections, the same-transaction audit rows, refusals as field
 * errors, and the staff view of an order.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

type Api = typeof import("@perfume-aura/db");
type Shipments = typeof import("./commerce-shipments");
type OrderDetail = typeof import("./commerce-order-detail");

describe("Ops shipment updates", { concurrency: false }, () => {
  let api: Api;
  let shipmentsModule: Shipments;
  let orderDetailModule: OrderDetail;
  let actorUserId: string;

  before(async () => {
    api = await import("@perfume-aura/db");
    shipmentsModule = await import("./commerce-shipments");
    orderDetailModule = await import("./commerce-order-detail");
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
    status:
      | "pending" | "packed" | "booked" | "shipped" | "out_for_delivery"
      | "delivery_failed" | "delivered" | "rto" | "cancelled";
    courier: string | null;
    trackingNumber: string | null;
  }, options: { paymentState?: "paid" | "partially_refunded" } = {}) {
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
      paymentState: options.paymentState ?? "paid",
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

  /** The version a freshly rendered form would send back. */
  async function version(orderId: string) {
    const [row] = await api.db.select({ updatedAt: api.shipments.updatedAt })
      .from(api.shipments).where(api.eq(api.shipments.orderId, orderId));
    return row?.updatedAt.toISOString();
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
      { orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "booked", trackingNumber: "AWB-2" },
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
      { orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "booked", courier: "Blue Dart" },
      actorUserId,
    );
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, "Blue Dart");
    assert.equal(row.trackingNumber, "AWB-1");
  });

  it("writes nothing when a save changes nothing", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    const outcome = await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "booked" },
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
    await shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId) }, actorUserId);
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
      shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId) }, actorUserId),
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
      shipmentsModule.applyShipmentUpdate({ orderId: withoutCourier.orderId, expectedUpdatedAt: await version(withoutCourier.orderId), status: "shipped" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.fields.includes("courier") &&
        !error.fields.includes("trackingNumber"),
    );
    const withoutAwb = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: null });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: withoutAwb.orderId, expectedUpdatedAt: await version(withoutAwb.orderId), status: "shipped" }, actorUserId),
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
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "shipped" }, actorUserId);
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
      { orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "shipped", trackingNumber: "AWB-9" },
      actorUserId,
    );
    const corrected = await savedShipment(seeded.orderId);
    assert.equal(corrected.trackingNumber, "AWB-9");
    assert.equal(corrected.shippedAt?.getTime(), firstShippedAt);
  });

  it("creates a shipment, cancels it and audits both", async () => {
    const seeded = await seedPaidOrder();
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "pending" }, actorUserId);
    await shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "cancelled" }, actorUserId);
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
      shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId), status: "booked" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.message === "Shipment cannot move from shipped to booked." &&
        error.fields.includes("status"),
    );
  });

  it("keeps staff out of the 0021 statuses until their Ops flow ships", async () => {
    const fresh = await seedPaidOrder();
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: fresh.orderId, expectedUpdatedAt: await version(fresh.orderId), status: "packed" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.message === "A new shipment cannot start as packed." &&
        error.fields.includes("status"),
    );
    const shipped = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: shipped.orderId, expectedUpdatedAt: await version(shipped.orderId), status: "out_for_delivery" }, actorUserId),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.message === "Shipment cannot move from shipped to out_for_delivery.",
    );
    // A shipment already in one (written by a later flow) can still be corrected in place.
    const failed = await seedPaidOrder({ status: "delivery_failed", courier: "Delhivery", trackingNumber: "AWB-1" });
    await shipmentsModule.applyShipmentUpdate({ orderId: failed.orderId, expectedUpdatedAt: await version(failed.orderId), status: "delivery_failed", trackingNumber: "AWB-2" }, actorUserId);
    const corrected = await savedShipment(failed.orderId);
    assert.equal(corrected.status, "delivery_failed");
    assert.equal(corrected.trackingNumber, "AWB-2");
  });

  it("refuses a save from a form opened before a colleague's change", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    const openedAt = await version(seeded.orderId);
    // Colleague B clears courier and AWB.
    await shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId, expectedUpdatedAt: openedAt }, actorUserId);
    // Staff A, still on the old form, resubmits the values it loaded.
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate(
        { orderId: seeded.orderId, status: "booked", courier: "Delhivery", trackingNumber: "AWB-1", expectedUpdatedAt: openedAt },
        actorUserId,
      ),
      (error: unknown) =>
        error instanceof shipmentsModule.ShipmentUpdateError &&
        error.message === shipmentsModule.STALE_SHIPMENT_MESSAGE &&
        error.fields.includes("status"),
    );
    // A form from before the shipment existed, or one that sends no version, is stale too.
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "booked", courier: "Delhivery" }, actorUserId),
      (error: unknown) => error instanceof shipmentsModule.ShipmentUpdateError && error.message === shipmentsModule.STALE_SHIPMENT_MESSAGE,
    );
    const row = await savedShipment(seeded.orderId);
    assert.equal(row.courier, null);
    assert.equal(row.trackingNumber, null);
    assert.deepEqual((await auditRows(row.id)).map((entry) => entry.action), ["commerce.shipment.tracking_cleared"]);

    // A stale clear is refused as well.
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "booked", courier: "Blue Dart", trackingNumber: "AWB-2", expectedUpdatedAt: await version(seeded.orderId) },
      actorUserId,
    );
    await assert.rejects(
      shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId, expectedUpdatedAt: openedAt }, actorUserId),
      (error: unknown) => error instanceof shipmentsModule.ShipmentUpdateError && error.message === shipmentsModule.STALE_SHIPMENT_MESSAGE,
    );
    assert.equal((await savedShipment(seeded.orderId)).courier, "Blue Dart");
  });

  it("lets a partly refunded order be corrected, delivered and returned", async () => {
    const seeded = await seedPaidOrder(
      { status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" },
      { paymentState: "partially_refunded" },
    );
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "shipped", trackingNumber: "AWB-2", expectedUpdatedAt: await version(seeded.orderId) },
      actorUserId,
    );
    assert.equal((await savedShipment(seeded.orderId)).trackingNumber, "AWB-2");
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "delivered", expectedUpdatedAt: await version(seeded.orderId) },
      actorUserId,
    );
    assert.equal((await savedShipment(seeded.orderId)).status, "delivered");
    await shipmentsModule.applyShipmentUpdate(
      { orderId: seeded.orderId, status: "rto", expectedUpdatedAt: await version(seeded.orderId) },
      actorUserId,
    );
    assert.equal((await savedShipment(seeded.orderId)).status, "rto");
    const [order] = await api.db.select({ status: api.commerceOrders.status, paymentState: api.commerceOrders.paymentState })
      .from(api.commerceOrders).where(api.eq(api.commerceOrders.id, seeded.orderId));
    assert.deepEqual(order, { status: "returned", paymentState: "partially_refunded" });

    // Entering fulfilment still needs a fully paid order.
    const unshipped = await seedPaidOrder(
      { status: "pending", courier: null, trackingNumber: null },
      { paymentState: "partially_refunded" },
    );
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate(
        { orderId: unshipped.orderId, status: "booked", expectedUpdatedAt: await version(unshipped.orderId) },
        actorUserId,
      ),
      (error: unknown) => error instanceof shipmentsModule.ShipmentUpdateError && error.message === "Only a paid order can enter fulfilment.",
    );
  });

  it("turns shipment refusals into form field errors for the server actions", async () => {
    const booked = await seedPaidOrder({ status: "booked", courier: null, trackingNumber: "AWB-1" });
    assert.deepEqual(
      await shipmentsModule.runShipmentChange(async () => shipmentsModule.applyShipmentUpdate(
        { orderId: booked.orderId, status: "shipped", expectedUpdatedAt: await version(booked.orderId) },
        actorUserId,
      )),
      {
        ok: false,
        error: "Courier and tracking number are required once a shipment is shipped, delivered or returned.",
        fieldErrors: { courier: ["Required once shipped, delivered or returned."] },
      },
    );
    const shipped = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    assert.deepEqual(
      await shipmentsModule.runShipmentChange(async () => shipmentsModule.clearShipmentTracking(
        { orderId: shipped.orderId, expectedUpdatedAt: await version(shipped.orderId) },
        actorUserId,
      )),
      {
        ok: false,
        error: "Courier and tracking number cannot be cleared once the shipment has shipped.",
        fieldErrors: { courier: ["Can no longer be cleared."], trackingNumber: ["Can no longer be cleared."] },
      },
    );
    assert.deepEqual(
      await shipmentsModule.runShipmentChange(async () => shipmentsModule.clearShipmentTracking({ orderId: shipped.orderId }, actorUserId)),
      {
        ok: false,
        error: shipmentsModule.STALE_SHIPMENT_MESSAGE,
        fieldErrors: { status: ["Changed since you opened it; refresh."] },
      },
    );
    assert.deepEqual(
      await shipmentsModule.runShipmentChange(async () => shipmentsModule.applyShipmentUpdate(
        { orderId: shipped.orderId, status: "shipped", trackingNumber: "AWB-2", expectedUpdatedAt: await version(shipped.orderId) },
        actorUserId,
      )),
      { ok: true },
    );
    await assert.rejects(
      shipmentsModule.runShipmentChange(async () => {
        throw new Error("database unavailable");
      }),
      /database unavailable/,
    );
  });

  it("shows staff the order without payment state, prices or payment events", async () => {
    const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    const base = Date.now() - 60_000;
    const events = [
      { eventType: "order_placed", fromStatus: null, toStatus: "pending" },
      { eventType: "payment_confirmed", fromStatus: "pending", toStatus: "confirmed" },
      { eventType: "shipment_booked", fromStatus: "confirmed", toStatus: "processing" },
      { eventType: "refund_succeeded", fromStatus: "processing", toStatus: "processing" },
      { eventType: "invoice_issued", fromStatus: null, toStatus: null },
    ] as const;
    await api.db.insert(api.commerceOrderEvents).values(events.map((event, index) => ({
      orderId: seeded.orderId,
      ...event,
      idempotencyKey: `ops-detail-${seeded.orderId}-${index}`,
      createdAt: new Date(base + index * 1_000),
    })));

    const staffView = await orderDetailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: false });
    assert.ok(staffView);
    assert.equal(staffView.payment, null);
    assert.equal(staffView.items.length, 1);
    for (const item of staffView.items) {
      assert.equal(item.unitPriceAmountMinor, null);
      assert.equal(item.lineTotalAmountMinor, null);
    }
    assert.deepEqual(staffView.events.map((event) => event.eventType), [
      "order_placed",
      "status_changed",
      "shipment_booked",
    ]);
    assert.equal(staffView.shipment?.courier, "Delhivery");
    assert.equal(staffView.order.shippingAddress.phone, "9876543210");

    const managerView = await orderDetailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: true });
    assert.ok(managerView);
    assert.deepEqual(managerView.payment && {
      paymentState: managerView.payment.paymentState,
      totalAmountMinor: managerView.payment.totalAmountMinor,
    }, { paymentState: "paid", totalAmountMinor: 10_000 });
    assert.equal(managerView.items[0]?.unitPriceAmountMinor, 5_000);
    assert.equal(managerView.events.length, events.length);

    assert.equal(await orderDetailModule.readCommerceOrderDetail("not a number!", { canManagePayments: true }), null);
  });
});
