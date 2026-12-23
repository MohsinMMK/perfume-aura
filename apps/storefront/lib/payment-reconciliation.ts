import { and, asc, commerceOrders, db, eq, gte, inArray, lte, or, paymentAttempts, sql } from "@perfume-aura/db";
import { cashfreeMajorToAmountMinor, listCashfreePayments } from "./cashfree";
import {
  CashfreeOrderIdentityError,
  recoverCashfreePaymentBinding,
} from "./payment-binding-recovery";
import { finalizeCashfreePayment, LATE_PAYMENT_UNCONFIRMED } from "./payment-finalization";
import { nextReconciliationSchedule } from "./reconciliation-backoff";

async function deferPaymentReconciliation(input: Readonly<{
  paymentAttemptId: string;
  currentAttemptCount: number;
  errorCode: "missing_provider_order_id" | "payment_not_final" | "provider_identity_mismatch" | "provider_lookup_failed";
  now: Date;
}>): Promise<void> {
  const schedule = nextReconciliationSchedule(input.now, input.currentAttemptCount);
  await db.update(paymentAttempts).set({
    lastReconciledAt: input.now,
    reconciliationAttemptCount: schedule.attemptCount,
    nextReconcileAt: schedule.nextReconcileAt,
    lastReconciliationErrorCode: input.errorCode,
    updatedAt: input.now,
  }).where(and(
    eq(paymentAttempts.id, input.paymentAttemptId),
    inArray(paymentAttempts.status, ["created", "pending"]),
  ));
}

export async function reconcilePendingPayments(input: Readonly<{
  now?: Date;
  limit?: number;
  isOutOfTime?: () => boolean;
}> = {}): Promise<Readonly<{
  processed: number;
  succeeded: number;
  retried: number;
  mismatched: number;
  failed: number;
}>> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Payment reconciliation batch limit must be from 1 to 100");
  }
  const candidates = await db.select({
    id: paymentAttempts.id,
    orderNumber: commerceOrders.orderNumber,
    providerOrderId: paymentAttempts.providerOrderId,
    amountMinor: paymentAttempts.amountMinor,
    reconciliationAttemptCount: paymentAttempts.reconciliationAttemptCount,
  }).from(paymentAttempts)
    .innerJoin(commerceOrders, eq(commerceOrders.id, paymentAttempts.orderId))
    .where(and(
    eq(paymentAttempts.provider, "cashfree"),
    inArray(paymentAttempts.status, ["created", "pending"]),
    or(
      sql`${paymentAttempts.nextReconcileAt} IS NULL`,
      lte(paymentAttempts.nextReconcileAt, now),
    ),
  )).orderBy(paymentAttempts.createdAt).limit(limit);
  let processed = 0;
  let succeeded = 0;
  let retried = 0;
  let mismatched = 0;
  let failed = 0;
  for (const candidate of candidates) {
    if (input.isOutOfTime?.()) break;
    processed += 1;
    let providerOrderId = candidate.providerOrderId;
    if (!providerOrderId) {
      try {
        const recovery = await recoverCashfreePaymentBinding({
          paymentAttemptId: candidate.id,
          createdOrderNumber: candidate.orderNumber,
          expectedAmountMinor: candidate.amountMinor,
          boundAt: now,
        });
        if (recovery.kind === "bound") {
          providerOrderId = recovery.providerOrderId;
        } else {
          await deferPaymentReconciliation({
            paymentAttemptId: candidate.id,
            currentAttemptCount: candidate.reconciliationAttemptCount,
            errorCode: recovery.kind === "terminal" || recovery.kind === "absent"
              ? "payment_not_final"
              : "missing_provider_order_id",
            now,
          });
          retried += 1;
          continue;
        }
      } catch (error) {
        const identityMismatch = error instanceof CashfreeOrderIdentityError;
        await deferPaymentReconciliation({
          paymentAttemptId: candidate.id,
          currentAttemptCount: candidate.reconciliationAttemptCount,
          errorCode: identityMismatch ? "provider_identity_mismatch" : "provider_lookup_failed",
          now,
        });
        retried += 1;
        if (identityMismatch) mismatched += 1;
        else failed += 1;
        continue;
      }
    }
    let payments: Awaited<ReturnType<typeof listCashfreePayments>>;
    try {
      payments = await listCashfreePayments(providerOrderId);
    } catch {
      await deferPaymentReconciliation({
        paymentAttemptId: candidate.id,
        currentAttemptCount: candidate.reconciliationAttemptCount,
        errorCode: "provider_lookup_failed",
        now,
      });
      retried += 1;
      failed += 1;
      continue;
    }
    const successful = payments.find((payment) =>
      payment.payment_status === "SUCCESS" && payment.is_captured &&
      payment.payment_currency === "INR" &&
      cashfreeMajorToAmountMinor(payment.payment_amount) === candidate.amountMinor,
    );
    if (successful) {
      try {
        await finalizeCashfreePayment({
          paymentAttemptId: candidate.id,
          paymentId: successful.cf_payment_id,
        });
        succeeded += 1;
      } catch {
        await deferPaymentReconciliation({
          paymentAttemptId: candidate.id,
          currentAttemptCount: candidate.reconciliationAttemptCount,
          errorCode: "provider_identity_mismatch",
          now,
        });
        retried += 1;
        mismatched += 1;
      }
    } else {
      await deferPaymentReconciliation({
        paymentAttemptId: candidate.id,
        currentAttemptCount: candidate.reconciliationAttemptCount,
        errorCode: "payment_not_final",
        now,
      });
      retried += 1;
    }
  }
  return { processed, succeeded, retried, mismatched, failed };
}

