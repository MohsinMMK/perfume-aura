import {
  and,
  commerceOrderEvents,
  commerceOrders,
  db,
  eq,
  inArray,
  paymentAttempts,
} from "@perfume-aura/db";
import { getCashfreeOrder, verifyCashfreePaymentSucceeded } from "./cashfree";
import {
  finalizeVerifiedCashfreePayment,
  recordLateCashfreePayment,
} from "./payment-finalizer-client";

/**
 * Cashfree captured a payment on a closed order but does not call its order
 * paid. It may be returning the money itself, so it is not recorded as ours to
 * refund; Ops shows the order for a person to check in the Cashfree dashboard.
 */
export const LATE_PAYMENT_UNCONFIRMED = "late_payment_unconfirmed";

/** The order event Ops reads to say the customer paid twice. */
const SECOND_PAYMENT_RECEIVED = "second_payment_received";

/**
 * Notes that Cashfree took a second payment for an order already paid. Cashfree
 * detects those and refunds them itself, so nothing is refunded from here; Ops
 * shows it so a person can check that the money went back.
 */
async function recordSecondCashfreePayment(input: Readonly<{
  orderId: string;
  paymentAttemptId: string;
  paymentId: string;
}>): Promise<void> {
  await db.insert(commerceOrderEvents).values({
    orderId: input.orderId,
    eventType: SECOND_PAYMENT_RECEIVED,
    idempotencyKey: `second-payment-received:${input.paymentAttemptId}:${input.paymentId}`,
  }).onConflictDoNothing({ target: commerceOrderEvents.idempotencyKey });
}

/**
 * Settles a payment Cashfree says succeeded. `paid` means the order is now a
 * live paid order. Money that arrives after the order was closed is `late`: it
 * is recorded for a refund, and the order stays cancelled. A second payment for
 * an order already paid is only noted on it.
 */
export async function finalizeCashfreePayment(input: Readonly<{
  paymentAttemptId: string;
  paymentId: string;
}>): Promise<Readonly<{
  paid: boolean;
  orderId: string;
  late?: "recorded" | "unconfirmed";
}>> {
  const [payment] = await db.select({
    attemptId: paymentAttempts.id,
    attemptStatus: paymentAttempts.status,
    providerOrderId: paymentAttempts.providerOrderId,
    providerPaymentId: paymentAttempts.providerPaymentId,
    amountMinor: paymentAttempts.amountMinor,
    orderId: commerceOrders.id,
  }).from(paymentAttempts)
    .innerJoin(commerceOrders, eq(commerceOrders.id, paymentAttempts.orderId))
    .where(eq(paymentAttempts.id, input.paymentAttemptId)).limit(1);
  if (!payment?.providerOrderId) throw new Error("Cashfree payment attempt was not found");
  if (payment.attemptStatus === "succeeded") {
    if (payment.providerPaymentId !== input.paymentId) {
      await recordSecondCashfreePayment({
        orderId: payment.orderId, paymentAttemptId: payment.attemptId, paymentId: input.paymentId,
      });
    }
    return { paid: false, orderId: payment.orderId };
  }
  const isClosed = payment.attemptStatus === "failed" || payment.attemptStatus === "cancelled";
  if (isClosed && (await getCashfreeOrder(payment.providerOrderId)).order_status !== "PAID") {
    await db.update(paymentAttempts).set({
      lastReconciliationErrorCode: LATE_PAYMENT_UNCONFIRMED,
      updatedAt: new Date(),
    }).where(and(
      eq(paymentAttempts.id, payment.attemptId),
      inArray(paymentAttempts.status, ["failed", "cancelled"]),
    ));
    console.warn("[late payment] captured on a closed order Cashfree does not call paid", {
      paymentAttemptId: payment.attemptId,
    });
    return { paid: false, orderId: payment.orderId, late: "unconfirmed" };
  }
  await verifyCashfreePaymentSucceeded({
    orderId: payment.providerOrderId,
    paymentId: input.paymentId,
    expectedAmountMinor: payment.amountMinor,
  });
  if (isClosed) {
    await recordLateCashfreePayment({
      paymentAttemptId: payment.attemptId,
      orderId: payment.orderId,
      providerOrderId: payment.providerOrderId,
      expectedAmountMinor: payment.amountMinor,
      paymentId: input.paymentId,
      recordedAt: new Date(),
    });
    return { paid: false, orderId: payment.orderId, late: "recorded" };
  }
  const finalized = await finalizeVerifiedCashfreePayment({
    paymentAttemptId: payment.attemptId,
    orderId: payment.orderId,
    providerOrderId: payment.providerOrderId,
    expectedAmountMinor: payment.amountMinor,
    paymentId: input.paymentId,
    finalizedAt: new Date(),
  });
  return { paid: finalized.newlyFinalized, orderId: finalized.orderId };
}
