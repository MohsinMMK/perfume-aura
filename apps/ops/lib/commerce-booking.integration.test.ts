/**
 * Shiprocket booking against a guarded disposable loopback PostgreSQL database
 * and a fake Shiprocket: one parcel is booked once whatever answer is lost,
 * never by air, and the courier's reports move it forward only.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
const TOKEN = "integration-webhook-token-0123456789";
Object.assign(process.env, {
  SHIPPING_PROVIDER: "shiprocket",
  SHIPROCKET_API_EMAIL: "api@example.invalid",
  SHIPROCKET_API_PASSWORD: "integration-password",
  SHIPPING_WEBHOOK_TOKEN: TOKEN,
});

type RemoteOrder = { reference: string; isCancelled: boolean; awb: string | null; courierId: string; body: Record<string, unknown> };

/** Remembers orders as Shiprocket does; `lose` drops the answer after acting. */
class FakeShiprocket {
  orders = new Map<number, RemoteOrder>();
  calls: string[] = [];
  lose = new Set<string>();
  refuse = new Map<string, { status: number; body: unknown }>();
  assignedCourier: string | null = null;
  tracking: { shipment_status: number; date: string } | null = null;
  #next = Math.floor(Math.random() * 1_000_000_000);

  readonly fetch = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input);
    assert.equal(url.origin, "https://apiv2.shiprocket.in");
    const path = url.pathname.replace("/v1/external", "");
    const name = path.replace(/\/\d+$/, "").replace(/(\/track\/awb)\/.*/, "$1");
    this.calls.push(name);
    const refusal = this.refuse.get(name);
    if (refusal) return Response.json(refusal.body, { status: refusal.status });
    const reply = this.#answer(name, path, url, init.body ? JSON.parse(String(init.body)) : {});
    if (this.lose.delete(name)) throw new TypeError("connection lost");
    return reply;
  };

  #answer(name: string, path: string, url: URL, body: Record<string, unknown>): Response {
    const show = (id: number) => {
      const order = this.orders.get(id);
      assert.ok(order);
      return order;
    };
    switch (name) {
      case "/auth/login": return Response.json({ token: "token" });
      case "/settings/company/pickup": return Response.json({ data: { shipping_address: [
        { pickup_location: "Store", pin_code: "500084", phone_verified: 1, is_primary_location: 1 },
      ] } });
      case "/courier/serviceability/": return Response.json({ data: { available_courier_companies: [
        { courier_company_id: 43, courier_name: "Road One", is_surface: true, blocked: 0, rate: 54, etd: null },
        { courier_company_id: 44, courier_name: "Road Two", is_surface: true, blocked: 0, rate: 60, etd: null },
        { courier_company_id: 1, courier_name: "Air", is_surface: false, blocked: 0, rate: 40, etd: null },
      ] } });
      case "/orders/create/adhoc": {
        const reference = String(body.order_id);
        assert.ok(![...this.orders.values()].some((order) => order.reference === reference), "one order per reference");
        const id = this.#next++;
        this.orders.set(id, { reference, isCancelled: false, awb: null, courierId: "", body });
        return Response.json({ order_id: id, shipment_id: id + 5_000_000_000, status_code: 1 });
      }
      case "/orders": {
        const search = url.searchParams.get("search") ?? "";
        return Response.json({ data: [...this.orders].filter(([, order]) => order.reference.startsWith(search)).reverse()
          .map(([id, order]) => ({ id, channel_order_id: order.reference, shipments: [{ id: id + 5_000_000_000 }] })) });
      }
      case "/orders/show": {
        const order = show(Number(path.split("/").at(-1)));
        return Response.json({ data: { status: order.isCancelled ? "CANCELED" : "NEW", shipments: { awb: order.awb, courier: "Road One", courier_id: order.courierId } } });
      }
      case "/courier/assign/awb": {
        const order = show(Number(body.shipment_id) - 5_000_000_000);
        assert.equal(order.awb, null, "one AWB per order");
        order.awb = `AWB${randomUUID().slice(0, 12)}`;
        order.courierId = this.assignedCourier ?? String(body.courier_id);
        return Response.json({ awb_assign_status: 1, response: { data: { awb_code: order.awb, courier_company_id: Number(order.courierId), courier_name: "Road One" } } });
      }
      case "/orders/cancel":
        for (const id of body.ids as number[]) show(id).isCancelled = true;
        return new Response(null, { status: 204 });
      case "/courier/generate/pickup": return Response.json({ pickup_status: 1, response: { pickup_scheduled_date: "2027-01-02 12:00:00" } });
      case "/courier/track/awb": return Response.json({ tracking_data: this.tracking
        ? { track_status: 1, shipment_status: this.tracking.shipment_status, shipment_track: [{ awb_code: path.split("/").at(-1), current_status: "Carrier words" }], shipment_track_activities: [{ date: this.tracking.date, location: "Hub" }] }
        : { track_status: 0 } });
      default: throw new Error(`Unexpected call ${name}`);
    }
  }
}

