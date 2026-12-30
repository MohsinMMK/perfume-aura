/**
 * Ops order handling against a guarded disposable loopback PostgreSQL
 * database: cancelling a paid order, refunds (repeat, resend, unknown outcome),
 * bottles coming back from returns and RTO parcels, the order list filters,
 * and two people acting at once. Cashfree is a local stand-in for `fetch`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";
import { nextOrderStep, ORDER_STAGES, orderPaymentWord } from "./commerce-fulfilment";

const testDatabaseUrl = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = testDatabaseUrl;

type Api = typeof import("@perfume-aura/db");

type RefundCall = { url: string; idempotencyKey: string | null; body: Record<string, unknown> };

describe("Ops order handling", { concurrency: false }, () => {
  let api: Api;
  let cancelModule: typeof import("./commerce-order-cancel");
  let refundModule: typeof import("./commerce-refunds");
  let returnsModule: typeof import("./commerce-returns");
  let resendModule: typeof import("./commerce-order-resend");
  let shipmentsModule: typeof import("./commerce-shipments");
  let listModule: typeof import("./commerce-order-list");
  let detailModule: typeof import("./commerce-order-detail");
  let refusalModule: typeof import("./commerce-refusal");
  let ownerId: string;
  let staffId: string;

  const realFetch = globalThis.fetch;
  const realConsoleError = console.error;
  const cashfreeVariables = ["CASHFREE_ENV", "CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET"] as const;
  const savedEnvironment = Object.fromEntries(cashfreeVariables.map((name) => [name, process.env[name]]));
  let calls: RefundCall[] = [];
  let respond: (call: RefundCall) => Response | Promise<Response>;

  function accept(call: RefundCall) {
    return Response.json({
      cf_refund_id: `cf-${String(call.body.refund_id)}`,
      refund_status: "PENDING",
      refund_arn: null,
    });
  }

  before(async () => {
    api = (await import("./test-database")).database;
    cancelModule = await import("./commerce-order-cancel");
    refundModule = await import("./commerce-refunds");
    returnsModule = await import("./commerce-returns");
    resendModule = await import("./commerce-order-resend");
    shipmentsModule = await import("./commerce-shipments");
    listModule = await import("./commerce-order-list");
    detailModule = await import("./commerce-order-detail");
    refusalModule = await import("./commerce-refusal");
    await api.seedMainLocation();
    ownerId = `ops-order-owner-${randomUUID()}`;
    staffId = `ops-order-staff-${randomUUID()}`;
    // Capabilities are checked in the server actions, not here, and the
    // database holds one owner at most, so both actors are staff rows.
    await api.db.insert(api.user).values([
      { id: ownerId, name: "Order Owner", email: `${ownerId}@example.invalid`, emailVerified: true, role: "staff" },
      { id: staffId, name: "Order Staff", email: `${staffId}@example.invalid`, emailVerified: true, role: "staff" },
    ]);
    globalThis.fetch = async (input, init) => {
      const call: RefundCall = {
        url: String(input),
        idempotencyKey: new Headers(init?.headers).get("x-idempotency-key"),
        body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {},
      };
      assert.match(call.url, /^https:\/\/sandbox\.cashfree\.com\/pg\/orders\//);
      calls.push(call);
      return respond(call);
    };
  });

  beforeEach(() => {
    calls = [];
    respond = accept;
    process.env.CASHFREE_ENV = "sandbox";
    process.env.CASHFREE_CLIENT_ID = "test-client";
    process.env.CASHFREE_CLIENT_SECRET = "test-only";
    console.error = realConsoleError;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    console.error = realConsoleError;
    for (const name of cashfreeVariables) {
      if (savedEnvironment[name] === undefined) delete process.env[name];
      else process.env[name] = savedEnvironment[name];
    }
    await api.pool.end();
  });

  type SeedOptions = {
    status?: "pending" | "confirmed" | "processing" | "shipped" | "delivered" | "returned";
    paymentState?: "unpaid" | "prepaid_pending" | "paid" | "partially_refunded" | "refunded";
    shipment?: "pending" | "packed" | "booked" | "shipped" | "delivered" | "rto" | "cancelled";
    quantities?: readonly number[];
    hasPayment?: boolean;
  };

  /** A paid order of ₹100 per bottle whose sizes have 3 bottles left on hand. */
  async function seedOrder(options: SeedOptions = {}) {
    const suffix = randomUUID();
    const quantities = options.quantities ?? [2, 1];
    const total = quantities.reduce((sum, quantity) => sum + quantity, 0) * 10_000;
    const variantIds: string[] = [];
    for (const [index] of quantities.entries()) {
      const [product] = await api.db.insert(api.products).values({
        name: `Order Scent ${suffix.slice(0, 8)} ${index}`,
        slug: `order-scent-${suffix}-${index}`,
      }).returning({ id: api.products.id });
      assert.ok(product);
      const [variant] = await api.db.insert(api.productVariants).values({
        productId: product.id,
        sku: `ORD-${suffix}-${index}`,
        sizeMl: 50,
        costCents: 3_000,
        retailCents: 10_000,
        quantityOnHand: 3,
      }).returning({ id: api.productVariants.id });
      assert.ok(variant);
      variantIds.push(variant.id);
    }
    const [cart] = await api.db.insert(api.commerceCarts).values({
      tokenDigest: `ops-order-cart-${suffix}`,
      status: "converted",
      expiresAt: new Date(Date.now() + 3_600_000),
    }).returning({ id: api.commerceCarts.id });
    assert.ok(cart);
    const [checkout] = await api.db.insert(api.checkoutSessions).values({
      cartId: cart.id,
      tokenDigest: `ops-order-checkout-${suffix}`,
      requestId: randomUUID(),
      payloadDigest: `ops-order-payload-${suffix}`,
      status: "completed",
      expiresAt: new Date(Date.now() + 3_600_000),
      completedAt: new Date(),
    }).returning({ id: api.checkoutSessions.id });
    assert.ok(checkout);
    const orderNumber = `PA-ORD-${suffix.slice(0, 13).toUpperCase()}`;
    const [order] = await api.db.insert(api.commerceOrders).values({
      orderNumber,
      accessTokenDigest: `ops-order-access-${suffix}`,
      checkoutSessionId: checkout.id,
      guestEmail: `ops-order-${suffix}@example.invalid`,
      status: options.status ?? "confirmed",
      paymentState: options.paymentState ?? "paid",
      subtotalAmountMinor: total,
      totalAmountMinor: total,
      shippingAddressSnapshot: { postalCode: "400001", phone: "9876543210" },
    }).returning({ id: api.commerceOrders.id });
    assert.ok(order);
    const items = await api.db.insert(api.commerceOrderItems).values(quantities.map((quantity, index) => ({
      orderId: order.id,
      variantId: variantIds[index],
      productNameSnapshot: `Order Scent ${index}`,
      skuSnapshot: `ORD-${suffix}-${index}`,
      sizeMlSnapshot: 50,
      unitPriceAmountMinor: 10_000,
      quantity,
      lineTotalAmountMinor: quantity * 10_000,
    }))).returning({ id: api.commerceOrderItems.id, variantId: api.commerceOrderItems.variantId });
    let paymentAttemptId: string | null = null;
    if (options.hasPayment !== false) {
      const [attempt] = await api.db.insert(api.paymentAttempts).values({
        orderId: order.id,
        provider: "cashfree",
        status: "succeeded",
        providerOrderId: `cf-order-${suffix}`,
        providerPaymentId: `cf-payment-${suffix}`,
        idempotencyKey: randomUUID(),
        amountMinor: total,
        verifiedAt: new Date(),
      }).returning({ id: api.paymentAttempts.id });
      assert.ok(attempt);
      paymentAttemptId = attempt.id;
    }
    if (options.shipment) {
      await api.db.insert(api.shipments).values({
        orderId: order.id,
        status: options.shipment,
        courier: "Delhivery",
        trackingNumber: `AWB-${suffix.slice(0, 8)}`,
      });
    }
    return { orderId: order.id, orderNumber, total, items, variantIds, paymentAttemptId };
  }

  async function shipmentVersion(orderId: string) {
    const [row] = await api.db.select({ updatedAt: api.shipments.updatedAt })
      .from(api.shipments).where(api.eq(api.shipments.orderId, orderId));
    return row?.updatedAt.toISOString();
  }

  async function orderRow(orderId: string) {
    const [row] = await api.db.select().from(api.commerceOrders).where(api.eq(api.commerceOrders.id, orderId));
    assert.ok(row);
    return row;
  }

  async function onHand(variantIds: readonly string[]) {
    return Promise.all(variantIds.map(async (id) => {
      const [row] = await api.db.select({ quantity: api.productVariants.quantityOnHand })
        .from(api.productVariants).where(api.eq(api.productVariants.id, id));
      return row?.quantity;
    }));
  }

  async function refundsOf(orderId: string) {
    const rows = await api.db.select({ refund: api.commerceRefunds }).from(api.commerceRefunds)
      .innerJoin(api.paymentAttempts, api.eq(api.paymentAttempts.id, api.commerceRefunds.paymentAttemptId))
      .where(api.eq(api.paymentAttempts.orderId, orderId))
      .orderBy(api.commerceRefunds.createdAt);
    return rows.map((row) => row.refund);
  }

  async function eventsOf(orderId: string) {
    return api.db.select({
      eventType: api.commerceOrderEvents.eventType,
      fromStatus: api.commerceOrderEvents.fromStatus,
      toStatus: api.commerceOrderEvents.toStatus,
      actorId: api.commerceOrderEvents.actorId,
      id: api.commerceOrderEvents.id,
    }).from(api.commerceOrderEvents)
      .where(api.eq(api.commerceOrderEvents.orderId, orderId))
      .orderBy(api.commerceOrderEvents.createdAt);
  }

  async function auditOf(targetId: string) {
    return api.db.select({
      action: api.opsAuditEvents.action,
      actorUserId: api.opsAuditEvents.actorUserId,
      metadata: api.opsAuditEvents.metadata,
    }).from(api.opsAuditEvents)
      .where(api.eq(api.opsAuditEvents.targetId, targetId))
      .orderBy(api.opsAuditEvents.occurredAt);
  }

  async function cancel(orderId: string, reason = "Customer changed their mind") {
    return cancelModule.cancelPaidOrder(
      { orderId, reason, expectedUpdatedAt: await shipmentVersion(orderId) },
      ownerId,
    );
  }

  const isRefusal = (message: RegExp) => (error: unknown) =>
    error instanceof refusalModule.CommerceRefusal && message.test(error.message);

  const refundInput = (orderId: string, amount: number, requestKey = randomUUID(), reason = "Damaged bottle") =>
    ({ orderId, amount, requestKey, reason });

  /** Settles both calls and returns how each ended. */
  async function race<A, B>(first: () => Promise<A>, second: () => Promise<B>) {
    const results = await Promise.allSettled([first(), second()]);
    return {
      results,
      fulfilled: results.filter((result) => result.status === "fulfilled").length,
      rejected: results.flatMap((result) => (result.status === "rejected" ? [result.reason as unknown] : [])),
    };
  }

  describe("cancelling a paid order", () => {
    it("cancels the order and shipment, restocks every bottle and requests the full refund once", async () => {
      const seeded = await seedOrder({ status: "processing", shipment: "booked" });
      const refundId = await cancel(seeded.orderId);
      assert.ok(refundId);

      const order = await orderRow(seeded.orderId);
      assert.equal(order.status, "cancelled");
      assert.ok(order.cancelledAt instanceof Date);
      assert.equal(order.paymentState, "paid", "only the provider's confirmation changes payment state");
      const [shipment] = await api.db.select().from(api.shipments).where(api.eq(api.shipments.orderId, seeded.orderId));
      assert.equal(shipment?.status, "cancelled");
      const shipmentEvents = await api.db.select().from(api.shipmentEvents)
        .where(api.eq(api.shipmentEvents.orderId, seeded.orderId));
      assert.deepEqual(
        shipmentEvents.map(({ fromStatus, toStatus, actorId }) => ({ fromStatus, toStatus, actorId })),
        [{ fromStatus: "booked", toStatus: "cancelled", actorId: ownerId }],
      );
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      const movements = await api.db.select().from(api.stockMovements)
        .where(api.inArray(api.stockMovements.refId, seeded.items.map((item) => item.id)));
      assert.equal(movements.length, 2);
      for (const movement of movements) {
        assert.equal(movement.type, "return");
        assert.equal(movement.createdBy, ownerId);
      }

      const [refund, ...others] = await refundsOf(seeded.orderId);
      assert.equal(others.length, 0);
      assert.equal(refund?.id, refundId);
      assert.equal(refund?.amountMinor, seeded.total);
      assert.equal(refund?.status, "requested");
      assert.equal(refund?.reason, "Order cancelled: Customer changed their mind");
      assert.equal(calls.length, 0, "Cashfree is called only after the cancellation commits");

      const events = await eventsOf(seeded.orderId);
      const cancelled = events.find((event) => event.eventType === "cancelled");
      assert.deepEqual(
        { from: cancelled?.fromStatus, to: cancelled?.toStatus, actorId: cancelled?.actorId },
        { from: "processing", to: "cancelled", actorId: ownerId },
      );
      assert.equal(events.find((event) => event.eventType === "refund_requested")?.actorId, ownerId);
      const mail = await api.db.select({ kind: api.notificationOutbox.kind }).from(api.notificationOutbox)
        .where(api.eq(api.notificationOutbox.orderEventId, cancelled!.id));
      assert.deepEqual(mail, [{ kind: "order_cancelled" }]);
      const audit = await auditOf(seeded.orderId);
      assert.deepEqual(audit, [{
        action: "commerce.order.cancelled",
        actorUserId: ownerId,
        metadata: {
          order_number: seeded.orderNumber,
          from_status: "processing",
          from_shipment_status: "booked",
          reason: "Customer changed their mind",
          restocked_bottles: 3,
          refund_paise: seeded.total,
        },
      }]);

      await assert.rejects(cancel(seeded.orderId), isRefusal(/already cancelled/));
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      assert.equal((await refundsOf(seeded.orderId)).length, 1);
    });

    it("refunds only what is left, and nothing after a full refund", async () => {
      const partly = await seedOrder();
      const { refundId } = await refundModule.prepareRefund(refundInput(partly.orderId, 10_000), ownerId);
      await api.db.update(api.commerceRefunds).set({ status: "succeeded" }).where(api.eq(api.commerceRefunds.id, refundId));
      await api.db.update(api.commerceOrders).set({ paymentState: "partially_refunded" })
        .where(api.eq(api.commerceOrders.id, partly.orderId));
      const rest = await cancel(partly.orderId);
      assert.ok(rest);
      assert.deepEqual((await refundsOf(partly.orderId)).map((refund) => refund.amountMinor), [10_000, 20_000]);

      const refunded = await seedOrder({ paymentState: "refunded" });
      await api.db.insert(api.commerceRefunds).values({
        paymentAttemptId: refunded.paymentAttemptId!,
        idempotencyKey: randomUUID(),
        status: "succeeded",
        amountMinor: refunded.total,
        reason: "Refunded before",
      });
      assert.equal(await cancel(refunded.orderId), null);
      assert.equal((await orderRow(refunded.orderId)).status, "cancelled");
    });

    it("refuses after dispatch, before payment, from a stale page, and without Cashfree", async () => {
      for (const [options, message] of [
        [{ status: "shipped", shipment: "shipped" }, /has not shipped/],
        [{ status: "delivered", shipment: "delivered" }, /has not shipped/],
        [{ status: "pending", paymentState: "prepaid_pending" }, /has not shipped/],
        [{ hasPayment: false }, /No captured Cashfree payment/],
      ] as const satisfies ReadonlyArray<readonly [SeedOptions, RegExp]>) {
        const seeded = await seedOrder(options);
        const before = await orderRow(seeded.orderId);
        await assert.rejects(cancel(seeded.orderId), isRefusal(message));
        assert.deepEqual(await orderRow(seeded.orderId), before);
        assert.deepEqual(await onHand(seeded.variantIds), [3, 3]);
      }

      const stale = await seedOrder({ status: "processing", shipment: "packed" });
      await assert.rejects(
        cancelModule.cancelPaidOrder(
          { orderId: stale.orderId, reason: "Customer asked", expectedUpdatedAt: new Date(0).toISOString() },
          ownerId,
        ),
        isRefusal(/changed since you opened it/),
      );

      delete process.env.CASHFREE_CLIENT_SECRET;
      const unconfigured = await seedOrder();
      await assert.rejects(cancel(unconfigured.orderId), isRefusal(/not set up/));
      assert.equal((await orderRow(unconfigured.orderId)).status, "confirmed");
    });

    it("lets one of two simultaneous cancels through", async () => {
      const seeded = await seedOrder();
      const outcome = await race(() => cancel(seeded.orderId), () => cancel(seeded.orderId));
      assert.equal(outcome.fulfilled, 1);
      assert.ok(isRefusal(/already cancelled/)(outcome.rejected[0]));
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      assert.equal((await refundsOf(seeded.orderId)).length, 1);
    });

    it("never both cancels and ships an order", async () => {
      for (let round = 0; round < 4; round += 1) {
        const seeded = await seedOrder({ status: "processing", shipment: "booked" });
        const version = await shipmentVersion(seeded.orderId);
        const outcome = await race(
          () => cancelModule.cancelPaidOrder({ orderId: seeded.orderId, reason: "Customer asked", expectedUpdatedAt: version }, ownerId),
          () => shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "shipped", expectedUpdatedAt: version }, staffId),
        );
        assert.equal(outcome.fulfilled, 1);
        const order = await orderRow(seeded.orderId);
        const isCancelled = order.status === "cancelled";
        assert.ok(isCancelled || order.status === "shipped");
        assert.deepEqual(await onHand(seeded.variantIds), isCancelled ? [5, 4] : [3, 3]);
        assert.equal((await refundsOf(seeded.orderId)).length, isCancelled ? 1 : 0);
      }
    });

    it("does not deadlock with orders sharing the same bottles", async () => {
      const first = await seedOrder();
      const second = await seedOrder();
      // Both orders hold both sizes, listed in opposite order.
      await api.db.update(api.commerceOrderItems).set({ variantId: first.variantIds[1] })
        .where(api.eq(api.commerceOrderItems.id, second.items[0]!.id));
      await api.db.update(api.commerceOrderItems).set({ variantId: first.variantIds[0] })
        .where(api.eq(api.commerceOrderItems.id, second.items[1]!.id));
      const outcome = await race(() => cancel(first.orderId), () => cancel(second.orderId));
      assert.deepEqual(outcome.rejected, []);
      assert.deepEqual(await onHand(first.variantIds), [3 + 2 + 1, 3 + 1 + 2]);
    });

    it("keeps a cancelled order's shipment closed and still lets its money be refunded", async () => {
      const seeded = await seedOrder({ status: "processing", shipment: "packed" });
      const refundId = await cancel(seeded.orderId);
      await assert.rejects(
        async () => shipmentsModule.applyShipmentUpdate(
          { orderId: seeded.orderId, status: "packed", expectedUpdatedAt: await shipmentVersion(seeded.orderId) },
          staffId,
        ),
        isRefusal(/order is cancelled/),
      );
      await assert.rejects(refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId), isRefusal(/nothing left/));
      await api.db.update(api.commerceRefunds).set({ status: "failed" }).where(api.eq(api.commerceRefunds.id, refundId!));
      const detail = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: true });
      assert.equal(detail?.payment?.refundableAmountMinor, seeded.total);
      assert.equal(detail?.canCancel, false);
      const again = await refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total), ownerId);
      assert.equal(again.isRepeat, false);
    });
  });

  describe("cancelled orders that still hold money", () => {
    const isListed = async (orderNumber: string) => (await api.db.select({ id: api.commerceOrders.id })
      .from(api.commerceOrders)
      .where(api.and(api.eq(api.commerceOrders.orderNumber, orderNumber), listModule.isRefundDue))).length === 1;

    it("lists one until Cashfree has its refund, then keeps the order cancelled", async () => {
      const seeded = await seedOrder();
      assert.equal(await isListed(seeded.orderNumber), false, "a live paid order owes nothing");
      await api.db.update(api.commerceOrders).set({ status: "cancelled", cancelledAt: new Date() })
        .where(api.eq(api.commerceOrders.id, seeded.orderId));
      assert.equal(await isListed(seeded.orderNumber), true);
      assert.ok(await listModule.readRefundsDueCount() >= 1);
      respond = async (call) => accept(call);
      const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total), ownerId);
      assert.equal(await isListed(seeded.orderNumber), true, "a saved refund Cashfree never got is still owed");
      const row = async (canManagePayments = true) => (await listModule.readCommerceOrders({
        page: 1, canManagePayments, search: seeded.orderNumber,
      })).items[0];
      const saved = await row();
      assert.ok(saved?.paymentState);
      assert.equal(orderPaymentWord({ ...saved, paymentState: saved.paymentState }).label, "Refund to send");
      assert.deepEqual(nextOrderStep(saved), { kind: "order", task: "refund", label: "Send refund" });
      const due = await listModule.readCommerceOrders({ page: 1, canManagePayments: true, payment: "refund_due", search: seeded.orderNumber });
      assert.deepEqual(due.items.map((item) => item.orderNumber), [seeded.orderNumber]);
      const staffRow = await row(false);
      assert.deepEqual(
        [staffRow?.paymentState, staffRow?.totalAmountMinor, staffRow?.isRefundDue, staffRow?.isRefundOnItsWay],
        [null, null, null, null],
      );
      assert.ok(staffRow);
      assert.equal(nextOrderStep(staffRow), null, "staff are not told that money is owed");

      assert.equal(await refundModule.sendRefund(refundId), "accepted");
      assert.equal(await isListed(seeded.orderNumber), false);
      const sent = await row();
      assert.ok(sent?.paymentState);
      assert.equal(orderPaymentWord({ ...sent, paymentState: sent.paymentState }).label, "Refund on its way");
      assert.equal(nextOrderStep(sent), null);
      await api.db.update(api.commerceRefunds).set({ status: "failed" }).where(api.eq(api.commerceRefunds.id, refundId));
      assert.equal(await isListed(seeded.orderNumber), true, "a failed refund is owed again");
      assert.equal((await orderRow(seeded.orderId)).status, "cancelled");
    });

    it("lists a late payment Cashfree has not confirmed", async () => {
      const seeded = await seedOrder();
      await api.db.update(api.commerceOrders).set({ status: "cancelled", paymentState: "failed", cancelledAt: new Date() })
        .where(api.eq(api.commerceOrders.id, seeded.orderId));
      await api.db.update(api.paymentAttempts).set({ status: "cancelled", providerPaymentId: null, verifiedAt: null })
        .where(api.eq(api.paymentAttempts.orderId, seeded.orderId));
      const flag = async () => (await detailModule.readCommerceOrderDetail(
        seeded.orderNumber, { canManagePayments: true },
      ))?.payment?.hasUnconfirmedLatePayment;
      assert.equal(await isListed(seeded.orderNumber), false, "an unpaid order owes nothing");
      assert.equal(await flag(), false);
      await api.db.update(api.paymentAttempts).set({ lastReconciliationErrorCode: "late_payment_unconfirmed" })
        .where(api.eq(api.paymentAttempts.orderId, seeded.orderId));
      assert.equal(await isListed(seeded.orderNumber), true);
      assert.equal(await flag(), true);
    });

    it("shows a second payment only to people who manage payments", async () => {
      const seeded = await seedOrder();
      const read = async (canManagePayments: boolean) => {
        const detail = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments });
        assert.ok(detail);
        return detail;
      };
      assert.equal((await read(true)).payment?.hasSecondPayment, false);
      const before = await read(true);
      const [attempt] = await api.db.select({ id: api.paymentAttempts.id }).from(api.paymentAttempts)
        .where(api.eq(api.paymentAttempts.orderId, seeded.orderId));
      await api.db.insert(api.commerceOrderEvents).values({
        orderId: seeded.orderId,
        eventType: "second_payment_received",
        idempotencyKey: `second-payment-received:${attempt?.id}:cf-second`,
      });
      const after = await read(true);
      assert.equal(after.payment?.hasSecondPayment, true);
      assert.equal(after.payment?.refundableAmountMinor, before.payment?.refundableAmountMinor, "Ops cannot refund it");
      assert.equal(after.history.filter((line) => line.text === "Customer paid a second time").length, 1);
      const staff = await read(false);
      assert.equal(staff.payment, null);
      assert.doesNotMatch(JSON.stringify([staff.history, staff.events]), /second/);
      assert.equal(await isListed(seeded.orderNumber), false);
    });
  });

  describe("refunds", () => {
    it("records who asked before calling Cashfree, within its field limits", async () => {
      const seeded = await seedOrder();
      respond = async (call) => {
        const [saved] = await refundsOf(seeded.orderId);
        assert.equal(saved?.status, "requested", "the request is durable before the provider call");
        return accept(call);
      };
      const input = refundInput(seeded.orderId, 12_345);
      const { refundId } = await refundModule.prepareRefund(input, ownerId);
      assert.equal(await refundModule.sendRefund(refundId), "accepted");

      const [call] = calls;
      assert.equal(calls.length, 1);
      // The storefront finishes unsent refunds with this exact request, and
      // `payment-lifecycle.integration.test.ts` pins the same one.
      assert.deepEqual(call?.body, {
        refund_amount: 123.45,
        refund_id: api.cashfreeRefundReference(input.requestKey),
        refund_note: "Damaged bottle",
        refund_speed: "STANDARD",
      });
      assert.ok(String(call?.body.refund_id).length <= 40);
      assert.equal(call?.idempotencyKey, input.requestKey);
      const [refund] = await refundsOf(seeded.orderId);
      assert.equal(refund?.status, "processing");
      assert.equal(refund?.providerRefundId, `cf-${api.cashfreeRefundReference(input.requestKey)}`);
      const events = await eventsOf(seeded.orderId);
      assert.deepEqual(events.map(({ eventType, actorId }) => ({ eventType, actorId })), [
        { eventType: "refund_requested", actorId: ownerId },
        { eventType: "refund_processing", actorId: null },
      ]);
      assert.deepEqual(await auditOf(refundId), [{
        action: "commerce.refund.requested",
        actorUserId: ownerId,
        metadata: { order_number: seeded.orderNumber, amount_paise: 12_345, reason: "Damaged bottle" },
      }]);
    });

    it("treats a repeated form as one refund and refuses a changed one", async () => {
      const seeded = await seedOrder();
      const input = refundInput(seeded.orderId, 5_000);
      const outcome = await race(
        () => refundModule.prepareRefund(input, ownerId),
        () => refundModule.prepareRefund(input, ownerId),
      );
      assert.deepEqual(outcome.rejected, []);
      assert.equal((await refundsOf(seeded.orderId)).length, 1);
      await assert.rejects(
        refundModule.prepareRefund({ ...input, amount: 6_000 }, ownerId),
        isRefusal(/already sent a different refund/),
      );
      const other = await seedOrder();
      await assert.rejects(
        refundModule.prepareRefund({ ...input, orderId: other.orderId }, ownerId),
        isRefusal(/already sent a different refund/),
      );
    });

    it("tells a repeated form what became of the refund, not that it worked", async () => {
      console.error = () => undefined;
      const seeded = await seedOrder();
      const input = refundInput(seeded.orderId, 5_000);
      const { refundId } = await refundModule.prepareRefund(input, ownerId);
      const outcomeOfRepeat = async () => {
        const repeat = await refundModule.prepareRefund(input, ownerId);
        assert.deepEqual(repeat, { refundId, isRepeat: true });
        return refundModule.readRefundOutcome(repeat.refundId);
      };
      assert.equal(await outcomeOfRepeat(), "unknown", "the first try is still being sent");

      respond = () => new Response("upstream error", { status: 502 });
      await refundModule.sendRefund(refundId);
      assert.equal(await outcomeOfRepeat(), "unknown");

      respond = accept;
      await refundModule.sendRefund(refundId);
      assert.equal(await outcomeOfRepeat(), "accepted");
      const settle = (status: "succeeded" | "failed") =>
        api.db.update(api.commerceRefunds).set({ status }).where(api.eq(api.commerceRefunds.id, refundId));
      await settle("succeeded");
      assert.equal(await outcomeOfRepeat(), "accepted");
      await settle("failed");
      assert.equal(await outcomeOfRepeat(), "failed");
    });

    it("never refunds more than was paid, even from two screens at once", async () => {
      const seeded = await seedOrder();
      const outcome = await race(
        () => refundModule.prepareRefund(refundInput(seeded.orderId, 20_000), ownerId),
        () => refundModule.prepareRefund(refundInput(seeded.orderId, 20_000), ownerId),
      );
      assert.equal(outcome.fulfilled, 1);
      assert.ok(isRefusal(/more than what is left/)(outcome.rejected[0]));
      const unpaid = await seedOrder({ status: "pending", paymentState: "unpaid", hasPayment: false });
      await assert.rejects(refundModule.prepareRefund(refundInput(unpaid.orderId, 100), ownerId), isRefusal(/Only a paid order/));
    });

    it("keeps an unknown outcome reserved and sends it again under the same key", async () => {
      console.error = () => undefined;
      const seeded = await seedOrder();
      respond = () => new Response("upstream error", { status: 502 });
      const input = refundInput(seeded.orderId, seeded.total);
      const { refundId } = await refundModule.prepareRefund(input, ownerId);
      assert.equal(await refundModule.sendRefund(refundId), "unknown");
      const [unknown] = await refundsOf(seeded.orderId);
      assert.equal(unknown?.status, "processing");
      assert.equal(unknown?.providerStatus, "REQUEST_UNKNOWN");
      await assert.rejects(refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId), isRefusal(/nothing left/));
      const waiting = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: true });
      assert.equal(waiting?.payment?.refunds[0]?.canResend, true);

      respond = accept;
      await refundModule.prepareRefundResend(refundId, ownerId);
      assert.equal(await refundModule.sendRefund(refundId), "accepted");
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[1]?.body, calls[0]?.body);
      assert.equal(calls[1]?.idempotencyKey, calls[0]?.idempotencyKey);
      assert.equal((await refundsOf(seeded.orderId)).length, 1);
      assert.deepEqual((await auditOf(refundId)).map((row) => [row.action, row.actorUserId]), [
        ["commerce.refund.requested", ownerId],
        ["commerce.refund.resent", ownerId],
      ]);
      await assert.rejects(refundModule.prepareRefundResend(refundId, ownerId), isRefusal(/already has this refund/));
    });

    describe("a refund Cashfree refuses", () => {
      // The body Cashfree's sandbox gave on 2026-12-31 for a server not on its IP list.
      const refuse = () => Response.json(
        { code: "ip_not_whitelisted", message: "The IP address is not on the whitelist.", type: "authentication_error" },
        { status: 403 },
      );
      const missing = () => Response.json(
        { code: "refund_not_found", message: "Refund does not exist", type: "invalid_request_error" },
        { status: 404 },
      );
      const isLookup = (call: RefundCall) => call.body.refund_id === undefined;

      it("fails when Cashfree confirms it has none, and frees the amount for a new one", async () => {
        console.error = () => undefined;
        const seeded = await seedOrder();
        const input = refundInput(seeded.orderId, seeded.total);
        const { refundId } = await refundModule.prepareRefund(input, ownerId);
        respond = (call) => isLookup(call) ? missing() : refuse();
        assert.equal(await refundModule.sendRefund(refundId), "failed");
        assert.equal(calls.length, 2);
        assert.equal(calls[1]?.url, `${calls[0]?.url}/${String(calls[0]?.body.refund_id)}`);
        const [refused] = await refundsOf(seeded.orderId);
        assert.equal(refused?.status, "failed");
        assert.equal(refused?.providerStatus, "REFUSED");
        await assert.rejects(refundModule.prepareRefundResend(refundId, ownerId));

        respond = accept;
        const next = await refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total), ownerId);
        assert.equal(await refundModule.sendRefund(next.refundId), "accepted");
      });

      it("stays reserved when Cashfree has it, cannot say, or is only busy", async () => {
        console.error = () => undefined;
        const answers: Array<[() => Response, () => Response]> = [
          [refuse, () => Response.json({ refund_status: "SUCCESS" })],
          [refuse, () => new Response("upstream error", { status: 502 })],
          [refuse, refuse],
          [() => Response.json({ code: "request_already_in_progress" }, { status: 409 }), missing],
          [() => Response.json({ code: "rate_limited" }, { status: 429 }), missing],
          [() => new Response("not json", { status: 400 }), missing],
        ];
        for (const [send, lookup] of answers) {
          const seeded = await seedOrder();
          const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId);
          respond = (call) => isLookup(call) ? lookup() : send();
          assert.equal(await refundModule.sendRefund(refundId), "unknown");
          const [refund] = await refundsOf(seeded.orderId);
          assert.equal(refund?.providerStatus, "REQUEST_UNKNOWN");
        }
      });
    });

    it("never reopens a refund that settled while its answer was in flight", async () => {
      console.error = () => undefined;
      for (const fail of [true, false]) {
        const seeded = await seedOrder();
        const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId);
        respond = async (call) => {
          await api.db.update(api.commerceRefunds).set({ status: "succeeded", providerRefundId: `cf-settled-${refundId}` })
            .where(api.eq(api.commerceRefunds.id, refundId));
          return fail ? new Response("late", { status: 500 }) : accept(call);
        };
        await refundModule.sendRefund(refundId);
        const [refund] = await refundsOf(seeded.orderId);
        assert.equal(refund?.status, "succeeded");
        assert.equal(refund?.providerRefundId, `cf-settled-${refundId}`);
      }
    });

    it("reads rupees exactly and refuses anything else", () => {
      const parse = (amount: string) => refundModule.refundRequestSchema.safeParse({
        orderId: randomUUID(), requestKey: randomUUID(), amount, reason: "Damaged bottle",
      });
      for (const [typed, paise] of [["499", 49_900], ["1.15", 115], ["0.5", 50], [" 10.00 ", 1_000]] as const) {
        const parsed = parse(typed);
        assert.equal(parsed.success && parsed.data.amount, paise, typed);
      }
      for (const typed of ["", "0", "-5", "1.005", "1e3", "abc", "1,000"]) {
        assert.equal(parse(typed).success, false, typed);
      }
    });
  });

  describe("a full refund on its way", () => {
    it("stops the parcel at once, and lets it go again when the refund fails", async () => {
      const seeded = await seedOrder();
      const staffRow = async (canManagePayments: boolean) => {
        const row = (await listModule.readCommerceOrders({ page: 1, canManagePayments, search: seeded.orderNumber })).items[0];
        assert.ok(row);
        return row;
      };
      const isToPack = async () => (await listModule.readCommerceOrders({
        page: 1, canManagePayments: false, search: seeded.orderNumber, stage: "to_pack",
      })).items.length === 1;
      const pack = async () => shipmentsModule.applyShipmentUpdate({
        orderId: seeded.orderId, status: "packed", expectedUpdatedAt: await shipmentVersion(seeded.orderId),
      }, staffId);

      const part = await refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId);
      assert.deepEqual([await isToPack(), (await staffRow(false)).canSend], [true, true], "part of the money back does not stop it");
      const rest = await refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total - 100), ownerId);
      assert.deepEqual([await isToPack(), (await staffRow(false)).canSend], [false, false]);
      assert.equal((await staffRow(false)).isRefundDue, null);
      await assert.rejects(pack(), isRefusal(/^Do not send this order/));

      await api.db.update(api.commerceRefunds).set({ status: "failed" }).where(api.eq(api.commerceRefunds.id, rest.refundId));
      assert.deepEqual([await isToPack(), (await staffRow(false)).canSend], [true, true]);
      await pack();

      // The whole amount is asked for again: the packed order can only be cancelled.
      await refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total - 100), ownerId);
      assert.equal((await staffRow(true)).canSend, false);
      assert.equal(await cancel(seeded.orderId), null, "nothing is left to refund");
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      assert.ok(part.refundId);
    });

    it("never both ships an order and refunds all of it unseen", async () => {
      const seeded = await seedOrder({ shipment: "booked" });
      const expectedUpdatedAt = await shipmentVersion(seeded.orderId);
      const outcome = await race(
        () => refundModule.prepareRefund(refundInput(seeded.orderId, seeded.total), ownerId),
        () => shipmentsModule.applyShipmentUpdate({ orderId: seeded.orderId, status: "shipped", expectedUpdatedAt }, staffId),
      );
      if (outcome.fulfilled === 1) assert.ok(isRefusal(/^Do not send this order/)(outcome.rejected[0]));
      // Shipping first is honest: the refund is then a choice made about a parcel on its way.
      else assert.equal((await orderRow(seeded.orderId)).status, "shipped");
    });
  });

  describe("bottles coming back", () => {
    async function seedReturn(status: "requested" | "approved" = "approved") {
      const seeded = await seedOrder({ status: "delivered", shipment: "delivered" });
      const [created] = await api.db.insert(api.commerceReturns).values({
        orderId: seeded.orderId, status, reason: "Leaking bottle",
      }).returning({ id: api.commerceReturns.id });
      assert.ok(created);
      await api.db.insert(api.commerceReturnItems).values({
        returnId: created.id, orderItemId: seeded.items[0]!.id, quantity: 2,
      });
      return { ...seeded, returnId: created.id, itemId: seeded.items[0]!.id };
    }

    const receive = (returnId: string, sellable: Record<string, number>) => returnsModule.updateReturnStatus(
      { returnId, expectedStatus: "approved", status: "received", sellable },
      staffId,
    );

    it("restocks only the sellable bottles of a received return, once", async () => {
      const seeded = await seedReturn();
      await assert.rejects(receive(seeded.returnId, {}), isRefusal(/fit to sell/));
      await assert.rejects(receive(seeded.returnId, { [seeded.itemId]: 3 }), isRefusal(/fit to sell/));
      await assert.rejects(receive(seeded.returnId, { [seeded.itemId]: 1, [randomUUID()]: 1 }), isRefusal(/does not belong/));
      assert.deepEqual(await onHand(seeded.variantIds), [3, 3]);

      const outcome = await race(
        () => receive(seeded.returnId, { [seeded.itemId]: 1 }),
        () => receive(seeded.returnId, { [seeded.itemId]: 1 }),
      );
      assert.equal(outcome.fulfilled, 1);
      assert.ok(isRefusal(/changed after the page loaded/)(outcome.rejected[0]));
      assert.deepEqual(await onHand(seeded.variantIds), [4, 3]);
      const [item] = await api.db.select().from(api.commerceReturnItems)
        .where(api.eq(api.commerceReturnItems.returnId, seeded.returnId));
      assert.equal(item?.receivedQuantity, 2, "every returned bottle arrived; one is not sellable");
      assert.deepEqual(await auditOf(seeded.returnId), [{
        action: "commerce.return.status_updated",
        actorUserId: staffId,
        metadata: {
          order_number: seeded.orderNumber,
          from_status: "approved",
          to_status: "received",
          resolution_recorded: false,
          restocked_bottles: 1,
        },
      }]);
    });

    it("moves no stock for other steps and explains refusals", async () => {
      const seeded = await seedReturn("requested");
      const move = (expectedStatus: "requested" | "approved", status: "approved" | "received" | "refunded") =>
        returnsModule.updateReturnStatus({ returnId: seeded.returnId, expectedStatus, status, sellable: {} }, staffId);
      await assert.rejects(move("requested", "received"), isRefusal(/cannot move from requested to received/));
      await move("requested", "approved");
      await receive(seeded.returnId, { [seeded.itemId]: 0 });
      assert.deepEqual(await onHand(seeded.variantIds), [3, 3]);
      await assert.rejects(
        returnsModule.updateReturnStatus({ returnId: seeded.returnId, expectedStatus: "received", status: "refunded", sellable: {} }, staffId),
        isRefusal(/only after Cashfree confirms/),
      );

      // The delivery charge is kept, so a confirmed partial refund settles it.
      const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId);
      await api.db.update(api.commerceOrders).set({ paymentState: "partially_refunded" })
        .where(api.eq(api.commerceOrders.id, seeded.orderId));
      const settle = () => returnsModule.updateReturnStatus(
        { returnId: seeded.returnId, expectedStatus: "received", status: "refunded", sellable: {} }, staffId);
      await assert.rejects(settle(), isRefusal(/only after Cashfree confirms/));
      await api.db.update(api.commerceRefunds).set({ status: "succeeded" }).where(api.eq(api.commerceRefunds.id, refundId));
      await settle();
      const mail = await api.db.select({ kind: api.notificationOutbox.kind }).from(api.notificationOutbox)
        .innerJoin(api.commerceOrderEvents, api.eq(api.commerceOrderEvents.id, api.notificationOutbox.orderEventId))
        .where(api.eq(api.commerceOrderEvents.orderId, seeded.orderId));
      assert.deepEqual(mail.map((row) => row.kind).filter((kind) => kind.startsWith("return_")).sort(), ["return_approved", "return_received"]);
    });

    it("refuses the money for a bottle that came back unfit, and tells the customer why", async () => {
      const seeded = await seedReturn();
      await receive(seeded.returnId, { [seeded.itemId]: 0 });
      const refuse = () => returnsModule.updateReturnStatus({
        returnId: seeded.returnId, expectedStatus: "received", status: "rejected", sellable: {}, resolutionNotes: "The bottle was used.",
      }, staffId);
      // Not while its refund is on its way; again once that refund has failed.
      const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, 100), ownerId);
      await assert.rejects(refuse(), isRefusal(/A refund was already sent for this return/));
      await api.db.update(api.commerceRefunds).set({ status: "failed" }).where(api.eq(api.commerceRefunds.id, refundId));
      await refuse();
      const [saved] = await api.db.select().from(api.commerceReturns).where(api.eq(api.commerceReturns.id, seeded.returnId));
      assert.deepEqual([saved?.status, saved?.resolutionNotes, saved?.resolvedAt !== null], ["rejected", "The bottle was used.", true]);
      assert.deepEqual(await onHand(seeded.variantIds), [3, 3]);
    });

    it("receives an RTO parcel once and never restocks more than was sold", async () => {
      const seeded = await seedOrder({ status: "returned", shipment: "rto" });
      const [first, second] = seeded.items;
      const sellable = { [first!.id]: 2, [second!.id]: 0 };
      const outcome = await race(
        () => returnsModule.receiveReturnedParcel({ orderId: seeded.orderId, sellable }, staffId),
        () => returnsModule.receiveReturnedParcel({ orderId: seeded.orderId, sellable }, staffId),
      );
      assert.equal(outcome.fulfilled, 1);
      assert.ok(isRefusal(/already received back/)(outcome.rejected[0]));
      assert.deepEqual(await onHand(seeded.variantIds), [5, 3]);
      const detail = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: false });
      assert.equal(detail?.awaitsParcel, false);
      assert.ok(detail?.events.some((event) => event.eventType === "parcel_received_back" && event.actorName === "Order Staff"));
      assert.equal(detail?.payment, null);

      const returned = await seedReturn();
      await receive(returned.returnId, { [returned.itemId]: 2 });
      await api.db.update(api.shipments).set({ status: "rto" }).where(api.eq(api.shipments.orderId, returned.orderId));
      const all = { [returned.items[0]!.id]: 2, [returned.items[1]!.id]: 1 };
      const result = await refusalModule.runCommerceChange(() =>
        returnsModule.receiveReturnedParcel({ orderId: returned.orderId, sellable: all }, staffId));
      assert.equal(!result.ok && result.error, "More bottles would go back to stock than were sold.");
      assert.deepEqual(await onHand(returned.variantIds), [5, 3], "a refusal restocks nothing");

      const shipped = await seedOrder({ status: "shipped", shipment: "shipped" });
      await assert.rejects(
        returnsModule.receiveReturnedParcel({ orderId: shipped.orderId, sellable: {} }, staffId),
        isRefusal(/coming back to the shop/),
      );
    });

    it("skips a bottle whose size was deleted", async () => {
      const seeded = await seedOrder({ status: "returned", shipment: "rto" });
      await api.db.update(api.commerceOrderItems).set({ variantId: null })
        .where(api.eq(api.commerceOrderItems.id, seeded.items[0]!.id));
      await returnsModule.receiveReturnedParcel(
        { orderId: seeded.orderId, sellable: { [seeded.items[0]!.id]: 2, [seeded.items[1]!.id]: 1 } },
        staffId,
      );
      assert.deepEqual(await onHand(seeded.variantIds), [3, 4]);
      assert.equal((await auditOf(seeded.orderId))[0]?.metadata.restocked_bottles, 1);
    });
  });

  describe("order list", () => {
    it("filters by stage and payment, and pages past the first screen", async () => {
      const seeds = {
        fresh: await seedOrder(),
        repack: await seedOrder({ status: "processing", shipment: "cancelled", paymentState: "partially_refunded" }),
        refunded: await seedOrder({ paymentState: "refunded" }),
        packed: await seedOrder({ status: "processing", shipment: "packed" }),
        shipped: await seedOrder({ status: "shipped", shipment: "shipped" }),
        pending: await seedOrder({ status: "pending", paymentState: "prepaid_pending", hasPayment: false }),
      };
      const mine = new Set(Object.values(seeds).map((seed) => seed.orderNumber));
      type ListInput = Parameters<typeof listModule.readCommerceOrders>[0];
      const list = async (filter: Partial<ListInput>) => {
        const found: string[] = [];
        for (let page = 1; ; page += 1) {
          const result = await listModule.readCommerceOrders({ page, canManagePayments: true, ...filter });
          found.push(...result.items.map((row) => row.orderNumber));
          if (page >= result.totalPages) {
            assert.equal(found.length, result.total);
            assert.equal(new Set(found).size, found.length);
            return found.filter((orderNumber) => mine.has(orderNumber)).sort();
          }
        }
      };
      const numbers = (...names: Array<keyof typeof seeds>) => names.map((name) => seeds[name].orderNumber).sort();
      assert.deepEqual(await list({}), [...mine].sort());
      assert.deepEqual(await list({ stage: "to_pack" }), numbers("fresh", "repack"));
      assert.deepEqual(await list({ stage: "packing" }), numbers("packed"));
      assert.deepEqual(await list({ stage: "with_courier" }), numbers("shipped"));
      assert.deepEqual(await list({ stage: "awaiting_payment" }), numbers("pending"));
      assert.deepEqual(await list({ payment: "paid" }), numbers("fresh", "packed", "shipped"));
      assert.deepEqual(await list({ payment: "unpaid" }), numbers("pending"));
      assert.deepEqual(await list({ payment: "refunded" }), numbers("repack", "refunded"));
      assert.deepEqual(await list({ stage: "to_pack", payment: "refunded" }), numbers("repack"));
      assert.deepEqual(
        await list({ payment: "refunded", canManagePayments: false }),
        [...mine].sort(),
        "staff cannot learn payment state from the address bar",
      );
      const staffRows = await listModule.readCommerceOrders({ page: 1, canManagePayments: false });
      assert.ok(staffRows.items.every((row) => row.paymentState === null && row.totalAmountMinor === null));

      const before = await listModule.readOrdersToPackCount();
      await seedOrder();
      assert.equal(await listModule.readOrdersToPackCount(), before + 1);
    });

    it("counts for every tile exactly the orders its link lists", async () => {
      const failed = await seedOrder({ status: "shipped", shipment: "shipped" });
      await api.db.update(api.shipments).set({ status: "delivery_failed", deliveryFailureReason: "Nobody at home", lastDeliveryFailureAt: new Date() })
        .where(api.eq(api.shipments.orderId, failed.orderId));
      const back = await seedOrder({ status: "returned", shipment: "rto" });
      for (const stage of ORDER_STAGES) {
        const { total } = await listModule.readCommerceOrders({ page: 1, canManagePayments: false, stage });
        assert.equal(await listModule.readOrderStageCount(stage), total, stage);
      }
      const due = await listModule.readCommerceOrders({ page: 1, canManagePayments: true, payment: "refund_due" });
      assert.equal(await listModule.readRefundsDueCount(), due.total);
      const hasProblem = async (search: string) =>
        (await listModule.readCommerceOrders({ page: 1, canManagePayments: false, stage: "delivery_problem", search })).total;
      assert.deepEqual([await hasProblem(failed.orderNumber), await hasProblem(back.orderNumber)], [1, 1]);
      await api.db.insert(api.commerceOrderEvents).values({
        orderId: back.orderId, eventType: "parcel_received_back", idempotencyKey: `test:${back.orderId}`,
      });
      assert.equal(await hasProblem(back.orderNumber), 0, "a parcel that is back is no longer a problem");
    });

    it("searches number, name, phone and email inside a tab, reading % and _ as typed", async () => {
      const seeded = await seedOrder();
      const name = `Asha 5%_${seeded.orderNumber.slice(-8)}`;
      const digits = String(6_000_000_000 + Math.floor(Math.random() * 3_000_000_000));
      await api.db.update(api.commerceOrders).set({
        shippingAddressSnapshot: { recipientName: name, city: "Hyderabad", phone: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` },
      }).where(api.eq(api.commerceOrders.id, seeded.orderId));
      const find = async (search: string, stage?: "to_pack" | "delivered", canManagePayments = false) =>
        (await listModule.readCommerceOrders({ page: 1, canManagePayments, search, stage })).items.map((row) => row.orderNumber);
      const { guestEmail } = await orderRow(seeded.orderId);
      assert.ok(guestEmail);
      const phones = [digits, `+91${digits}`, `0${digits}`];
      for (const term of [seeded.orderNumber.toLowerCase(), name, guestEmail]) {
        assert.deepEqual(await find(term), [seeded.orderNumber], term);
        assert.deepEqual(await find(term, "to_pack"), [seeded.orderNumber]);
        assert.deepEqual(await find(term, "delivered"), []);
      }
      // The phone is stored with spaces; it is found with none.
      const spaced = `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
      assert.deepEqual(await find(spaced), [seeded.orderNumber]);
      for (const term of phones) assert.deepEqual(await find(term), [seeded.orderNumber], term);
      assert.deepEqual(await find(name.replace("5%_", "5xx")), []);
      assert.deepEqual(await find(name.replace("5%_", "%")), [], "% is not a wildcard");
      const [row] = (await listModule.readCommerceOrders({ page: 1, canManagePayments: false, search: name })).items;
      assert.deepEqual([row?.customerName, row?.city, row?.paymentState, row?.totalAmountMinor], [name, "Hyderabad", null, null]);
    });
  });

  describe("sending a returned order again", () => {
    const sendAgain = async (orderId: string, expectedUpdatedAt?: string) => resendModule.sendOrderAgain(
      { orderId, expectedUpdatedAt: expectedUpdatedAt ?? (await shipmentVersion(orderId))! }, staffId);
    const receiveAll = (seeded: Awaited<ReturnType<typeof seedOrder>>) => returnsModule.receiveReturnedParcel(
      { orderId: seeded.orderId, sellable: { [seeded.items[0]!.id]: 2, [seeded.items[1]!.id]: 1 } }, staffId);
    const ship = async (orderId: string, status: "packed" | "booked" | "shipped" | "rto" | "delivered") => shipmentsModule.applyShipmentUpdate({
      orderId, status, courier: "Delhivery", trackingNumber: `AWB-${orderId.slice(0, 8)}`, expectedUpdatedAt: await shipmentVersion(orderId),
    }, staffId);
    const readDetail = async (orderNumber: string) => {
      const detail = await detailModule.readCommerceOrderDetail(orderNumber, { canManagePayments: false });
      assert.ok(detail);
      return detail;
    };

    it("starts the order over each time, with its own stock, events and emails", async () => {
      const seeded = await seedOrder({ status: "processing", shipment: "packed" });
      await ship(seeded.orderId, "booked");
      await ship(seeded.orderId, "shipped");
      await ship(seeded.orderId, "rto");
      await assert.rejects(sendAgain(seeded.orderId), isRefusal(/Receive the returned parcel first/));
      assert.equal((await readDetail(seeded.orderNumber)).canSendAgain, false);
      await receiveAll(seeded);
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      assert.equal((await readDetail(seeded.orderNumber)).canSendAgain, true);

      const version = (await shipmentVersion(seeded.orderId))!;
      const outcome = await race(() => sendAgain(seeded.orderId, version), () => sendAgain(seeded.orderId, version));
      assert.equal(outcome.fulfilled, 1);
      assert.equal(outcome.rejected.length, 1);
      assert.deepEqual(await onHand(seeded.variantIds), [3, 3], "two presses take the bottles once");
      const again = await readDetail(seeded.orderNumber);
      assert.deepEqual([again.order.status, again.shipment?.status, again.shipment?.trackingNumber], ["processing", "pending", null]);
      assert.deepEqual([again.canSendAgain, again.awaitsParcel, again.canCancel], [false, false, true]);
      assert.ok(again.events.some((event) => event.eventType === "sent_again" && event.actorName === "Order Staff"));
      assert.equal(again.history.filter((line) => /again/.test(line.text)).length, 1, "the restart is told once");
      assert.deepEqual((await auditOf(seeded.orderId)).filter((row) => row.action === "commerce.order.sent_again"), [{
        action: "commerce.order.sent_again", actorUserId: staffId,
        metadata: { order_number: seeded.orderNumber, bottles: 3, resend_number: 1 },
      }]);

      await ship(seeded.orderId, "packed");
      await ship(seeded.orderId, "booked");
      await ship(seeded.orderId, "shipped");
      await ship(seeded.orderId, "rto");
      assert.equal((await readDetail(seeded.orderNumber)).awaitsParcel, true, "the second parcel is awaited in its own right");
      await receiveAll(seeded);
      assert.deepEqual(await onHand(seeded.variantIds), [5, 4]);
      await assert.rejects(receiveAll(seeded), isRefusal(/already received back/));
      await sendAgain(seeded.orderId);
      await ship(seeded.orderId, "booked");
      await ship(seeded.orderId, "shipped");
      await ship(seeded.orderId, "delivered");
      assert.deepEqual(await onHand(seeded.variantIds), [3, 3]);
      const mail = await api.db.select({ kind: api.notificationOutbox.kind }).from(api.notificationOutbox)
        .innerJoin(api.commerceOrderEvents, api.eq(api.commerceOrderEvents.id, api.notificationOutbox.orderEventId))
        .where(api.eq(api.commerceOrderEvents.orderId, seeded.orderId));
      assert.deepEqual(mail.map((row) => row.kind).sort(), ["order_delivered", "order_returning", "order_returning", "order_shipped", "order_shipped", "order_shipped"]);
    });

    it("keeps the order as it is when money, stock or a return stands in the way", async () => {
      const back = async (options: SeedOptions = {}) => {
        const seeded = await seedOrder({ status: "returned", shipment: "rto", ...options });
        await receiveAll(seeded);
        return seeded;
      };
      const refunded = await back({ paymentState: "refunded" });
      await assert.rejects(sendAgain(refunded.orderId), isRefusal(/has their money back/));

      const partRefunded = await back({ paymentState: "partially_refunded" });
      await assert.rejects(sendAgain(partRefunded.orderId), isRefusal(/Part of the customer's money has gone back/));
      assert.equal((await readDetail(partRefunded.orderNumber)).canSendAgain, false);
      assert.deepEqual(await onHand(partRefunded.variantIds), [5, 4], "a refusal takes nothing");

      const refunding = await back();
      await refundModule.prepareRefund(refundInput(refunding.orderId, 100), ownerId);
      await assert.rejects(sendAgain(refunding.orderId), isRefusal(/refund for this order is on its way/));
      assert.equal((await readDetail(refunding.orderNumber)).canSendAgain, false);

      const returning = await back();
      await api.db.insert(api.commerceReturns).values({ orderId: returning.orderId, status: "requested", reason: "Leaking bottle" });
      await assert.rejects(sendAgain(returning.orderId), isRefusal(/still open/));

      const short = await back();
      await api.db.update(api.productVariants).set({ quantityOnHand: 2, qtyReserved: 1 })
        .where(api.eq(api.productVariants.id, short.variantIds[0]!));
      await assert.rejects(sendAgain(short.orderId), isRefusal(/Order Scent 0 50 ml: 2 needed, 1 ready/));
      assert.deepEqual(await onHand(short.variantIds), [2, 4], "a refusal takes nothing");

      const deleted = await back();
      await api.db.update(api.commerceOrderItems).set({ variantId: null }).where(api.eq(api.commerceOrderItems.id, deleted.items[1]!.id));
      await assert.rejects(sendAgain(deleted.orderId), isRefusal(/no longer in the catalog/));

      const stale = await back();
      await assert.rejects(sendAgain(stale.orderId, new Date(0).toISOString()));
      const delivered = await seedOrder({ status: "delivered", shipment: "delivered" });
      await assert.rejects(sendAgain(delivered.orderId), isRefusal(/came back to the shop/));
      for (const seeded of [refunded, refunding, returning, short, deleted, stale]) {
        assert.equal((await orderRow(seeded.orderId)).status, "returned");
      }
    });
  });

  describe("order page", () => {
    it("adds up what the order was made from, with the cost only for those who may see it", async () => {
      const seeded = await seedOrder({ quantities: [3] });
      const { db } = api;
      const [variantId] = seeded.variantIds;
      assert.ok(variantId);
      const [variant] = await db.select({ productId: api.productVariants.productId }).from(api.productVariants)
        .where(api.eq(api.productVariants.id, variantId));
      const [location] = await db.select({ id: api.locations.id }).from(api.locations).limit(1);
      assert.ok(variant && location);
      const { productId } = variant;
      const ref = { refType: "commerce_order", refId: seeded.orderId };
      // One bottle was on the shelf; two were made, from two oil bottles.
      await db.insert(api.stockMovements).values([
        { variantId, locationId: location.id, type: "receive", quantityDelta: 2, quantityAfter: 5, refType: "fill", refId: seeded.orderId },
        { variantId, locationId: location.id, type: "sale", quantityDelta: -3, quantityAfter: 2, unitCostCents: 3_000, costBasis: "snapshot", ...ref },
      ]);
      const lots = await db.insert(api.oilLots).values([1, 2].map((index) => ({
        productId, receivedQuantityMl: 1_000, remainingQuantityMl: 1_000, kgBottles: 1, supplierReference: `Lot ${index}`, totalCostCents: 100_000,
      }))).returning({ id: api.oilLots.id });
      await db.insert(api.oilMovements).values(lots.map((lot, index) => ({
        lotId: lot.id, productId, type: "sale" as const, quantityDeltaMl: index === 0 ? -5 : -15, quantityAfterMl: 900, ...ref,
      })));
      const [box] = await db.insert(api.supplyItems).values({ kind: "box", name: `Box ${randomUUID()}`, sizeMl: 50, quantityOnHand: 10 })
        .returning({ id: api.supplyItems.id, name: api.supplyItems.name });
      const [base] = await db.insert(api.supplyItems).values({ kind: "base", name: `Base ${randomUUID()}`, status: "archived", quantityOnHand: 1_000 })
        .returning({ id: api.supplyItems.id });
      assert.ok(box && base);
      await db.insert(api.supplyMovements).values([
        { supplyId: box.id, type: "sale", quantityDelta: -2, quantityAfter: 8, ...ref },
        { supplyId: base.id, type: "sale", quantityDelta: -80, quantityAfter: 920, ...ref },
      ]);
      const read = (canViewCost: boolean) => detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: false, canViewCost });
      const made = (await read(true))?.materials;
      assert.deepEqual(made?.oil.map((row) => row.ml), [20]);
      assert.equal(made?.baseMl, 80);
      assert.deepEqual(made?.packaging, [{ name: box.name, kind: "box", quantity: 2 }]);
      assert.deepEqual(made?.bottles.map(({ fromShelf, madeForOrder }) => [fromShelf, madeForOrder]), [[1, 2]]);
      assert.equal(made?.costMinor, 9_000);
      assert.equal((await read(false))?.materials?.costMinor, null);
    });

    it("tells staff nothing about money, whatever happened to it", async () => {
      const seeded = await seedOrder();
      const { refundId } = await refundModule.prepareRefund(refundInput(seeded.orderId, 4_321), ownerId);
      await refundModule.sendRefund(refundId);
      const manager = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: true });
      assert.match(JSON.stringify([manager?.history, manager?.emails]), /refund/i, "the manager sees it");
      const staff = await detailModule.readCommerceOrderDetail(seeded.orderNumber, { canManagePayments: false });
      assert.ok(staff);
      assert.deepEqual([staff.payment, staff.isRefundDue, staff.isRefundOnItsWay], [null, null, null]);
      assert.ok(staff.items.every((item) => item.unitPriceAmountMinor === null && item.lineTotalAmountMinor === null));
      assert.doesNotMatch(JSON.stringify([staff.history, staff.emails, staff.events]), /refund|payment|43\.21|\b4321\b|₹/i);
      // Nothing else on the page's data carries an amount either, whatever its name.
      const amounts = JSON.stringify(staff).match(/"[A-Za-z]*(?:AmountMinor|costMinor)":(?!null)[^,}]+/g);
      assert.equal(amounts, null);
    });
  });
});
