import {
  and,
  cashfreeRefundReference,
  commerceOrderEvents,
  commerceOrders,
  commerceRefunds,
  db,
  eq,
  inArray,
  isCashfreeRefundOpen,
  isNull,
  lte,
  notificationOutbox,
  or,
  paymentAttempts,
  sql,
} from "@perfume-aura/db";
import {
  CashfreeRequestError,
  cashfreeMajorToAmountMinor,
  createCashfreeRefund,
  getCashfreeRefund,
  resolveCashfreeConfiguration,
  type CashfreeRefund,
} from "./cashfree";
import { nextReconciliationSchedule } from "./reconciliation-backoff";

type RefundReconciliationErrorCode =
  | "missing_provider_order_id"
  | "missing_provider_payment_id"
  | "provider_identity_mismatch"
  | "provider_lookup_failed"
  | "refund_not_final";

/**
 * How long Ops has to send a refund it saved. Ops gives Cashfree 15 seconds,
 * so a refund still `requested` after this was left behind by a crash.
 */
const UNSENT_REFUND_GRACE_MILLISECONDS = 10 * 60_000;

class RefundIdentityMismatchError extends Error {
  constructor() {
    super("Cashfree refund identity does not match the persisted request");
    this.name = "RefundIdentityMismatchError";
  }
}

async function deferRefundReconciliation(input: Readonly<{
  refundId: string;
  currentAttemptCount: number;
  errorCode: RefundReconciliationErrorCode;
  now: Date;
  providerRefund?: CashfreeRefund;
}>): Promise<void> {
  const schedule = nextReconciliationSchedule(input.now, input.currentAttemptCount);
  await db.update(commerceRefunds).set({
    providerRefundId: input.providerRefund?.cf_refund_id,
    providerStatus: input.providerRefund?.refund_status,
    arn: input.providerRefund?.refund_arn ?? undefined,
    lastReconciledAt: input.now,
    reconciliationAttemptCount: schedule.attemptCount,
    nextReconcileAt: schedule.nextReconcileAt,
    lastReconciliationErrorCode: input.errorCode,
    updatedAt: input.now,
  }).where(and(
    eq(commerceRefunds.id, input.refundId),
    inArray(commerceRefunds.status, ["requested", "processing"]),
  ));
}

function assertRefundIdentity(input: Readonly<{
  candidate: Readonly<{
    idempotencyKey: string;
    amountMinor: number;
    providerOrderId: string;
    providerPaymentId: string | null;
    providerRefundId: string | null;
  }>;
  providerRefund: CashfreeRefund;
}>): void {
  const expectedRefundId = cashfreeRefundReference(input.candidate.idempotencyKey);
  if (
    input.providerRefund.order_id !== input.candidate.providerOrderId ||
    input.providerRefund.refund_id !== expectedRefundId ||
    input.providerRefund.cf_payment_id !== input.candidate.providerPaymentId ||
    (input.candidate.providerRefundId !== null &&
      input.providerRefund.cf_refund_id !== input.candidate.providerRefundId) ||
    input.providerRefund.refund_currency !== "INR" ||
    cashfreeMajorToAmountMinor(input.providerRefund.refund_amount) !==
      input.candidate.amountMinor
  ) {
    throw new RefundIdentityMismatchError();
  }
}

