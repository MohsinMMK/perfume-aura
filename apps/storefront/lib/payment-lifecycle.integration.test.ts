import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  and,
  cashfreeRefundReference,
  checkoutSessions,
  commerceCarts,
  commerceSettings,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceRefunds,
  db,
  eq,
  inArray,
  locations,
  lte,
  notificationOutbox,
  paymentAttempts,
  pool,
  productVariants,
  productPublications,
  products,
  sql,
  stockMovements,
  stockReservations,
  storefrontUser,
  variantPrices,
} from "@perfume-aura/db";
import { NextRequest } from "next/server";
import * as websiteExpireCheckouts from "../app/api/internal/expire-checkouts/route";
import * as websiteCashfreeWebhook from "./cashfree-webhook";
import * as websitePaymentFinalization from "./payment-finalization";
import { cancelCashfreePaymentAttempt } from "./payment-finalizer-client";
import * as websitePaymentReconciliation from "./payment-reconciliation";
import * as websiteRefundReconciliation from "./refund-reconciliation";
import * as websiteCustomerPaymentReconciliation from "./customer-payment-reconciliation";
import * as websiteOrderEmailOutbox from "./order-email-outbox";
import { lockCommerceForTest } from "./commerce-test-lock";
import { asOwner, asStorefrontRole, actAsStorefrontRole } from "./storefront-role-test";

after(() => pool.end());

actAsStorefrontRole();
const { POST: expireCheckouts } = asStorefrontRole(websiteExpireCheckouts);
const { processCashfreeWebhook } = asStorefrontRole(websiteCashfreeWebhook);
const { finalizeCashfreePayment } = asStorefrontRole(websitePaymentFinalization);
const { reconcileClosedPayments, reconcilePendingPayments } = asStorefrontRole(websitePaymentReconciliation);
const { reconcilePendingRefunds, sendUnsentRefunds } = asStorefrontRole(websiteRefundReconciliation);
const { reconcileCustomerOrderPayment } = asStorefrontRole(websiteCustomerPaymentReconciliation);
const { drainOrderEmailOutbox } = asStorefrontRole(websiteOrderEmailOutbox);

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_[a-z0-9_]+$/);

type SeededPayment = Readonly<{
  attemptId: string;
  checkoutId: string;
  orderId: string;
  providerOrderId: string;
  variantId: string;
}>;

async function seedPayment(input: Readonly<{
  attemptStatus?: "pending" | "succeeded";
  orderStatus?: "pending" | "processing";
  paymentState?: "prepaid_pending" | "paid";
  providerPaymentId?: string;
  withProviderBinding?: boolean;
  withReservation?: boolean;
}> = {}): Promise<SeededPayment> {
  const suffix = randomUUID();
  const [product] = await db.insert(products).values({ name: `Payment test ${suffix}`, slug: `payment-test-${suffix}`, status: "active" }).returning({ id: products.id });
  assert.ok(product);
  const [variant] = await db.insert(productVariants).values({
    productId: product.id, sku: `PAY-${suffix}`, sizeMl: 100,
    costCents: 2_500, retailCents: 5_000, quantityOnHand: 10,
    qtyReserved: input.withReservation === false ? 0 : 2, status: "active",
  }).returning({ id: productVariants.id });
  assert.ok(variant);
  if (input.withProviderBinding === false) {
    const approvedAt = new Date();
    await db.insert(productPublications).values({
      productId: product.id,
      publicName: `Payment test ${suffix}`,
      publicSlug: `payment-test-${suffix}`,
      status: "published",
      legalApprovedAt: approvedAt,
      legalApprovalReference: `legal-${suffix}`,
      contentApprovedAt: approvedAt,
      contentApprovalReference: `content-${suffix}`,
      mediaApprovedAt: approvedAt,
      mediaApprovalReference: `media-${suffix}`,
      publishedAt: approvedAt,
    });
    await db.insert(variantPrices).values({
      variantId: variant.id,
      amountMinor: 5_000,
      approvedAt,
      approvalReference: `price-${suffix}`,
      active: true,
    });
    const approvedCommerceSettings = {
      flatShippingAmountMinor: 500,
      freeShippingThresholdMinor: 10_000,
      taxTreatment: "prices_include_approved_tax",
      taxPolicyApproved: true,
      taxApprovalReference: `tax-${suffix}`,
      catalogLegalApproved: true,
      legalApprovalReference: `catalog-${suffix}`,
      supportChannel: "email",
      supportOperationsApproved: true,
      shippingPolicyApproved: true,
      returnsPolicyApproved: true,
      cancellationPolicyApproved: true,
      checkoutEnabled: true,
    } as const;
    await db.insert(commerceSettings).values({
      id: "primary",
      ...approvedCommerceSettings,
    }).onConflictDoUpdate({
      target: commerceSettings.id,
      set: approvedCommerceSettings,
    });
  }
  const [cart] = await db.insert(commerceCarts).values({ tokenDigest: `payment-cart-${suffix}`, expiresAt: new Date(Date.now() + 3_600_000) }).returning({ id: commerceCarts.id });
  assert.ok(cart);
  const [checkout] = await db.insert(checkoutSessions).values({
    cartId: cart.id, tokenDigest: `payment-checkout-${suffix}`,
    requestId: randomUUID(), payloadDigest: `payload-${suffix}`,
    status: input.withProviderBinding === false ? "open" : "payment_pending",
    expiresAt: new Date(Date.now() + 2_400_000),
  }).returning({ id: checkoutSessions.id });
  assert.ok(checkout);
  const orderNumber = `PA-PAY-${suffix}`;
  const [order] = await db.insert(commerceOrders).values({
    orderNumber, accessTokenDigest: `payment-access-${suffix}`,
    checkoutSessionId: checkout.id, guestEmail: "payment-test@example.invalid",
    status: input.orderStatus ?? "pending",
    paymentState: input.withProviderBinding === false
      ? "unpaid"
      : (input.paymentState ?? "prepaid_pending"),
    subtotalAmountMinor: 10_000, totalAmountMinor: 10_000,
    shippingAddressSnapshot: { postalCode: "400001" },
  }).returning({ id: commerceOrders.id });
  assert.ok(order);
  await db.insert(commerceOrderItems).values({
    orderId: order.id,
    variantId: variant.id,
    productNameSnapshot: `Payment test ${suffix}`,
    skuSnapshot: `PAY-${suffix}`,
    sizeMlSnapshot: 100,
    unitPriceAmountMinor: 5_000,
    quantity: 2,
    lineTotalAmountMinor: 10_000,
  });
  const providerOrderId = orderNumber;
  const [attempt] = await db.insert(paymentAttempts).values({
    orderId: order.id,
    provider: "cashfree",
    status: input.withProviderBinding === false ? "created" : (input.attemptStatus ?? "pending"),
    providerOrderId: input.withProviderBinding === false ? null : providerOrderId,
    providerSessionId: input.withProviderBinding === false ? null : `session-${suffix}`,
    providerPaymentId: input.providerPaymentId,
    idempotencyKey: randomUUID(), amountMinor: 10_000,
    verifiedAt: input.attemptStatus === "succeeded" ? new Date() : null,
  }).returning({ id: paymentAttempts.id });
  assert.ok(attempt);
  if (input.withReservation !== false) {
    await db.insert(stockReservations).values({
      checkoutSessionId: checkout.id, variantId: variant.id, quantity: 2,
      expiresAt: new Date(Date.now() + 2_400_000),
    });
  }
  await db.insert(locations).values({ code: "MAIN", name: "Main" }).onConflictDoNothing();
  return { attemptId: attempt.id, checkoutId: checkout.id, orderId: order.id, providerOrderId, variantId: variant.id };
}

