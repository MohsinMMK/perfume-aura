import {
  and,
  commerceOrders,
  db,
  eq,
  inArray,
  lte,
  or,
  paymentAttempts,
  sql,
} from "@perfume-aura/db";
import { cashfreeMajorToAmountMinor, listCashfreePayments } from "./cashfree";
import { finalizeCashfreePayment } from "./payment-finalization";

/** How long one check answers for, so reloading the page cannot flood Cashfree. */
const recheckAfterMs = 30_000;

/**
 * Asks Cashfree about the customer's own unsettled order and settles it when
 * the money was captured. A customer may come back more than once (they can
 * resume a payment), so this repeats, at most once per `recheckAfterMs`. An
 * order already closed is asked about too: its money is recorded for a refund.
 * Answers "pending" while a payment may still be undecided.
 */
export async function reconcileCustomerOrderPayment(
  userId: string,
  orderNumber: string,
): Promise<"pending" | "checked"> {
  const [attempt] = await db.select({
    id: paymentAttempts.id,
    status: paymentAttempts.status,
    providerOrderId: paymentAttempts.providerOrderId,
    amountMinor: paymentAttempts.amountMinor,
  }).from(paymentAttempts)
    .innerJoin(commerceOrders, and(
      eq(commerceOrders.id, paymentAttempts.orderId),
      eq(commerceOrders.customerUserId, userId),
      eq(commerceOrders.orderNumber, orderNumber),
    ))
    .where(eq(paymentAttempts.provider, "cashfree"))
    .limit(1);
  if (
    !attempt?.providerOrderId ||
    attempt.status === "succeeded"
  ) return "checked";

  const claimedAt = new Date();
  const leaseUntil = new Date(claimedAt.getTime() + 30_000);
  const [claim] = await db.update(paymentAttempts).set({
    customerReconcileLeaseUntil: leaseUntil,
    updatedAt: claimedAt,
  }).where(and(
    eq(paymentAttempts.id, attempt.id),
    inArray(paymentAttempts.status, ["created", "pending", "failed", "cancelled"]),
    or(
      sql`${paymentAttempts.customerReconciledAt} IS NULL`,
      lte(paymentAttempts.customerReconciledAt, new Date(claimedAt.getTime() - recheckAfterMs)),
    ),
    or(
      sql`${paymentAttempts.customerReconcileLeaseUntil} IS NULL`,
      lte(paymentAttempts.customerReconcileLeaseUntil, claimedAt),
    ),
  )).returning({ id: paymentAttempts.id });
  // Checked moments ago, or being checked now: do not invite a second payment.
  if (!claim) return "pending";

  try {
    const payments = await listCashfreePayments(attempt.providerOrderId);
    const successful = payments.find((payment) =>
      payment.payment_status === "SUCCESS" &&
      payment.is_captured &&
      payment.payment_currency === "INR" &&
      cashfreeMajorToAmountMinor(payment.payment_amount) === attempt.amountMinor,
    );
    if (!successful) {
      return payments.some((payment) => payment.payment_status === "PENDING") ? "pending" : "checked";
    }
    await finalizeCashfreePayment({
      paymentAttemptId: attempt.id,
      paymentId: successful.cf_payment_id,
    });
    return "checked";
  } finally {
    const completedAt = new Date();
    await db.update(paymentAttempts).set({
      customerReconciledAt: completedAt,
      customerReconcileLeaseUntil: null,
      updatedAt: completedAt,
    }).where(and(
      eq(paymentAttempts.id, attempt.id),
      eq(paymentAttempts.customerReconcileLeaseUntil, leaseUntil),
    ));
  }
}