/** The refund as Cashfree has it, or null only when Cashfree says it has none. */
async function findCashfreeRefund(providerOrderId: string, reference: string): Promise<CashfreeRefund | null> {
  try {
    return await getCashfreeRefund(providerOrderId, reference);
  } catch (error) {
    if (error instanceof CashfreeRequestError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Finishes sending refunds that Ops saved but never recorded as sent, because
 * it stopped in between. Staff already approved each one. Cashfree is asked
 * first, and a refund it does not have is sent once, as the same request Ops
 * would send: same reference, key, amount and note. Either way the refund
 * becomes `processing`, and `reconcilePendingRefunds` decides how it ended.
 */
export async function sendUnsentRefunds(input: Readonly<{
  now?: Date;
  limit?: number;
  isOutOfTime?: () => boolean;
}> = {}): Promise<Readonly<{ accepted: number; unknown: number; deferred: number }>> {
  const now = input.now ?? new Date();
  const candidates = await db.select({
    refundId: commerceRefunds.id,
    providerRefundId: commerceRefunds.providerRefundId,
    idempotencyKey: commerceRefunds.idempotencyKey,
    amountMinor: commerceRefunds.amountMinor,
    reason: commerceRefunds.reason,
    reconciliationAttemptCount: commerceRefunds.reconciliationAttemptCount,
    orderId: paymentAttempts.orderId,
    providerOrderId: paymentAttempts.providerOrderId,
    providerPaymentId: paymentAttempts.providerPaymentId,
  }).from(commerceRefunds)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
    .where(and(
      eq(commerceRefunds.status, "requested"),
      lte(commerceRefunds.createdAt, new Date(now.getTime() - UNSENT_REFUND_GRACE_MILLISECONDS)),
      or(isNull(commerceRefunds.nextReconcileAt), lte(commerceRefunds.nextReconcileAt, now)),
    ))
    .orderBy(commerceRefunds.createdAt)
    .limit(input.limit ?? 20);
  // Missing credentials are a setup fault, not an answer about any refund.
  if (candidates.length > 0) resolveCashfreeConfiguration();

  let accepted = 0;
  let unknown = 0;
  let deferred = 0;
  for (const candidate of candidates) {
    if (input.isOutOfTime?.()) break;
    const isUnsettled = and(
      eq(commerceRefunds.id, candidate.refundId),
      inArray(commerceRefunds.status, ["requested", "processing"]),
      isNull(commerceRefunds.providerRefundId),
    );
    const reference = cashfreeRefundReference(candidate.idempotencyKey);
    let existing: CashfreeRefund | null = null;
    if (candidate.providerOrderId) {
      try {
        existing = await findCashfreeRefund(candidate.providerOrderId, reference);
      } catch {
        // Cashfree may or may not have it, so nothing is sent. Look again later.
        await deferRefundReconciliation({
          refundId: candidate.refundId,
          currentAttemptCount: candidate.reconciliationAttemptCount,
          errorCode: "provider_lookup_failed",
          now,
        });
        deferred += 1;
        continue;
      }
    }
    try {
      if (!candidate.providerOrderId) throw new Error("Refund has no Cashfree order");
      const providerRefund = existing ?? await createCashfreeRefund({
        orderId: candidate.providerOrderId,
        refundId: reference,
        amountMinor: candidate.amountMinor,
        note: candidate.reason,
        idempotencyKey: candidate.idempotencyKey,
      });
      assertRefundIdentity({
        candidate: { ...candidate, providerOrderId: candidate.providerOrderId },
        providerRefund,
      });
      await db.transaction(async (transaction) => {
        // The order lock Ops takes, so an Ops answer arriving now goes first or waits.
        await transaction.select({ id: commerceOrders.id }).from(commerceOrders)
          .where(eq(commerceOrders.id, candidate.orderId)).for("update");
        const updated = await transaction.update(commerceRefunds).set({
          status: "processing",
          providerRefundId: providerRefund.cf_refund_id,
          providerStatus: providerRefund.refund_status,
          arn: providerRefund.refund_arn ?? null,
          lastReconciledAt: now,
          reconciliationAttemptCount: 0,
          nextReconcileAt: null,
          lastReconciliationErrorCode: null,
          updatedAt: now,
        }).where(isUnsettled).returning({ id: commerceRefunds.id });
        if (updated.length === 0) return;
        const [event] = await transaction.insert(commerceOrderEvents).values({
          orderId: candidate.orderId,
          eventType: "refund_processing",
          idempotencyKey: `refund:${candidate.refundId}:processing`,
        }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
        if (event) {
          await transaction.insert(notificationOutbox).values({
            orderEventId: event.id,
            kind: "refund_processing",
          }).onConflictDoNothing();
        }
      });
      accepted += 1;
    } catch (error) {
      // As in Ops: the amount stays reserved, the lookup below keeps checking
      // and staff can still press "Send again". It is not sent again from here.
      await db.update(commerceRefunds).set({
        status: "processing",
        providerStatus: "REQUEST_UNKNOWN",
        lastReconciledAt: null,
        nextReconcileAt: null,
        updatedAt: now,
      }).where(isUnsettled);
      unknown += 1;
      console.error("[Cashfree refund] unsent refund has no confirmed outcome", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
  return { accepted, unknown, deferred };
}

export async function reconcilePendingRefunds(input: Readonly<{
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
    throw new Error("Refund reconciliation batch limit must be from 1 to 100");
  }
  const candidates = await db.select({
    refundId: commerceRefunds.id,
    providerRefundId: commerceRefunds.providerRefundId,
    idempotencyKey: commerceRefunds.idempotencyKey,
    amountMinor: commerceRefunds.amountMinor,
    reconciliationAttemptCount: commerceRefunds.reconciliationAttemptCount,
    paymentAttemptId: paymentAttempts.id,
    paymentAmountMinor: paymentAttempts.amountMinor,
    providerOrderId: paymentAttempts.providerOrderId,
    providerPaymentId: paymentAttempts.providerPaymentId,
    orderId: commerceOrders.id,
  }).from(commerceRefunds)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
    .innerJoin(commerceOrders, eq(commerceOrders.id, paymentAttempts.orderId))
    .where(and(
      eq(commerceRefunds.status, "processing"),
      or(
        sql`${commerceRefunds.nextReconcileAt} IS NULL`,
        lte(commerceRefunds.nextReconcileAt, now),
      ),
    ))
    .orderBy(commerceRefunds.createdAt)
    .limit(limit);

  let processed = 0;
  let succeededCount = 0;
  let retried = 0;
  let mismatched = 0;
  let failed = 0;
  for (const candidate of candidates) {
    if (input.isOutOfTime?.()) break;
    processed += 1;
    if (!candidate.providerOrderId) {
      await deferRefundReconciliation({
        refundId: candidate.refundId,
        currentAttemptCount: candidate.reconciliationAttemptCount,
        errorCode: "missing_provider_order_id",
        now,
      });
      retried += 1;
      continue;
    }
    if (!candidate.providerPaymentId) {
      await deferRefundReconciliation({
        refundId: candidate.refundId,
        currentAttemptCount: candidate.reconciliationAttemptCount,
        errorCode: "missing_provider_payment_id",
        now,
      });
      retried += 1;
      continue;
    }
    try {
      const providerRefund = await getCashfreeRefund(
        candidate.providerOrderId,
        cashfreeRefundReference(candidate.idempotencyKey),
      );
      assertRefundIdentity({
        candidate: {
          idempotencyKey: candidate.idempotencyKey,
          amountMinor: candidate.amountMinor,
          providerOrderId: candidate.providerOrderId,
          providerPaymentId: candidate.providerPaymentId,
          providerRefundId: candidate.providerRefundId,
        },
        providerRefund,
      });
      if (isCashfreeRefundOpen(providerRefund.refund_status)) {
        await deferRefundReconciliation({
          refundId: candidate.refundId,
          currentAttemptCount: candidate.reconciliationAttemptCount,
          errorCode: "refund_not_final",
          now,
          providerRefund,
        });
        retried += 1;
        continue;
      }
      const refundSucceeded = providerRefund.refund_status === "SUCCESS";
      await db.transaction(async (transaction) => {
        // Refunds of one order finish one at a time (the lock Ops takes to
        // request one). Otherwise two could each miss the other's amount and
        // leave a fully refunded order marked partially refunded.
        // The status is read here too: the order may have been cancelled since
        // the batch was read.
        const [order] = await transaction.select({ status: commerceOrders.status })
          .from(commerceOrders).where(eq(commerceOrders.id, candidate.orderId)).for("update");
        if (!order) throw new Error("Refunded order was not found");
        const [locked] = await transaction.select({
          status: commerceRefunds.status,
          providerRefundId: commerceRefunds.providerRefundId,
        }).from(commerceRefunds).where(eq(commerceRefunds.id, candidate.refundId))
          .for("update").limit(1);
        if (locked?.status !== "processing") return;
        if (locked.providerRefundId !== null &&
          locked.providerRefundId !== providerRefund.cf_refund_id) {
          throw new RefundIdentityMismatchError();
        }
        await transaction.update(commerceRefunds).set({
          status: refundSucceeded ? "succeeded" : "failed",
          providerRefundId: providerRefund.cf_refund_id,
          providerStatus: providerRefund.refund_status,
          arn: providerRefund.refund_arn ?? null,
          processedAt: now,
          lastReconciledAt: now,
          reconciliationAttemptCount: 0,
          nextReconcileAt: null,
          lastReconciliationErrorCode: null,
          updatedAt: now,
        }).where(eq(commerceRefunds.id, candidate.refundId));
        if (refundSucceeded) {
          const [totals] = await transaction.select({
            refundedAmountMinor: sql<number>`coalesce(sum(${commerceRefunds.amountMinor}), 0)::int`,
          }).from(commerceRefunds).where(and(
            eq(commerceRefunds.paymentAttemptId, candidate.paymentAttemptId),
            eq(commerceRefunds.status, "succeeded"),
          ));
          await transaction.update(commerceOrders).set({
            paymentState: (totals?.refundedAmountMinor ?? 0) >= candidate.paymentAmountMinor
              ? "refunded"
              : "partially_refunded",
            updatedAt: now,
          }).where(eq(commerceOrders.id, candidate.orderId));
        }
        const eventType = refundSucceeded ? "refund_succeeded" : "refund_failed";
        const [orderEvent] = await transaction.insert(commerceOrderEvents).values({
          orderId: candidate.orderId,
          eventType,
          fromStatus: order.status,
          toStatus: order.status,
          idempotencyKey: `refund:${candidate.refundId}:${eventType}`,
        }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
        if (orderEvent) {
          await transaction.insert(notificationOutbox).values({
            orderEventId: orderEvent.id,
            kind: eventType,
          }).onConflictDoNothing();
        }
      });
      succeededCount += 1;
    } catch (error) {
      await deferRefundReconciliation({
        refundId: candidate.refundId,
        currentAttemptCount: candidate.reconciliationAttemptCount,
        errorCode: error instanceof RefundIdentityMismatchError
          ? "provider_identity_mismatch"
          : "provider_lookup_failed",
        now,
      });
      retried += 1;
      if (error instanceof RefundIdentityMismatchError) mismatched += 1;
      else failed += 1;
    }
  }
  return {
    processed,
    succeeded: succeededCount,
    retried,
    mismatched,
    failed,
  };
}