function paidOrder(orderId: string) {
  return { cf_order_id: `cf-${orderId}`, order_id: orderId, order_currency: "INR", order_amount: 100, order_status: "PAID" };
}

function capturedPayment(orderId: string, paymentId: string) {
  return {
    cf_payment_id: paymentId, order_id: orderId, entity: "payment", is_captured: true,
    order_amount: 100, order_currency: "INR", payment_group: "upi",
    payment_amount: 100, payment_currency: "INR", payment_status: "SUCCESS",
  };
}

describe("Cashfree payment and refund lifecycle", () => {
  const originalFetch = globalThis.fetch;
  let unlockCommerce: () => Promise<void>;

  before(async () => {
    unlockCommerce = await lockCommerceForTest();
    process.env.CASHFREE_ENV = "sandbox";
    process.env.CASHFREE_CLIENT_ID = "integration-client";
    process.env.CASHFREE_CLIENT_SECRET = "integration-secret";
  });

  after(async () => {
    await unlockCommerce();
    globalThis.fetch = originalFetch;
    delete process.env.CASHFREE_ENV;
    delete process.env.CASHFREE_CLIENT_ID;
    delete process.env.CASHFREE_CLIENT_SECRET;
  });

  it("finalizes concurrent success once without regressing fulfillment", async () => {
    await db.update(notificationOutbox).set({ status: "sent", sentAt: new Date() });
    const seeded = await seedPayment({ orderStatus: "processing" });
    const paymentId = `payment-${randomUUID()}`;
    globalThis.fetch = async (request) => {
      const url = String(request);
      const payload = url.endsWith(`/payments/${paymentId}`)
        ? capturedPayment(seeded.providerOrderId, paymentId)
        : paidOrder(seeded.providerOrderId);
      return Response.json(payload);
    };
    const results = await Promise.all([
      finalizeCashfreePayment({ paymentAttemptId: seeded.attemptId, paymentId }),
      finalizeCashfreePayment({ paymentAttemptId: seeded.attemptId, paymentId }),
    ]);
    assert.equal(results.filter((result) => result.paid).length, 1);
    const [order] = await db.select({ status: commerceOrders.status, paymentState: commerceOrders.paymentState })
      .from(commerceOrders).where(eq(commerceOrders.id, seeded.orderId));
    assert.deepEqual(order, { status: "processing", paymentState: "paid" });
    const [variant] = await db.select({ quantityOnHand: productVariants.quantityOnHand, qtyReserved: productVariants.qtyReserved })
      .from(productVariants).where(eq(productVariants.id, seeded.variantId));
    assert.deepEqual(variant, { quantityOnHand: 8, qtyReserved: 0 });
    const movements = await db.select({ id: stockMovements.id }).from(stockMovements)
      .where(eq(stockMovements.refId, seeded.orderId));
    assert.equal(movements.length, 1);
    const events = await db.select({ id: commerceOrderEvents.id }).from(commerceOrderEvents)
      .where(eq(commerceOrderEvents.orderId, seeded.orderId));
    assert.equal(events.length, 1);
    const expiredLeaseNow = new Date("2026-08-20T13:00:00.000Z");
    await db.update(notificationOutbox).set({
      status: "processing",
      nextAttemptAt: expiredLeaseNow,
      leaseExpiresAt: new Date(expiredLeaseNow.getTime() - 1_000),
    }).where(eq(notificationOutbox.orderEventId, events[0]!.id));
    const delivered: string[] = [];
    const emailResult = await drainOrderEmailOutbox({
      now: expiredLeaseNow,
      sendImplementation: async (message) => { delivered.push(message.orderNumber); },
    });
    assert.deepEqual(emailResult, { sent: 1, failed: 0 });
    assert.equal(delivered.length, 1);
    const orderBefore = await db.select().from(commerceOrders).where(eq(commerceOrders.id, seeded.orderId));
    const attemptBefore = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, seeded.attemptId));
    const secondPayment = (idempotencyKey: string) => processCashfreeWebhook(JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      event_time: "2026-12-26T10:00:00+05:30",
      data: {
        order: { order_id: seeded.providerOrderId, order_amount: 100, order_currency: "INR" },
        payment: {
          cf_payment_id: `different-${paymentId}`, payment_status: "SUCCESS", payment_amount: 100, payment_currency: "INR",
        },
      },
    }), { idempotencyKey, version: "2025-01-01" });
    assert.deepEqual(await secondPayment(`second-${randomUUID()}`), { duplicate: false, paid: false });
    assert.deepEqual(await secondPayment(`second-${randomUUID()}`), { duplicate: false, paid: false });
    const noted = await db.select({ id: commerceOrderEvents.id }).from(commerceOrderEvents)
      .where(and(eq(commerceOrderEvents.orderId, seeded.orderId), eq(commerceOrderEvents.eventType, "second_payment_received")));
    assert.equal(noted.length, 1, "a second payment is noted once");
    assert.deepEqual(await db.select().from(commerceOrders).where(eq(commerceOrders.id, seeded.orderId)), orderBefore);
    assert.deepEqual(await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, seeded.attemptId)), attemptBefore);
  });

  it("does not let a stale order-email worker overwrite a newer claim", async () => {
    const seeded = await seedPayment({ withReservation: false });
    const [event] = await db.insert(commerceOrderEvents).values({
      orderId: seeded.orderId,
      eventType: "payment_confirmed",
      toStatus: "confirmed",
      idempotencyKey: `lease-fence-${randomUUID()}`,
    }).returning({ id: commerceOrderEvents.id });
    assert.ok(event);
    const [outbox] = await db.insert(notificationOutbox).values({
      orderEventId: event.id,
      kind: "order_confirmed",
      nextAttemptAt: new Date("2026-08-20T12:00:00.000Z"),
    }).returning({ id: notificationOutbox.id });
    assert.ok(outbox);
    const now = new Date("2026-08-20T12:15:00.000Z");

    const result = await drainOrderEmailOutbox({
      now,
      sendImplementation: async () => {
        await db.update(notificationOutbox).set({
          status: "processing",
          attemptCount: sql`${notificationOutbox.attemptCount} + 1`,
          leaseExpiresAt: new Date(now.getTime() + 4 * 60 * 1_000),
        }).where(eq(notificationOutbox.id, outbox.id));
      },
    });
    assert.deepEqual(result, { sent: 0, failed: 0 });
    const [stored] = await db.select({
      attemptCount: notificationOutbox.attemptCount,
      status: notificationOutbox.status,
    }).from(notificationOutbox).where(eq(notificationOutbox.id, outbox.id));
    assert.deepEqual(stored, { attemptCount: 2, status: "processing" });
  });

  it("tells an unpaid customer the payment was not completed and drops an unsendable message", async () => {
    await db.update(notificationOutbox).set({ status: "sent", sentAt: new Date() });
    const seeded = await seedPayment({ withReservation: false });
    const now = new Date("2026-08-20T12:15:00.000Z");
    const queue = async (kind: string, eventType: string) => {
      const [event] = await db.insert(commerceOrderEvents).values({
        orderId: seeded.orderId, eventType, idempotencyKey: `${eventType}-${randomUUID()}`,
      }).returning({ id: commerceOrderEvents.id });
      assert.ok(event);
      const [row] = await db.insert(notificationOutbox).values({
        orderEventId: event.id, kind, nextAttemptAt: new Date("2026-08-20T12:00:00.000Z"),
      }).returning({ id: notificationOutbox.id });
      assert.ok(row);
      return row.id;
    };
    await queue("order_cancelled", "checkout_expired");
    await queue("order_cancelled", "cancelled");
    const unsendable = await queue("unknown_kind", "payment_confirmed");
    const kinds: string[] = [];
    // A run that is out of time leaves the messages as it found them.
    assert.deepEqual(await drainOrderEmailOutbox({ now, isOutOfTime: () => true }), { sent: 0, failed: 0 });
    const untried = await db.select({
      status: notificationOutbox.status, attempts: notificationOutbox.attemptCount, lease: notificationOutbox.leaseExpiresAt,
    }).from(notificationOutbox).where(eq(notificationOutbox.id, unsendable));
    assert.deepEqual(untried, [{ status: "pending", attempts: 0, lease: null }]);
    const drain = (at: Date) => drainOrderEmailOutbox({
      now: at,
      sendImplementation: async (message) => { kinds.push(message.kind); },
    });
    assert.deepEqual(await drain(now), { sent: 2, failed: 1 });
    assert.deepEqual(kinds.sort(), ["order_cancelled", "payment_not_completed"]);
    assert.deepEqual(await drain(new Date(now.getTime() + 48 * 60 * 60 * 1_000)), { sent: 0, failed: 0 });
    const [stored] = await db.select({
      attemptCount: notificationOutbox.attemptCount, errorCode: notificationOutbox.errorCode,
    }).from(notificationOutbox).where(eq(notificationOutbox.id, unsendable));
    assert.deepEqual(stored, { attemptCount: 1, errorCode: "invalid_message" });
  });

  it("settles a payment the customer resumed after a first unpaid check", async () => {
    const seeded = await seedPayment();
    const userId = `payment-customer-${randomUUID()}`;
    await db.insert(storefrontUser).values({
      id: userId, name: "Payment Test", email: `${userId}@example.invalid`, emailVerified: true,
    });
    await db.update(commerceOrders).set({ customerUserId: userId })
      .where(eq(commerceOrders.id, seeded.orderId));
    const paymentId = `payment-${randomUUID()}`;
    let paid = false;
    let lookups = 0;
    globalThis.fetch = async (request) => {
      const url = String(request);
      if (url.endsWith(`/orders/${encodeURIComponent(seeded.providerOrderId)}/payments`)) {
        lookups += 1;
        return Response.json(paid ? [capturedPayment(seeded.providerOrderId, paymentId)] : []);
      }
      if (url.endsWith(`/payments/${paymentId}`)) {
        return Response.json(capturedPayment(seeded.providerOrderId, paymentId));
      }
      return Response.json(paidOrder(seeded.providerOrderId));
    };
    const check = () => reconcileCustomerOrderPayment(userId, seeded.providerOrderId);

    assert.equal(await reconcileCustomerOrderPayment("someone-else", seeded.providerOrderId), "checked");
    assert.equal(lookups, 0, "another customer's order is never looked up");
    assert.equal(await check(), "checked");
    paid = true;
    assert.equal(await check(), "pending", "a check moments later waits instead of asking again");
    assert.equal(lookups, 1);
    await db.update(paymentAttempts).set({ customerReconciledAt: new Date(Date.now() - 31_000) })
      .where(eq(paymentAttempts.id, seeded.attemptId));
    assert.equal(await check(), "checked");
    const [order] = await db.select({ status: commerceOrders.status, paymentState: commerceOrders.paymentState })
      .from(commerceOrders).where(eq(commerceOrders.id, seeded.orderId));
    assert.deepEqual(order, { status: "confirmed", paymentState: "paid" });
  });

  it("keeps an expired checkout open until Cashfree settles its last payment", async () => {
    // The job sweeps every expired checkout, and the database suite leaves some
    // that Cashfree never knew. Set them aside so only this order is judged.
    await db.update(checkoutSessions).set({ expiresAt: new Date(Date.now() + 3_600_000) })
      .where(and(
        inArray(checkoutSessions.status, ["open", "payment_pending"]),
        lte(checkoutSessions.expiresAt, new Date()),
      ));
    const seeded = await seedPayment();
    await db.update(checkoutSessions).set({
      createdAt: new Date(Date.now() - 3_600_000),
      expiresAt: new Date(Date.now() - 60_000),
    }).where(eq(checkoutSessions.id, seeded.checkoutId));
    let paymentStatus = "PENDING";
    globalThis.fetch = async (request) => {
      const url = String(request);
      if (!url.includes(encodeURIComponent(seeded.providerOrderId))) {
        return Response.json({ ...paidOrder("other"), order_status: "ACTIVE" });
      }
      return Response.json(url.endsWith("/payments")
        ? [{ ...capturedPayment(seeded.providerOrderId, "late"), is_captured: false, payment_status: paymentStatus }]
        : { ...paidOrder(seeded.providerOrderId), order_status: "EXPIRED" });
    };
    const secret = "m".repeat(40);
    process.env.STOREFRONT_MAINTENANCE_SECRET = secret;
    process.env.CASHFREE_PAYMENT_TTL_MINUTES = "20";
    const expire = async (expectedStatus = 200) => {
      const response = await expireCheckouts(new NextRequest("http://localhost/api/internal/expire-checkouts", {
        method: "POST", headers: { authorization: `Bearer ${secret}` },
      }));
      assert.equal(response.status, expectedStatus);
      const [order] = await db.select({ status: commerceOrders.status }).from(commerceOrders)
        .where(eq(commerceOrders.id, seeded.orderId));
      return order?.status;
    };
    try {
      const answer = globalThis.fetch;
      globalThis.fetch = async () => { throw new Error("simulated provider outage"); };
      assert.equal(await expire(503), "pending");
      globalThis.fetch = answer;
      assert.equal(await expire(), "pending");
      paymentStatus = "FAILED";
      assert.equal(await expire(), "cancelled");
    } finally {
      delete process.env.STOREFRONT_MAINTENANCE_SECRET;
      delete process.env.CASHFREE_PAYMENT_TTL_MINUTES;
    }
  });

  describe("money that arrives after the order closed", () => {
    /** Closes a fresh order, then answers Cashfree calls for a payment on it. */
    async function closedWithPayment(orderStatus: "PAID" | "EXPIRED", reason: "expired" | "payment_failed" = "expired") {
      const seeded = await seedPayment();
      await db.update(checkoutSessions).set({
        createdAt: new Date(Date.now() - 3_600_000),
        expiresAt: new Date(Date.now() - 60_000),
      }).where(eq(checkoutSessions.id, seeded.checkoutId));
      await cancelCashfreePaymentAttempt({
        paymentAttemptId: seeded.attemptId, reason, cancelledAt: new Date(),
      });
      const paymentId = `late-${randomUUID()}`;
      globalThis.fetch = async (request) => {
        const url = String(request);
        if (!url.includes(encodeURIComponent(seeded.providerOrderId))) {
          return Response.json(url.endsWith("/payments") ? [] : { ...paidOrder("other"), order_status: "EXPIRED" });
        }
        const payment = capturedPayment(seeded.providerOrderId, paymentId);
        if (url.endsWith("/payments")) return Response.json([payment]);
        if (url.endsWith(`/payments/${paymentId}`)) return Response.json(payment);
        return Response.json({ ...paidOrder(seeded.providerOrderId), order_status: orderStatus });
      };
      return { ...seeded, paymentId };
    }

    async function stateOf(seeded: SeededPayment) {
      const [row] = await db.select({
        order: commerceOrders.status,
        payment: commerceOrders.paymentState,
        attempt: paymentAttempts.status,
        paymentId: paymentAttempts.providerPaymentId,
        errorCode: paymentAttempts.lastReconciliationErrorCode,
        checkout: checkoutSessions.status,
        cart: commerceCarts.status,
        onHand: productVariants.quantityOnHand,
        reserved: productVariants.qtyReserved,
      }).from(commerceOrders)
        .innerJoin(paymentAttempts, eq(paymentAttempts.orderId, commerceOrders.id))
        .innerJoin(checkoutSessions, eq(checkoutSessions.id, commerceOrders.checkoutSessionId))
        .innerJoin(commerceCarts, eq(commerceCarts.id, checkoutSessions.cartId))
        .innerJoin(productVariants, eq(productVariants.id, seeded.variantId))
        .where(eq(commerceOrders.id, seeded.orderId));
      return row;
    }

    const lateKinds = async (orderId: string) => (await db.select({ kind: notificationOutbox.kind })
      .from(notificationOutbox)
      .innerJoin(commerceOrderEvents, eq(commerceOrderEvents.id, notificationOutbox.orderEventId))
      .where(and(eq(commerceOrderEvents.orderId, orderId), eq(commerceOrderEvents.eventType, "late_payment_received"))))
      .map((row) => row.kind).sort();

    for (const reason of ["expired", "payment_failed"] as const) {
      it(`records it once for a refund and sells nothing (${reason})`, async () => {
        const seeded = await closedWithPayment("PAID", reason);
        const before = await stateOf(seeded);
        const finalize = () => finalizeCashfreePayment({ paymentAttemptId: seeded.attemptId, paymentId: seeded.paymentId });
        const results = await Promise.all([finalize(), finalize()]);
        assert.ok(results.every((result) => !result.paid), "a late payment never reports a live paid order");
        assert.deepEqual(await finalize(), { paid: false, orderId: seeded.orderId });
        assert.deepEqual(await stateOf(seeded), {
          ...before, payment: "paid", attempt: "succeeded", paymentId: seeded.paymentId, errorCode: null,
        });
        assert.deepEqual([before?.order, before?.onHand, before?.reserved], ["cancelled", 10, 0]);
        assert.deepEqual(await db.select({ id: stockMovements.id }).from(stockMovements)
          .where(eq(stockMovements.refId, seeded.orderId)), []);
        assert.deepEqual(await lateKinds(seeded.orderId), ["late_payment_received", "staff_late_payment"]);
        const settled = await stateOf(seeded);
        assert.deepEqual(
          await finalizeCashfreePayment({ paymentAttemptId: seeded.attemptId, paymentId: `another-${seeded.paymentId}` }),
          { paid: false, orderId: seeded.orderId },
        );
        assert.deepEqual(await stateOf(seeded), settled, "a second payment changes nothing that is recorded");
      });
    }

    it("acknowledges the late webhook, then tells the customer and support", async () => {
      await db.update(notificationOutbox).set({ status: "sent", sentAt: new Date() });
      const seeded = await closedWithPayment("PAID");
      const body = JSON.stringify({
        type: "PAYMENT_SUCCESS_WEBHOOK",
        event_time: new Date().toISOString(),
        data: {
          order: { order_id: seeded.providerOrderId, order_amount: 100, order_currency: "INR" },
          payment: {
            cf_payment_id: seeded.paymentId, payment_status: "SUCCESS", payment_amount: 100, payment_currency: "INR",
          },
        },
      });
      const metadata = { idempotencyKey: `late-${randomUUID()}`, version: "2025-01-01" } as const;
      const deliver = () => processCashfreeWebhook(body, metadata);
      assert.deepEqual(await deliver(), { duplicate: false, paid: false });
      assert.deepEqual(await deliver(), { duplicate: true, paid: false });
      assert.equal((await stateOf(seeded))?.payment, "paid");
      const sent: string[] = [];
      await drainOrderEmailOutbox({
        limit: 100,
        sendImplementation: async (mail) => { if (mail.orderNumber === seeded.providerOrderId) sent.push(mail.kind); },
        sendAlertImplementation: async (alert) => {
          if (alert.orderNumber === seeded.providerOrderId) sent.push(alert.kind);
        },
      });
      assert.deepEqual(sent.sort(), ["late_payment_received", "staff_late_payment"], "no mail claims the payment never came");
    });

    it("records it when the customer returns to the closed order", async () => {
      const seeded = await closedWithPayment("PAID");
      const userId = `late-customer-${randomUUID()}`;
      await db.insert(storefrontUser).values({
        id: userId, name: "Late", email: `${userId}@example.invalid`, emailVerified: true,
      });
      await db.update(commerceOrders).set({ customerUserId: userId }).where(eq(commerceOrders.id, seeded.orderId));
      assert.equal(await reconcileCustomerOrderPayment(userId, seeded.providerOrderId), "checked");
      const after = await stateOf(seeded);
      assert.deepEqual([after?.order, after?.payment], ["cancelled", "paid"]);
    });

    it("finds it without a webhook, for a week", async () => {
      const seeded = await closedWithPayment("PAID");
      await db.update(paymentAttempts).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") })
        .where(sql`${paymentAttempts.id} <> ${seeded.attemptId}`);
      const setCancelledAt = (daysAgo: number) => db.update(commerceOrders)
        .set({ cancelledAt: new Date(Date.now() - daysAgo * 86_400_000) }).where(eq(commerceOrders.id, seeded.orderId));
      await setCancelledAt(8);
      assert.deepEqual(await reconcileClosedPayments(), { processed: 0, recorded: 0, unconfirmed: 0, failed: 0 });
      await setCancelledAt(6);
      assert.deepEqual(await reconcileClosedPayments(), { processed: 1, recorded: 1, unconfirmed: 0, failed: 0 });
      assert.equal((await stateOf(seeded))?.payment, "paid");
      assert.deepEqual(await reconcileClosedPayments(), { processed: 0, recorded: 0, unconfirmed: 0, failed: 0 });
    });

    it("flags, but never records, a payment Cashfree does not call paid", async () => {
      const seeded = await closedWithPayment("EXPIRED");
      await db.update(paymentAttempts).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") })
        .where(sql`${paymentAttempts.id} <> ${seeded.attemptId}`);
      assert.deepEqual(
        await finalizeCashfreePayment({ paymentAttemptId: seeded.attemptId, paymentId: seeded.paymentId }),
        { paid: false, orderId: seeded.orderId, late: "unconfirmed" },
      );
      assert.deepEqual(await reconcileClosedPayments(), { processed: 1, recorded: 0, unconfirmed: 1, failed: 0 });
      assert.deepEqual(await reconcileClosedPayments(), { processed: 0, recorded: 0, unconfirmed: 0, failed: 0 });
      const flagged = await stateOf(seeded);
      assert.deepEqual([flagged?.payment, flagged?.errorCode], ["failed", "late_payment_unconfirmed"]);
      assert.deepEqual(await lateKinds(seeded.orderId), []);

      // A failed lookup keeps the flag staff act on.
      globalThis.fetch = async () => { throw new Error("offline"); };
      const later = new Date(Date.now() + 7 * 3_600_000);
      assert.deepEqual(await reconcileClosedPayments({ now: later }), { processed: 1, recorded: 0, unconfirmed: 0, failed: 1 });
      assert.equal((await stateOf(seeded))?.errorCode, "late_payment_unconfirmed");
    });
  });

  it("acknowledges a signed event that is not about an order", async () => {
    const result = await processCashfreeWebhook(
      JSON.stringify({ type: "SETTLEMENT_SUCCESS", data: { settlement: { id: 1 } } }),
      { idempotencyKey: `settlement-${randomUUID()}`, version: "2025-01-01" },
    );
    assert.deepEqual(result, { duplicate: false, paid: false });
  });

  it("isolates a failed provider lookup so a later payment still reconciles", async () => {
    await db.update(paymentAttempts).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
    const failed = await seedPayment({ withReservation: false });
    const succeeded = await seedPayment();
    const paymentId = `payment-${randomUUID()}`;
    globalThis.fetch = async (request) => {
      const url = String(request);
      if (url.includes(encodeURIComponent(failed.providerOrderId))) throw new Error("simulated provider outage");
      if (url.endsWith(`/orders/${encodeURIComponent(succeeded.providerOrderId)}/payments`)) {
        return Response.json([capturedPayment(succeeded.providerOrderId, paymentId)]);
      }
      if (url.endsWith(`/payments/${paymentId}`)) return Response.json(capturedPayment(succeeded.providerOrderId, paymentId));
      return Response.json(paidOrder(succeeded.providerOrderId));
    };
    const now = new Date();
    assert.equal((await reconcilePendingPayments({ now, limit: 10, isOutOfTime: () => true })).processed, 0);
    const result = await reconcilePendingPayments({ now, limit: 10 });
    assert.deepEqual(result, { processed: 2, succeeded: 1, retried: 1, mismatched: 0, failed: 1 });
    const [failedAttempt] = await db.select({ code: paymentAttempts.lastReconciliationErrorCode, count: paymentAttempts.reconciliationAttemptCount })
      .from(paymentAttempts).where(eq(paymentAttempts.id, failed.attemptId));
    assert.deepEqual(failedAttempt, { code: "provider_lookup_failed", count: 1 });
  });

  it("recovers an accepted Cashfree order whose local binding failed", async () => {
    await db.update(paymentAttempts).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
    const seeded = await seedPayment({ withProviderBinding: false });
    const paymentId = `payment-${randomUUID()}`;
    globalThis.fetch = async (request) => {
      const url = String(request);
      if (url.endsWith(`/orders/${encodeURIComponent(seeded.providerOrderId)}/payments`)) {
        return Response.json([capturedPayment(seeded.providerOrderId, paymentId)]);
      }
      if (url.endsWith(`/payments/${paymentId}`)) {
        return Response.json(capturedPayment(seeded.providerOrderId, paymentId));
      }
      return Response.json({
        ...paidOrder(seeded.providerOrderId),
        payment_session_id: `session-${seeded.providerOrderId}`,
      });
    };

    const result = await reconcilePendingPayments({ now: new Date(), limit: 10 });
    assert.deepEqual(result, {
      processed: 1,
      succeeded: 1,
      retried: 0,
      mismatched: 0,
      failed: 0,
    });
    const [attempt] = await db.select({
      status: paymentAttempts.status,
      providerOrderId: paymentAttempts.providerOrderId,
      providerSessionId: paymentAttempts.providerSessionId,
    }).from(paymentAttempts).where(eq(paymentAttempts.id, seeded.attemptId));
    assert.deepEqual(attempt, {
      status: "succeeded",
      providerOrderId: seeded.providerOrderId,
      providerSessionId: `session-${seeded.providerOrderId}`,
    });
  });

  it("binds every refund identity and isolates a mismatch", async () => {
    await db.update(commerceRefunds).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
    const successfulPaymentId = `captured-${randomUUID()}`;
    const mismatchedPaymentId = `captured-${randomUUID()}`;
    const successful = await seedPayment({ attemptStatus: "succeeded", paymentState: "paid", providerPaymentId: successfulPaymentId, withReservation: false });
    const mismatched = await seedPayment({ attemptStatus: "succeeded", paymentState: "paid", providerPaymentId: mismatchedPaymentId, withReservation: false });
    const successKey = randomUUID();
    const mismatchKey = randomUUID();
    const [successRefund] = await db.insert(commerceRefunds).values({
      paymentAttemptId: successful.attemptId, idempotencyKey: successKey,
      status: "processing", amountMinor: 4_000, reason: "Approved partial refund",
    }).returning({ id: commerceRefunds.id });
    const [mismatchRefund] = await db.insert(commerceRefunds).values({
      paymentAttemptId: mismatched.attemptId, idempotencyKey: mismatchKey,
      status: "processing", amountMinor: 3_000, reason: "Approved partial refund",
    }).returning({ id: commerceRefunds.id });
    assert.ok(successRefund && mismatchRefund);
    globalThis.fetch = async (request) => {
      const url = String(request);
      const isMismatch = url.includes(cashfreeRefundReference(mismatchKey));
      return Response.json({
        cf_payment_id: isMismatch ? mismatchedPaymentId : successfulPaymentId,
        cf_refund_id: isMismatch ? `cf-refund-${mismatchKey}` : `cf-refund-${successKey}`,
        refund_id: cashfreeRefundReference(isMismatch ? mismatchKey : successKey),
        order_id: isMismatch ? "wrong-provider-order" : successful.providerOrderId,
        entity: "refund",
        refund_amount: isMismatch ? 30 : 40,
        refund_currency: "INR",
        refund_note: "Approved refund",
        refund_status: "SUCCESS",
        refund_arn: "test-arn",
      });
    };
    const result = await reconcilePendingRefunds({ now: new Date(), limit: 10 });
    assert.deepEqual(result, { processed: 2, succeeded: 1, retried: 1, mismatched: 1, failed: 0 });
    const [completed] = await db.select({ status: commerceRefunds.status, providerRefundId: commerceRefunds.providerRefundId })
      .from(commerceRefunds).where(eq(commerceRefunds.id, successRefund.id));
    assert.equal(completed?.status, "succeeded");
    assert.equal(completed?.providerRefundId, `cf-refund-${successKey}`);
    const [rejected] = await db.select({ status: commerceRefunds.status, code: commerceRefunds.lastReconciliationErrorCode })
      .from(commerceRefunds).where(eq(commerceRefunds.id, mismatchRefund.id));
    assert.deepEqual(rejected, { status: "processing", code: "provider_identity_mismatch" });
    const [order] = await db.select({ paymentState: commerceOrders.paymentState }).from(commerceOrders)
      .where(eq(commerceOrders.id, successful.orderId));
    assert.equal(order?.paymentState, "partially_refunded");
  });

  it("marks the order refunded when two refunds that complete it finish together", async () => {
    await db.update(commerceRefunds).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
    const paymentId = `captured-${randomUUID()}`;
    const seeded = await seedPayment({ attemptStatus: "succeeded", paymentState: "paid", providerPaymentId: paymentId, withReservation: false });
    const amounts = new Map<string, number>();
    const pendingLookups: Array<() => void> = [];
    globalThis.fetch = async (request) => {
      const [key, amountMinor] = [...amounts].find(([candidate]) =>
        String(request).includes(cashfreeRefundReference(candidate))) ?? [];
      assert.ok(key && amountMinor);
      await new Promise<void>((resolve) => pendingLookups.push(resolve));
      return Response.json({
        cf_payment_id: paymentId,
        cf_refund_id: `cf-refund-${key}`,
        refund_id: cashfreeRefundReference(key),
        order_id: seeded.providerOrderId,
        entity: "refund",
        refund_amount: amountMinor / 100,
        refund_currency: "INR",
        refund_note: "Approved refund",
        refund_status: "SUCCESS",
        refund_arn: "test-arn",
      });
    };
    const until = async (condition: () => boolean | Promise<boolean>) => {
      const deadline = Date.now() + 10_000;
      while (!(await condition())) {
        assert.ok(Date.now() < deadline, "timed out waiting for the refund race");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    // Two overlapping worker runs, each waiting on Cashfree for its own refund.
    const runs: Array<ReturnType<typeof reconcilePendingRefunds>> = [];
    const start = async (amountMinor: number) => {
      const before = pendingLookups.length;
      const idempotencyKey = randomUUID();
      amounts.set(idempotencyKey, amountMinor);
      await db.update(commerceRefunds).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
      await db.insert(commerceRefunds).values({
        paymentAttemptId: seeded.attemptId, idempotencyKey,
        status: "processing", amountMinor, reason: "Approved partial refund",
      });
      runs.push(reconcilePendingRefunds({ now: new Date(), limit: 10 }));
      await until(() => pendingLookups.length === before + 1);
    };
    await start(4_000);
    await start(6_000);

    // Hold the order so both runs have written as much as they can before
    // either may finish. Without the order lock each sums only its own refund.
    await db.transaction(async (transaction) => {
      await transaction.select({ id: commerceOrders.id }).from(commerceOrders)
        .where(eq(commerceOrders.id, seeded.orderId)).for("update");
      for (const release of pendingLookups) release();
      await until(async () => {
        const waiting = await db.execute<{ total: number }>(sql`
          SELECT count(*)::int AS total FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
            AND query LIKE '%commerce_orders%'
        `);
        return Number(waiting.rows[0]?.total) === 2;
      });
    });
    const results = await Promise.all(runs);
    assert.deepEqual(results.map((result) => result.succeeded), [1, 1]);
    const [order] = await db.select({ paymentState: commerceOrders.paymentState }).from(commerceOrders)
      .where(eq(commerceOrders.id, seeded.orderId));
    assert.equal(order?.paymentState, "refunded");
  });

  it("refunds an order cancelled during the provider lookup without reopening it", async () => {
    await db.update(commerceRefunds).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
    const paymentId = `captured-${randomUUID()}`;
    const seeded = await seedPayment({ attemptStatus: "succeeded", paymentState: "paid", providerPaymentId: paymentId, withReservation: false });
    const idempotencyKey = randomUUID();
    await db.insert(commerceRefunds).values({
      paymentAttemptId: seeded.attemptId, idempotencyKey,
      status: "processing", amountMinor: 10_000, reason: "Order cancelled: customer asked",
    });
    globalThis.fetch = async () => {
      // Ops cancels after the batch was read and before the refund is settled.
      await asOwner(async () => db.update(commerceOrders).set({ status: "cancelled", cancelledAt: new Date() })
        .where(eq(commerceOrders.id, seeded.orderId)));
      return Response.json({
        cf_payment_id: paymentId,
        cf_refund_id: `cf-refund-${idempotencyKey}`,
        refund_id: cashfreeRefundReference(idempotencyKey),
        order_id: seeded.providerOrderId,
        entity: "refund",
        refund_amount: 100,
        refund_currency: "INR",
        refund_note: "Order cancelled",
        refund_status: "SUCCESS",
        refund_arn: "test-arn",
      });
    };
    const result = await reconcilePendingRefunds({ now: new Date(), limit: 10 });
    assert.equal(result.succeeded, 1);
    const [order] = await db.select({ status: commerceOrders.status, paymentState: commerceOrders.paymentState })
      .from(commerceOrders).where(eq(commerceOrders.id, seeded.orderId));
    assert.deepEqual(order, { status: "cancelled", paymentState: "refunded" });
    const [event] = await db.select({ from: commerceOrderEvents.fromStatus, to: commerceOrderEvents.toStatus })
      .from(commerceOrderEvents).where(and(
        eq(commerceOrderEvents.orderId, seeded.orderId),
        eq(commerceOrderEvents.eventType, "refund_succeeded"),
      ));
    assert.deepEqual(event, { from: "cancelled", to: "cancelled" });
  });

  describe("refunds Ops saved but never recorded as sent", () => {
    type Call = Readonly<{ method: string; url: string; key: string | null; body: unknown }>;
    let calls: Call[] = [];
    const posts = () => calls.filter((call) => call.method === "POST");

    async function seedUnsent(ageMinutes = 11) {
      // Park every other refund, so each case sees only its own.
      await db.update(commerceRefunds).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") });
      const paymentId = `captured-${randomUUID()}`;
      const seeded = await seedPayment({ attemptStatus: "succeeded", paymentState: "paid", providerPaymentId: paymentId, withReservation: false });
      const idempotencyKey = randomUUID();
      const [refund] = await db.insert(commerceRefunds).values({
        paymentAttemptId: seeded.attemptId, idempotencyKey, status: "requested", providerStatus: "REQUESTED",
        amountMinor: 1_234, reason: "Damaged bottle", createdAt: new Date(Date.now() - ageMinutes * 60_000),
      }).returning({ id: commerceRefunds.id });
      assert.ok(refund);
      const reference = cashfreeRefundReference(idempotencyKey);
      const answer = () => Response.json({
        cf_payment_id: paymentId, cf_refund_id: `cf-${reference}`, refund_id: reference,
        order_id: seeded.providerOrderId, entity: "refund", refund_amount: 12.34, refund_currency: "INR",
        refund_note: "Damaged bottle", refund_status: "SUCCESS", refund_arn: "test-arn",
      });
      return { ...seeded, refundId: refund.id, idempotencyKey, reference, answer };
    }

    function respond(handler: (call: Call) => Response | Promise<Response>) {
      calls = [];
      globalThis.fetch = async (request, init) => {
        const call: Call = {
          method: init?.method ?? "GET", url: String(request),
          key: new Headers(init?.headers).get("x-idempotency-key"),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        };
        calls.push(call);
        return handler(call);
      };
    }

    const notFound = () => Response.json({ message: "refund not found" }, { status: 404 });

    async function readRefund(refundId: string) {
      const [refund] = await db.select({
        status: commerceRefunds.status, providerStatus: commerceRefunds.providerStatus,
        providerRefundId: commerceRefunds.providerRefundId, nextReconcileAt: commerceRefunds.nextReconcileAt,
      }).from(commerceRefunds).where(eq(commerceRefunds.id, refundId));
      assert.ok(refund);
      return refund;
    }

    it("leaves a refund Ops may still be sending", async () => {
      const seeded = await seedUnsent(5);
      respond(notFound);
      assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 0, deferred: 0 });
      assert.equal(calls.length, 0);
      assert.equal((await readRefund(seeded.refundId)).status, "requested");
    });

    it("sends one Cashfree does not have, once, then settles it", async () => {
      const seeded = await seedUnsent();
      respond((call) => call.method === "GET" && posts().length === 0 ? notFound() : seeded.answer());
      assert.deepEqual(await sendUnsentRefunds(), { accepted: 1, unknown: 0, deferred: 0 });
      assert.deepEqual(calls.map((call) => call.method), ["GET", "POST"]);
      // The exact request Ops sends; `commerce-orders.integration.test.ts` pins the same one.
      assert.deepEqual(posts()[0]?.body, {
        refund_amount: 12.34, refund_id: seeded.reference, refund_note: "Damaged bottle", refund_speed: "STANDARD",
      });
      assert.equal(posts()[0]?.key, seeded.idempotencyKey);
      assert.equal((await readRefund(seeded.refundId)).status, "processing");

      assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 0, deferred: 0 });
      const settled = await reconcilePendingRefunds();
      assert.equal(settled.succeeded, 1);
      assert.equal(posts().length, 1);
      assert.equal((await readRefund(seeded.refundId)).status, "succeeded");
      const events = await db.select({ type: commerceOrderEvents.eventType, mail: notificationOutbox.kind })
        .from(commerceOrderEvents)
        .leftJoin(notificationOutbox, eq(notificationOutbox.orderEventId, commerceOrderEvents.id))
        .where(eq(commerceOrderEvents.orderId, seeded.orderId));
      assert.deepEqual(events.map(({ type, mail }) => `${type}:${mail}`).sort(), [
        "refund_processing:refund_processing", "refund_succeeded:refund_succeeded",
      ]);
    });

    it("does not send one Cashfree already has", async () => {
      const seeded = await seedUnsent();
      respond(() => seeded.answer());
      assert.deepEqual(await sendUnsentRefunds(), { accepted: 1, unknown: 0, deferred: 0 });
      assert.equal(posts().length, 0);
      const refund = await readRefund(seeded.refundId);
      assert.deepEqual([refund.status, refund.providerRefundId], ["processing", `cf-${seeded.reference}`]);
    });

    it("sends nothing while Cashfree cannot say whether it has the refund", async () => {
      const seeded = await seedUnsent();
      respond(() => Response.json({}, { status: 500 }));
      assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 0, deferred: 1 });
      const refund = await readRefund(seeded.refundId);
      assert.equal(refund.status, "requested");
      assert.ok(refund.nextReconcileAt && refund.nextReconcileAt > new Date());
      assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 0, deferred: 0 }, "it waits its turn");
      assert.equal(posts().length, 0);
    });

    it("keeps the amount reserved and does not send again when the answer is lost", async () => {
      const seeded = await seedUnsent();
      const logError = console.error;
      console.error = () => undefined;
      try {
        respond((call) => call.method === "GET" ? notFound() : Response.json({}, { status: 500 }));
        assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 1, deferred: 0 });
        assert.deepEqual(await sendUnsentRefunds(), { accepted: 0, unknown: 0, deferred: 0 });
      } finally {
        console.error = logError;
      }
      assert.equal(posts().length, 1);
      const refund = await readRefund(seeded.refundId);
      assert.deepEqual([refund.status, refund.providerStatus, refund.providerRefundId], ["processing", "REQUEST_UNKNOWN", null]);
    });

    it("never overwrites a refund that settled while its answer was in flight", async () => {
      const seeded = await seedUnsent();
      respond(async (call) => {
        if (call.method === "GET") return notFound();
        await db.update(commerceRefunds).set({ status: "succeeded", providerRefundId: `cf-settled-${seeded.reference}` })
          .where(eq(commerceRefunds.id, seeded.refundId));
        return seeded.answer();
      });
      await sendUnsentRefunds();
      const refund = await readRefund(seeded.refundId);
      assert.deepEqual([refund.status, refund.providerRefundId], ["succeeded", `cf-settled-${seeded.reference}`]);
    });

    it("changes nothing when Cashfree credentials are missing", async () => {
      const seeded = await seedUnsent();
      respond(notFound);
      const clientId = process.env.CASHFREE_CLIENT_ID;
      delete process.env.CASHFREE_CLIENT_ID;
      try {
        await assert.rejects(sendUnsentRefunds(), /credentials are not configured/);
      } finally {
        process.env.CASHFREE_CLIENT_ID = clientId;
      }
      assert.equal(calls.length, 0);
      const refund = await readRefund(seeded.refundId);
      assert.deepEqual([refund.status, refund.providerStatus], ["requested", "REQUESTED"]);
    });
  });
});