describe("Shiprocket booking", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let booking: typeof import("./commerce-booking");
  let shipmentsModule: typeof import("./commerce-shipments");
  let cancelModule: typeof import("./commerce-order-cancel");
  let detailModule: typeof import("./commerce-order-detail");
  let refusal: typeof import("./commerce-refusal").CommerceRefusal;
  let userId: string;
  let remote: FakeShiprocket;
  const pin = `50${String(Math.floor(Math.random() * 10_000)).padStart(4, "0")}`;
  const manualPin = `5${Number(pin.slice(1)) === 9_999 ? "00000" : String(Number(pin.slice(1)) + 1).padStart(5, "0")}`;
  const parcel = { weightGrams: 480, lengthCm: 18, breadthCm: 12, heightCm: 8 };

  before(async () => {
    api = (await import("./test-database")).database;
    booking = await import("./commerce-booking");
    shipmentsModule = await import("./commerce-shipments");
    cancelModule = await import("./commerce-order-cancel");
    detailModule = await import("./commerce-order-detail");
    refusal = (await import("./commerce-refusal")).CommerceRefusal;
    userId = `ops-booking-staff-${randomUUID()}`;
    await api.db.insert(api.user).values({ id: userId, name: "Booking Staff", email: `${userId}@example.invalid`, emailVerified: true, role: "staff" });
    const area = { stateCode: "TS" as const, deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 4, active: true };
    await api.db.insert(api.shippingServiceability).values([
      { ...area, stateCode: "KA", postalCode: pin, courier: "shiprocket" },
      { ...area, postalCode: manualPin, courier: "manual" },
    ]).onConflictDoNothing();
  });

  after(async () => {
    mock.restoreAll();
    await api.db.delete(api.shippingServiceability).where(api.inArray(api.shippingServiceability.postalCode, [pin, manualPin]));
    await api.pool.end();
  });

  beforeEach(() => {
    mock.restoreAll();
    remote = new FakeShiprocket();
    mock.method(globalThis, "fetch", remote.fetch);
  });

  async function packedOrder(postalCode = pin) {
    const suffix = randomUUID();
    const expiresAt = new Date(Date.now() + 3_600_000);
    const [cart] = await api.db.insert(api.commerceCarts).values({ tokenDigest: `booking-cart-${suffix}`, status: "converted", expiresAt }).returning({ id: api.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await api.db.insert(api.checkoutSessions).values({
      cartId: cart.id, tokenDigest: `booking-checkout-${suffix}`, requestId: randomUUID(), payloadDigest: suffix,
      status: "completed", expiresAt, completedAt: new Date(),
    }).returning({ id: api.checkoutSessions.id });
    assert.ok(checkout);
    const orderNumber = `PA-BOOK-${suffix.slice(0, 8).toUpperCase()}`;
    const [order] = await api.db.insert(api.commerceOrders).values({
      orderNumber,
      accessTokenDigest: `booking-access-${suffix}`,
      checkoutSessionId: checkout.id,
      guestEmail: `booking-${suffix}@example.invalid`,
      status: "confirmed",
      paymentState: "paid",
      subtotalAmountMinor: 100_000,
      totalAmountMinor: 100_000,
      shippingAddressSnapshot: { recipientName: "Test Buyer", phone: "+919876543210", addressLine1: "1 Test Street", landmark: "Park", city: "Hanumakonda", stateCode: "KA", postalCode },
    }).returning({ id: api.commerceOrders.id });
    assert.ok(order);
    await api.db.insert(api.commerceOrderItems).values({
      orderId: order.id, productNameSnapshot: "Booking Scent", skuSnapshot: `BOOK-${suffix}`, sizeMlSnapshot: 50,
      unitPriceAmountMinor: 50_000, quantity: 2, lineTotalAmountMinor: 100_000,
    });
    await shipmentsModule.applyShipmentUpdate({ orderId: order.id, status: "packed" }, userId);
    return { orderId: order.id, orderNumber };
  }

  async function shipment(orderId: string) {
    const [row] = await api.db.select().from(api.shipments).where(api.eq(api.shipments.orderId, orderId));
    assert.ok(row);
    return row;
  }

  async function book(orderId: string, courierId = "43", size = parcel) {
    return booking.bookShipment({ orderId, courierId, ...size, expectedUpdatedAt: (await shipment(orderId)).updatedAt.toISOString() }, userId);
  }

  async function cancel(orderId: string) {
    return booking.cancelBooking({ orderId, expectedUpdatedAt: (await shipment(orderId)).updatedAt.toISOString() }, userId);
  }

  const refuses = (message: RegExp) => (error: unknown) => error instanceof refusal && message.test(error.message);
  const count = (name: string) => remote.calls.filter((call) => call === name).length;

  it("books once by road and saves the courier, AWB and link", async () => {
    const { orderId, orderNumber } = await packedOrder();
    assert.deepEqual((await booking.listRoadCouriers({ orderId, ...parcel })).map((courier) => courier.name), ["Road One", "Road Two"]);
    await book(orderId);
    const saved = await shipment(orderId);
    const [order] = [...remote.orders.values()];
    assert.ok(order);
    assert.deepEqual([saved.status, saved.trackingNumber, saved.trackingUrl], ["booked", order.awb, `https://shiprocket.co/tracking/${order.awb}`]);
    assert.equal(order.reference, orderNumber);
    assert.deepEqual(
      [order.body.payment_method, order.body.billing_phone, order.body.billing_state, order.body.sub_total, order.body.weight, order.body.pickup_location],
      ["Prepaid", "9876543210", "Karnataka", 1000, 0.48, "Store"],
    );
    await assert.rejects(book(orderId), refuses(/Mark the parcel packed/));

    await booking.schedulePickup(orderId, userId);
    await assert.rejects(booking.schedulePickup(orderId, userId), refuses(/already requested/));
    const detail = await detailModule.readCommerceOrderDetail(orderNumber, { canManagePayments: false });
    assert.deepEqual(detail?.booking, { stage: "booked", isPickupRequested: true, parcel: null });
    // Bookkeeping stays out of the history staff read.
    assert.deepEqual(detail?.shipmentHistory.map((event) => event.toStatus).sort(), ["booked", "packed"]);
  });

  it("refuses an air courier, an own-rider PIN and a parcel that is not packed", async () => {
    const { orderId } = await packedOrder();
    await assert.rejects(book(orderId, "1"), refuses(/no longer takes this parcel by road/));
    assert.equal(remote.orders.size, 0);
    const manual = await packedOrder(manualPin);
    await assert.rejects(book(manual.orderId), refuses(/not set to Shiprocket/));
  });

  for (const step of ["/orders/create/adhoc", "/courier/assign/awb"]) {
    it(`finishes the same booking when the answer to ${step} is lost`, async () => {
      const { orderId, orderNumber } = await packedOrder();
      remote.lose.add(step);
      await assert.rejects(book(orderId), refuses(/did not answer/));
      const detail = await detailModule.readCommerceOrderDetail(orderNumber, { canManagePayments: false });
      assert.deepEqual(detail?.booking, { stage: "unfinished", isPickupRequested: false, parcel });
      await assert.rejects(book(orderId, "43", { ...parcel, weightGrams: 900 }), refuses(/another weight or size/));
      await book(orderId);
      assert.equal(count("/orders/create/adhoc"), 1);
      assert.equal(count("/courier/assign/awb"), step === "/courier/assign/awb" ? 1 : 1);
      assert.equal((await shipment(orderId)).trackingNumber, [...remote.orders.values()][0]?.awb);
    });
  }

  it("lets only one of two simultaneous bookings through", async () => {
    const { orderId } = await packedOrder();
    const results = await Promise.allSettled([book(orderId), book(orderId)]);
    assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
    assert.equal(count("/orders/create/adhoc"), 1);
  });

  it("frees the parcel when Shiprocket refuses the order", async () => {
    const { orderId, orderNumber } = await packedOrder();
    remote.refuse.set("/orders/create/adhoc", { status: 422, body: { message: "Oops! Invalid Data.", errors: { billing_city: ["City is wrong"] } } });
    await assert.rejects(book(orderId), refuses(/City is wrong/));
    remote.refuse.clear();
    await book(orderId);
    assert.equal([...remote.orders.values()][0]?.reference, `${orderNumber}-2`);
  });

  it("cancels at once when another courier is assigned", async () => {
    const { orderId } = await packedOrder();
    remote.assignedCourier = "1";
    await assert.rejects(book(orderId), refuses(/courier you did not choose/));
    assert.ok([...remote.orders.values()].every((order) => order.isCancelled));
    assert.equal((await shipment(orderId)).status, "packed");
  });

  it("makes staff cancel the booking before the order, the shipment or the AWB changes", async () => {
    const { orderId, orderNumber } = await packedOrder();
    await book(orderId);
    const expectedUpdatedAt = (await shipment(orderId)).updatedAt.toISOString();
    const held = refuses(/Use Cancel booking first/);
    await assert.rejects(cancelModule.cancelPaidOrder({ orderId, expectedUpdatedAt, reason: "Changed mind" }, userId), held);
    await assert.rejects(shipmentsModule.applyShipmentUpdate({ orderId, status: "cancelled", expectedUpdatedAt }, userId), held);
    await assert.rejects(shipmentsModule.applyShipmentUpdate({ orderId, status: "booked", trackingNumber: "OTHER", expectedUpdatedAt }, userId), held);
    await assert.rejects(shipmentsModule.clearShipmentTracking({ orderId, expectedUpdatedAt }, userId), held);

    remote.refuse.set("/orders/cancel", { status: 500, body: {} });
    await assert.rejects(cancel(orderId), refuses(/could not do this/));
    assert.equal((await shipment(orderId)).status, "booked");
    remote.refuse.clear();
    await cancel(orderId);
    const closed = await shipment(orderId);
    assert.deepEqual([closed.status, closed.courier, closed.trackingNumber, closed.trackingUrl], ["cancelled", null, null, null]);

    await shipmentsModule.applyShipmentUpdate({ orderId, status: "packed", expectedUpdatedAt: closed.updatedAt.toISOString() }, userId);
    await book(orderId, "44");
    assert.deepEqual([...remote.orders.values()].map((order) => order.reference), [orderNumber, `${orderNumber}-2`]);
  });

  it("does not send an order whose money is going back, but keeps what the courier did", async () => {
    const refund = async (orderId: string) => {
      const [payment] = await api.db.insert(api.paymentAttempts).values({
        orderId, provider: "cashfree", status: "succeeded", providerOrderId: `cf-order-${orderId}`,
        providerPaymentId: `cf-payment-${orderId}`, idempotencyKey: randomUUID(), amountMinor: 100_000, verifiedAt: new Date(),
      }).returning({ id: api.paymentAttempts.id });
      assert.ok(payment);
      await api.db.insert(api.commerceRefunds).values({
        paymentAttemptId: payment.id, idempotencyKey: randomUUID(), amountMinor: 100_000, reason: "Asked for the money back",
      });
    };
    const doNotSend = refuses(/Do not send this order/);

    const packed = await packedOrder();
    await refund(packed.orderId);
    await assert.rejects(book(packed.orderId), doNotSend);
    assert.deepEqual(remote.calls.filter((call) => call.includes("/orders/create")), []);

    const booked = await packedOrder();
    await book(booked.orderId);
    await refund(booked.orderId);
    await assert.rejects(booking.schedulePickup(booked.orderId, userId), doNotSend);
    const expectedUpdatedAt = (await shipment(booked.orderId)).updatedAt.toISOString();
    await assert.rejects(shipmentsModule.applyShipmentUpdate({ orderId: booked.orderId, status: "shipped", expectedUpdatedAt }, userId), doNotSend);

    // The courier collected it all the same, and Cashfree has paid the refund.
    await api.db.update(api.commerceOrders).set({ paymentState: "refunded" }).where(api.eq(api.commerceOrders.id, booked.orderId));
    remote.tracking = { shipment_status: 18, date: "2027-01-02 09:00:00" };
    await booking.refreshTracking(booked.orderId);
    assert.equal((await shipment(booked.orderId)).status, "shipped");

    // Refunded while Shiprocket was answering: the AWB it gave is still saved.
    const during = await packedOrder();
    let isRefunded = false;
    mock.restoreAll();
    mock.method(globalThis, "fetch", async (...input: Parameters<typeof fetch>) => {
      if (!isRefunded && String(input[0]).includes("/courier/assign/awb")) {
        isRefunded = true;
        await refund(during.orderId);
      }
      return remote.fetch(...input as Parameters<typeof remote.fetch>);
    });
    await book(during.orderId);
    assert.ok(isRefunded);
    const saved = await shipment(during.orderId);
    assert.equal(saved.status, "booked");
    assert.ok(saved.trackingNumber);
    await cancel(during.orderId);
  });

  it("catches up on a parcel whose webhook never came, at most once per half hour", async () => {
    const { orderId } = await packedOrder();
    await book(orderId);
    remote.tracking = { shipment_status: 7, date: "2027-01-04 09:00:00" };
    const start = Date.now();
    const asked = () => remote.calls.filter((call) => call.includes("/courier/track/awb")).length;
    // Other files may have parcels on the way too, so sweep until this one's turn.
    for (let round = 0; round < 50 && (await shipment(orderId)).status !== "delivered"; round += 1) {
      await booking.refreshParcelsOnTheWay(start + round * 31 * 60_000);
    }
    assert.equal((await shipment(orderId)).status, "delivered");
    const before = asked();
    assert.ok(before > 0);
    await booking.refreshParcelsOnTheWay(start);
    assert.equal(asked(), before);
  });

  it("follows the courier forward once per report, from the tracking API only", async () => {
    const { orderId } = await packedOrder();
    await book(orderId);
    const awb = (await shipment(orderId)).trackingNumber;
    assert.ok(awb);
    const { POST } = await import("../app/api/webhooks/parcel-updates/route");
    const send = (body: unknown, token = TOKEN) => POST(new Request("https://app.example.invalid/api/webhooks/parcel-updates", {
      method: "POST", headers: { "x-api-key": token, "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    const message = { awb, current_status: "DELIVERED", shipment_status_id: 7, current_status_id: 7 };

    assert.equal((await send(message, "wrong")).status, 401);
    // The message claims delivery; Shiprocket itself says in transit.
    remote.tracking = { shipment_status: 18, date: "2027-01-02 09:00:00" };
    assert.equal((await send(message)).status, 200);
    assert.equal((await shipment(orderId)).status, "shipped");

    remote.tracking = { shipment_status: 21, date: "2027-01-03 09:00:00" };
    await Promise.all([send(message), send(message)]);
    const failed = await shipment(orderId);
    assert.deepEqual([failed.status, failed.deliveryFailureReason], ["delivery_failed", "The courier could not deliver this parcel."]);

    remote.tracking = { shipment_status: 18, date: "2027-01-03 12:00:00" };
    await booking.refreshTracking(orderId);
    assert.equal((await shipment(orderId)).status, "delivery_failed");
    remote.tracking = { shipment_status: 7, date: "2027-01-04 09:00:00" };
    await booking.refreshTracking(orderId);
    assert.equal((await shipment(orderId)).status, "delivered");

    const events = await api.db.select().from(api.shipmentEvents).where(api.eq(api.shipmentEvents.orderId, orderId));
    const reports = events.filter((event) => event.source !== "manual");
    assert.deepEqual(reports.map((event) => event.toStatus).sort(), ["delivered", "delivery_failed", "delivery_failed", "shipped"]);
    assert.ok(reports.every((event) => event.actorId === null && event.carrierStatusText === "Carrier words"));

    remote.refuse.set("/courier/track/awb", { status: 500, body: {} });
    assert.equal((await send(message)).status, 503);
    assert.equal((await send({ awb: "unknown" })).status, 200);
    const token = process.env.SHIPPING_WEBHOOK_TOKEN;
    delete process.env.SHIPPING_WEBHOOK_TOKEN;
    assert.equal((await send(message)).status, 404);
    process.env.SHIPPING_WEBHOOK_TOKEN = token;
  });
});
