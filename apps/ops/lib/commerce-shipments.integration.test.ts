/**
 * Ops shipment write path and order detail read against a guarded disposable
 * loopback PostgreSQL database: blank courier/AWB keeps saved values, the
 * deliberate clear, the shipped requirement, stale-form refusal, partly
 * refunded corrections, the same-transaction audit rows, refusals as field
 * errors, and the staff view of an order. Wave 2 fulfilment steps: the full
 * lifecycle, a shipment event and an order event per step, illegal and stale
 * steps refused, tracking links checked, own-rider parcels.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it, mock } from "node:test";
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
  let refusalModule: typeof import("./commerce-refusal");
  let actorUserId: string;

  before(async () => {
    api = (await import("./test-database")).database;
    shipmentsModule = await import("./commerce-shipments");
    orderDetailModule = await import("./commerce-order-detail");
    refusalModule = await import("./commerce-refusal");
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
  }, options: { paymentState?: "paid" | "partially_refunded" | "refunded" } = {}) {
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
    const shipped = shipment && ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"].includes(shipment.status);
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

  async function shipmentEventRows(orderId: string) {
    return api.db.select({
      source: api.shipmentEvents.source,
      fromStatus: api.shipmentEvents.fromStatus,
      toStatus: api.shipmentEvents.toStatus,
      courier: api.shipmentEvents.courier,
      trackingNumber: api.shipmentEvents.trackingNumber,
      actorId: api.shipmentEvents.actorId,
      rawPayload: api.shipmentEvents.rawPayload,
      metadata: api.shipmentEvents.metadata,
    }).from(api.shipmentEvents)
      .where(api.eq(api.shipmentEvents.orderId, orderId))
      .orderBy(api.shipmentEvents.recordedAt, api.shipmentEvents.occurredAt);
  }

  async function orderEventRows(orderId: string) {
    return api.db.select({
      eventType: api.commerceOrderEvents.eventType,
      fromStatus: api.commerceOrderEvents.fromStatus,
      toStatus: api.commerceOrderEvents.toStatus,
      actorId: api.commerceOrderEvents.actorId,
    }).from(api.commerceOrderEvents)
      .where(api.eq(api.commerceOrderEvents.orderId, orderId))
      .orderBy(api.commerceOrderEvents.createdAt, api.commerceOrderEvents.id);
  }

  async function orderStatus(orderId: string) {
    const [row] = await api.db.select({ status: api.commerceOrders.status })
      .from(api.commerceOrders).where(api.eq(api.commerceOrders.id, orderId));
    return row?.status;
  }

  type StepInput = Omit<Parameters<Shipments["applyShipmentUpdate"]>[0], "orderId" | "expectedUpdatedAt">;

  /** One step from a freshly rendered page: the current version is sent back. */
  async function step(orderId: string, input: StepInput) {
    return shipmentsModule.applyShipmentUpdate(
      { orderId, expectedUpdatedAt: await version(orderId), ...input },
      actorUserId,
    );
  }

  function refusal(fields: string[], message?: string | RegExp) {
    return (error: unknown) =>
      error instanceof shipmentsModule.ShipmentUpdateError &&
      fields.every((field) => (error.fields as readonly string[]).includes(field)) &&
      (message === undefined || (typeof message === "string" ? error.message === message : message.test(error.message)));
  }

  it("records the whole fulfilment path with a shipment event and an order event per step", async () => {
    const seeded = await seedPaidOrder();
    const { orderId } = seeded;
    await step(orderId, { status: "packed" });
    assert.equal(await orderStatus(orderId), "processing");
    await step(orderId, {
      status: "booked",
      courier: "Delhivery",
      trackingNumber: "AWB-100",
      trackingUrl: "https://www.delhivery.com/track/package/AWB-100",
    });
    await step(orderId, { status: "shipped" });
    assert.equal(await orderStatus(orderId), "shipped");
    await step(orderId, { status: "out_for_delivery" });
    await assert.rejects(step(orderId, { status: "delivery_failed" }), refusal(["deliveryFailureReason"]));
    await step(orderId, { status: "delivery_failed", deliveryFailureReason: "Customer not reachable on phone" });
    assert.equal(await orderStatus(orderId), "shipped");
    await step(orderId, { status: "out_for_delivery" });
    await step(orderId, { status: "delivery_failed", deliveryFailureReason: "Address locked" });
    await step(orderId, { status: "out_for_delivery" });
    await step(orderId, { status: "delivered" });
    assert.equal(await orderStatus(orderId), "delivered");

    const [row] = await api.db.select().from(api.shipments).where(api.eq(api.shipments.orderId, orderId));
    assert.ok(row);
    assert.equal(row.status, "delivered");
    assert.equal(row.trackingUrl, "https://www.delhivery.com/track/package/AWB-100");
    assert.equal(row.deliveryFailureReason, "Address locked");
    for (const milestone of [row.packedAt, row.shippedAt, row.outForDeliveryAt, row.lastDeliveryFailureAt, row.deliveredAt]) {
      assert.ok(milestone instanceof Date);
    }

    const shipmentHistory = await shipmentEventRows(orderId);
    assert.deepEqual(shipmentHistory.map((event) => event.toStatus), [
      "packed", "booked", "shipped", "out_for_delivery", "delivery_failed",
      "out_for_delivery", "delivery_failed", "out_for_delivery", "delivered",
    ]);
    for (const event of shipmentHistory) {
      assert.equal(event.source, "manual");
      assert.equal(event.actorId, actorUserId);
      assert.equal(event.rawPayload, null);
    }
    assert.equal(shipmentHistory[0]?.fromStatus, null);
    assert.equal(shipmentHistory[4]?.metadata.delivery_failure_reason, "Customer not reachable on phone");

    const orderHistory = await orderEventRows(orderId);
    assert.deepEqual(orderHistory.map((event) => [event.eventType, event.fromStatus, event.toStatus]), [
      ["packed", "confirmed", "processing"],
      ["shipment_booked", "processing", "processing"],
      ["shipped", "processing", "shipped"],
      ["out_for_delivery", "shipped", "shipped"],
      ["delivery_failed", "shipped", "shipped"],
      ["out_for_delivery", "shipped", "shipped"],
      ["delivery_failed", "shipped", "shipped"],
      ["out_for_delivery", "shipped", "shipped"],
      ["delivered", "shipped", "delivered"],
    ]);
    assert.ok(orderHistory.every((event) => event.actorId === actorUserId));

    const outbox = await api.db.select({ kind: api.notificationOutbox.kind })
      .from(api.notificationOutbox)
      .innerJoin(api.commerceOrderEvents, api.eq(api.commerceOrderEvents.id, api.notificationOutbox.orderEventId))
      .where(api.eq(api.commerceOrderEvents.orderId, orderId));
    assert.deepEqual(outbox.map((message) => message.kind).sort(), [
      "order_delivered", "order_delivery_failed", "order_delivery_failed",
      "order_out_for_delivery", "order_out_for_delivery", "order_out_for_delivery", "order_shipped",
    ]);

    const detail = await orderDetailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: false });
    assert.ok(detail);
    assert.equal(detail.shipmentHistory.length, 9);
    assert.equal(detail.shipmentHistory[0]?.toStatus, "delivered");
    assert.equal(detail.shipmentHistory[0]?.actorName, "Shipment Staff");
    assert.deepEqual(
      detail.events.filter((event) => event.eventType === "delivery_failed").length,
      2,
    );
  });

  it("refuses illegal steps without writing anything", async () => {
    const fresh = await seedPaidOrder();
    await assert.rejects(step(fresh.orderId, { status: "out_for_delivery" }), refusal(["status"], "A new shipment cannot start as out_for_delivery."));
    await assert.rejects(step(fresh.orderId, { status: "shipped", courier: "Delhivery", trackingNumber: "A" }), refusal(["status"]));

    const booked = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
    await assert.rejects(step(booked.orderId, { status: "out_for_delivery" }), refusal(["status"], "Shipment cannot move from booked to out_for_delivery."));
    await assert.rejects(step(booked.orderId, { status: "delivered" }), refusal(["status"]));

    const delivered = await seedPaidOrder({ status: "delivered", courier: "Delhivery", trackingNumber: "AWB-1" });
    await assert.rejects(
      step(delivered.orderId, { status: "delivery_failed", deliveryFailureReason: "Late" }),
      refusal(["status"], "Shipment cannot move from delivered to delivery_failed."),
    );

    // A packed step needs a paid order whose money stays here.
    const unpaid = await seedPaidOrder();
    await api.db.update(api.commerceOrders).set({ paymentState: "prepaid_pending" }).where(api.eq(api.commerceOrders.id, unpaid.orderId));
    await assert.rejects(step(unpaid.orderId, { status: "packed" }), refusal(["status"], "Only a paid order can enter fulfilment."));
    const refunded = await seedPaidOrder(undefined, { paymentState: "refunded" });
    await assert.rejects(step(refunded.orderId, { status: "packed" }), refusal(["status"], "Do not send this order. It has to be cancelled, which puts its bottles back in stock."));

    for (const orderId of [fresh.orderId, unpaid.orderId, refunded.orderId]) {
      assert.equal((await shipmentEventRows(orderId)).length, 0);
      assert.equal((await orderEventRows(orderId)).length, 0);
    }
    for (const orderId of [booked.orderId, delivered.orderId]) {
      assert.equal((await shipmentEventRows(orderId)).length, 0);
    }
  });

  it("refuses a step from a page opened before a colleague's step", async () => {
    const seeded = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    const openedAt = await version(seeded.orderId);
    await step(seeded.orderId, { status: "out_for_delivery" });
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate(
        { orderId: seeded.orderId, status: "delivered", expectedUpdatedAt: openedAt },
        actorUserId,
      ),
      refusal(["status"], shipmentsModule.STALE_SHIPMENT_MESSAGE),
    );
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "delivered" }, actorUserId),
      refusal(["status"], shipmentsModule.STALE_SHIPMENT_MESSAGE),
    );
    assert.equal((await savedShipment(seeded.orderId)).status, "out_for_delivery");
    assert.equal((await shipmentEventRows(seeded.orderId)).length, 1);
    assert.equal((await orderEventRows(seeded.orderId)).length, 1);
  });

  it("checks tracking links and drops a link that belongs to an old AWB", async () => {
    const seeded = await seedPaidOrder({ status: "packed", courier: null, trackingNumber: null });
    for (const trackingUrl of ["javascript:alert(1)", "data:text/html,hi", "http://www.delhivery.com/t", "https://a:b@delhivery.com/t", "https://127.0.0.1/t"]) {
      await assert.rejects(
        step(seeded.orderId, { status: "booked", courier: "Delhivery", trackingNumber: "AWB-1", trackingUrl }),
        refusal(["trackingUrl"]),
        trackingUrl,
      );
    }
    assert.equal((await savedShipment(seeded.orderId)).status, "packed");

    await step(seeded.orderId, { status: "booked", courier: "Delhivery", trackingNumber: "AWB-1", trackingUrl: "https://www.delhivery.com/t/AWB-1" });
    // Correcting the AWB without a new link drops the old one.
    await step(seeded.orderId, { status: "booked", trackingNumber: "AWB-2" });
    const [row] = await api.db.select({ trackingUrl: api.shipments.trackingUrl })
      .from(api.shipments).where(api.eq(api.shipments.orderId, seeded.orderId));
    assert.equal(row?.trackingUrl, null);

    await step(seeded.orderId, { status: "booked", trackingUrl: "https://www.delhivery.com/t/AWB-2" });
    await shipmentsModule.clearShipmentTracking(
      { orderId: seeded.orderId, expectedUpdatedAt: await version(seeded.orderId) },
      actorUserId,
    );
    const [cleared] = await api.db.select({
      courier: api.shipments.courier,
      trackingNumber: api.shipments.trackingNumber,
      trackingUrl: api.shipments.trackingUrl,
    }).from(api.shipments).where(api.eq(api.shipments.orderId, seeded.orderId));
    assert.deepEqual(cleared, { courier: null, trackingNumber: null, trackingUrl: null });
    const history = await shipmentEventRows(seeded.orderId);
    assert.equal(history.length, 4);
    assert.equal(history.at(-1)?.metadata.tracking_cleared, true);
    // The audit trail records the link's host, never the URL.
    const audit = await auditRows((await savedShipment(seeded.orderId)).id);
    assert.ok(audit.every((entry) => !JSON.stringify(entry.metadata).includes("https://")));
  });

  it("ships an own-rider parcel without an AWB or link", async () => {
    const seeded = await seedPaidOrder({ status: "packed", courier: null, trackingNumber: null });
    await step(seeded.orderId, { status: "booked", courier: "Own rider", trackingUrl: "https://www.delhivery.com/t/x" });
    await step(seeded.orderId, { status: "shipped" });
    const [row] = await api.db.select({
      status: api.shipments.status,
      courier: api.shipments.courier,
      trackingNumber: api.shipments.trackingNumber,
      trackingUrl: api.shipments.trackingUrl,
    }).from(api.shipments).where(api.eq(api.shipments.orderId, seeded.orderId));
    assert.deepEqual(row, { status: "shipped", courier: "Own rider", trackingNumber: null, trackingUrl: null });
  });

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
      tracking_link_changed: false,
      to_tracking_link_host: null,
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
      tracking_link_cleared: false,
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

  it("corrects a failed attempt's details in place without a new order event", async () => {
    const failed = await seedPaidOrder({ status: "delivery_failed", courier: "Delhivery", trackingNumber: "AWB-1" });
    await step(failed.orderId, { status: "delivery_failed", trackingNumber: "AWB-2", deliveryFailureReason: "Customer asked to call first" });
    const [corrected] = await api.db.select({
      status: api.shipments.status,
      trackingNumber: api.shipments.trackingNumber,
      deliveryFailureReason: api.shipments.deliveryFailureReason,
      lastDeliveryFailureAt: api.shipments.lastDeliveryFailureAt,
    }).from(api.shipments).where(api.eq(api.shipments.orderId, failed.orderId));
    assert.equal(corrected?.status, "delivery_failed");
    assert.equal(corrected?.trackingNumber, "AWB-2");
    assert.equal(corrected?.deliveryFailureReason, "Customer asked to call first");
    assert.ok(corrected?.lastDeliveryFailureAt instanceof Date);
    assert.equal((await shipmentEventRows(failed.orderId)).length, 1);
    assert.equal((await orderEventRows(failed.orderId)).length, 0);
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

  it("tells saves made in the same millisecond, or on a clock set back, apart", async () => {
    const isStale = (error: unknown) =>
      error instanceof shipmentsModule.ShipmentUpdateError && error.message === shipmentsModule.STALE_SHIPMENT_MESSAGE;
    for (const clockSetBackBy of [0, 5_000]) {
      const seeded = await seedPaidOrder({ status: "booked", courier: "Delhivery", trackingNumber: "AWB-1" });
      const saved = new Date();
      await api.db.update(api.shipments).set({ updatedAt: saved }).where(api.eq(api.shipments.orderId, seeded.orderId));
      const versions = [saved.toISOString()];
      mock.timers.enable({ apis: ["Date"], now: saved.getTime() - clockSetBackBy });
      try {
        const save = (trackingNumber: string, expectedUpdatedAt: string | undefined) => shipmentsModule.applyShipmentUpdate(
          { orderId: seeded.orderId, status: "booked", courier: "Delhivery", trackingNumber, expectedUpdatedAt },
          actorUserId,
        );
        await save("AWB-2", versions[0]);
        versions.push((await version(seeded.orderId))!);
        await assert.rejects(save("AWB-3", versions[0]), isStale);
        await shipmentsModule.clearShipmentTracking({ orderId: seeded.orderId, expectedUpdatedAt: versions[1] }, actorUserId);
        versions.push((await version(seeded.orderId))!);
        await assert.rejects(save("AWB-3", versions[1]), isStale);
      } finally {
        mock.timers.reset();
      }
      assert.equal(new Set(versions).size, 3);
      assert.deepEqual([...versions].sort(), versions, "each save moves the version forward");
    }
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

    // Refunded in full while on its way: the parcel still arrives, then comes back.
    const refundedOnTheWay = await seedPaidOrder(
      { status: "shipped", courier: "Delhivery", trackingNumber: "AWB-3" },
      { paymentState: "refunded" },
    );
    for (const status of ["out_for_delivery", "delivered", "rto"] as const) {
      await shipmentsModule.applyShipmentUpdate(
        { orderId: refundedOnTheWay.orderId, status, expectedUpdatedAt: await version(refundedOnTheWay.orderId) },
        actorUserId,
      );
      assert.equal((await savedShipment(refundedOnTheWay.orderId)).status, status);
    }

    // A fully refunded order cannot enter fulfilment.
    const unshipped = await seedPaidOrder(
      { status: "pending", courier: null, trackingNumber: null },
      { paymentState: "refunded" },
    );
    await assert.rejects(
      shipmentsModule.applyShipmentUpdate(
        { orderId: unshipped.orderId, status: "booked", expectedUpdatedAt: await version(unshipped.orderId) },
        actorUserId,
      ),
      (error: unknown) => error instanceof shipmentsModule.ShipmentUpdateError && /^Do not send this order/.test(error.message),
    );
  });

  it("turns shipment refusals into form field errors for the server actions", async () => {
    const booked = await seedPaidOrder({ status: "booked", courier: null, trackingNumber: "AWB-1" });
    assert.deepEqual(
      await refusalModule.runCommerceChange(async () => shipmentsModule.applyShipmentUpdate(
        { orderId: booked.orderId, status: "shipped", expectedUpdatedAt: await version(booked.orderId) },
        actorUserId,
      )),
      {
        ok: false,
        error: "Courier and tracking number are required once a shipment has shipped. Own rider needs only the courier.",
        fieldErrors: { courier: ["Required once the parcel has shipped."] },
      },
    );
    const shipped = await seedPaidOrder({ status: "shipped", courier: "Delhivery", trackingNumber: "AWB-1" });
    assert.deepEqual(
      await refusalModule.runCommerceChange(async () => shipmentsModule.clearShipmentTracking(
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
      await refusalModule.runCommerceChange(async () => shipmentsModule.clearShipmentTracking({ orderId: shipped.orderId }, actorUserId)),
      {
        ok: false,
        error: shipmentsModule.STALE_SHIPMENT_MESSAGE,
        fieldErrors: { status: ["Changed since you opened it; refresh."] },
      },
    );
    assert.deepEqual(
      await refusalModule.runCommerceChange(async () => shipmentsModule.applyShipmentUpdate(
        { orderId: shipped.orderId, status: "shipped", trackingNumber: "AWB-2", expectedUpdatedAt: await version(shipped.orderId) },
        actorUserId,
      )),
      { ok: true },
    );
    await assert.rejects(
      refusalModule.runCommerceChange(async () => {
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