/** A bank can settle a UPI payment days late, so closed orders are watched this long. */
const latePaymentWindowMs = 7 * 24 * 60 * 60_000;
const latePaymentRecheckMs = 6 * 60 * 60_000;
const latePaymentRetryMs = 30 * 60_000;

/**
 * Looks for money that reached an order after it was closed, in case the
 * webhook never arrived. Each closed order is asked about every six hours for
 * a week. What it finds is recorded for a refund; the order stays cancelled.
 */
export async function reconcileClosedPayments(input: Readonly<{
  now?: Date;
  limit?: number;
  isOutOfTime?: () => boolean;
}> = {}): Promise<Readonly<{
  processed: number;
  recorded: number;
  unconfirmed: number;
  failed: number;
}>> {
  const now = input.now ?? new Date();
  const candidates = await db.select({
    id: paymentAttempts.id,
    providerOrderId: paymentAttempts.providerOrderId,
    amountMinor: paymentAttempts.amountMinor,
  }).from(paymentAttempts)
    .innerJoin(commerceOrders, eq(commerceOrders.id, paymentAttempts.orderId))
    .where(and(
      eq(paymentAttempts.provider, "cashfree"),
      inArray(paymentAttempts.status, ["failed", "cancelled"]),
      sql`${paymentAttempts.providerOrderId} IS NOT NULL`,
      eq(commerceOrders.status, "cancelled"),
      eq(commerceOrders.paymentState, "failed"),
      gte(commerceOrders.cancelledAt, new Date(now.getTime() - latePaymentWindowMs)),
      or(
        sql`${paymentAttempts.nextReconcileAt} IS NULL`,
        lte(paymentAttempts.nextReconcileAt, now),
      ),
    ))
    .orderBy(sql`${paymentAttempts.nextReconcileAt} ASC NULLS FIRST`, asc(paymentAttempts.id))
    .limit(input.limit ?? 20);
  let processed = 0;
  let recorded = 0;
  let unconfirmed = 0;
  let failed = 0;
  for (const candidate of candidates) {
    if (input.isOutOfTime?.()) break;
    processed += 1;
    let errorCode = "payment_not_final";
    let recheckMs = latePaymentRecheckMs;
    try {
      const payments = await listCashfreePayments(candidate.providerOrderId ?? "");
      const captured = payments.find((payment) =>
        payment.payment_status === "SUCCESS" && payment.is_captured &&
        payment.payment_currency === "INR" &&
        cashfreeMajorToAmountMinor(payment.payment_amount) === candidate.amountMinor,
      );
      if (captured) {
        const result = await finalizeCashfreePayment({
          paymentAttemptId: candidate.id,
          paymentId: captured.cf_payment_id,
        });
        if (result.late !== "unconfirmed") {
          recorded += 1;
          continue;
        }
        unconfirmed += 1;
        errorCode = LATE_PAYMENT_UNCONFIRMED;
      }
    } catch (error) {
      console.error("[late payment] check failed", {
        paymentAttemptId: candidate.id,
        name: error instanceof Error ? error.name : "UnknownError",
      });
      failed += 1;
      errorCode = "provider_lookup_failed";
      recheckMs = latePaymentRetryMs;
    }
    await db.update(paymentAttempts).set({
      lastReconciledAt: now,
      nextReconcileAt: new Date(now.getTime() + recheckMs),
      // A failed lookup says nothing new about a payment already seen.
      lastReconciliationErrorCode: errorCode === "provider_lookup_failed"
        ? sql`CASE WHEN ${paymentAttempts.lastReconciliationErrorCode} = ${LATE_PAYMENT_UNCONFIRMED} THEN ${LATE_PAYMENT_UNCONFIRMED} ELSE ${errorCode} END`
        : errorCode,
      updatedAt: now,
    }).where(and(
      eq(paymentAttempts.id, candidate.id),
      inArray(paymentAttempts.status, ["failed", "cancelled"]),
    ));
  }
  return { processed, recorded, unconfirmed, failed };
}
