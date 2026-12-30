/**
 * Refund write path for Ops. Callers authorize first: the server actions in
 * `commerce.ts` require `commerce.refunds.manage`. Not a "use server" file, so
 * nothing here is reachable from a browser directly.
 *
 * A refund is saved, with its actor, before Cashfree is called, and is sent
 * under one key for its whole life. A crash or a lost answer therefore never
 * loses a refund or pays one twice: the storefront reconciliation sends one
 * that never went out and settles it, and "send again" repeats the same
 * request.
 */
import {
  and,
  CASHFREE_REFUND_NOTE_MAX_LENGTH,
  cashfreeRefundReference,
  commerceOrderEvents,
  commerceOrders,
  commerceRefunds,
  db,
  eq,
  inArray,
  isNull,
  notificationOutbox,
  opsAuditEvents,
  paymentAttempts,
  runDomainTransaction,
  sql,
  type DbTransaction,
} from "@perfume-aura/db";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CashfreeRefundRefusedError, isCashfreeRefundConfigured, requestCashfreeRefund } from "./cashfree-refunds";
import { CommerceRefusal } from "./commerce-refusal";
import { safeAuditMetadata } from "./ops-audit";

export const REFUND_UNAVAILABLE_MESSAGE =
  "Cashfree refunds are not set up in Ops yet, so no refund can be sent.";
export const REFUND_UNKNOWN_MESSAGE =
  "Refund outcome is being verified. Do not submit another refund.";
export const REFUND_FAILED_MESSAGE =
  "Cashfree did not send this refund. Reload the page, then send a new one.";

export const REFUND_REASON_MIN_LENGTH = 5;

const REFUND_TARGET = "commerce_refund";

/** Rupees as typed, to paise, without floating point: at most two decimals. */
function parseRupeesToPaise(value: string): number | undefined {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export const refundRequestSchema = z.object({
  orderId: z.string().uuid(),
  /** Made when the form was rendered, so a repeated submit is one refund. */
  requestKey: z.string().uuid(),
  amount: z.string().transform((value, context) => {
    const paise = parseRupeesToPaise(value);
    if (paise === undefined || paise <= 0) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Enter an amount in rupees, like 499 or 499.50." });
      return z.NEVER;
    }
    return paise;
  }),
  reason: z.string().trim()
    .min(REFUND_REASON_MIN_LENGTH, `Use at least ${REFUND_REASON_MIN_LENGTH} characters.`)
    .max(CASHFREE_REFUND_NOTE_MAX_LENGTH, `Use at most ${CASHFREE_REFUND_NOTE_MAX_LENGTH} characters.`),
});

export type RefundRequestInput = z.infer<typeof refundRequestSchema>;

export function readRefundRequestForm(formData: FormData) {
  return {
    orderId: formData.get("orderId"),
    requestKey: formData.get("requestKey"),
    amount: String(formData.get("amount") ?? ""),
    reason: formData.get("reason"),
  };
}

export const refundResendSchema = z.object({ refundId: z.string().uuid() });

type LockedOrder = Readonly<{ id: string; orderNumber: string; status: string; paymentState: string }>;

/** The captured Cashfree payment and what is left of it to refund. */
export async function readRefundableInTransaction(tx: DbTransaction, orderId: string) {
  const [attempt] = await tx.select({
    id: paymentAttempts.id,
    providerOrderId: paymentAttempts.providerOrderId,
    amountMinor: paymentAttempts.amountMinor,
  }).from(paymentAttempts).where(and(
    eq(paymentAttempts.orderId, orderId),
    eq(paymentAttempts.provider, "cashfree"),
    eq(paymentAttempts.status, "succeeded"),
  )).for("update").limit(1);
  if (!attempt) return null;
  const [totals] = await tx.select({
    reservedAmountMinor: sql<number>`coalesce(sum(${commerceRefunds.amountMinor}), 0)::int`,
  }).from(commerceRefunds).where(and(
    eq(commerceRefunds.paymentAttemptId, attempt.id),
    sql`${commerceRefunds.status} NOT IN ('failed', 'cancelled')`,
  ));
  return {
    attempt,
    remainingAmountMinor: attempt.amountMinor - (totals?.reservedAmountMinor ?? 0),
  };
}

/**
 * Saves a refund request with its order event and audit row. The caller holds
 * the order row lock and has checked the amount against what remains.
 */
export async function insertRefundInTransaction(
  tx: DbTransaction,
  input: Readonly<{
    order: LockedOrder;
    paymentAttemptId: string;
    requestKey: string;
    amountMinor: number;
    reason: string;
    actorUserId: string;
  }>,
): Promise<string> {
  const [refund] = await tx.insert(commerceRefunds).values({
    paymentAttemptId: input.paymentAttemptId,
    idempotencyKey: input.requestKey,
    status: "requested",
    currency: "INR",
    amountMinor: input.amountMinor,
    reason: input.reason,
    providerStatus: "REQUESTED",
  }).returning({ id: commerceRefunds.id });
  if (!refund) throw new Error("Refund request could not be persisted");
  await tx.insert(commerceOrderEvents).values({
    orderId: input.order.id,
    eventType: "refund_requested",
    idempotencyKey: `refund:${refund.id}:requested`,
    actorId: input.actorUserId,
  });
  await tx.insert(opsAuditEvents).values({
    id: randomUUID(),
    actorUserId: input.actorUserId,
    action: "commerce.refund.requested",
    targetType: REFUND_TARGET,
    targetId: refund.id,
    metadata: safeAuditMetadata({
      order_number: input.order.orderNumber,
      amount_paise: input.amountMinor,
      reason: input.reason,
    }),
  });
  return refund.id;
}

/** Saves one refund request, or finds the one this form already made. */
export async function prepareRefund(
  input: RefundRequestInput,
  actorUserId: string,
): Promise<Readonly<{ refundId: string; isRepeat: boolean }>> {
  if (!isCashfreeRefundConfigured()) throw new CommerceRefusal(REFUND_UNAVAILABLE_MESSAGE);
  return runDomainTransaction(async (tx) => {
    const [order] = await tx.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
      paymentState: commerceOrders.paymentState,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new CommerceRefusal("Order was not found.");

    const [earlier] = await tx.select({
      id: commerceRefunds.id,
      orderId: paymentAttempts.orderId,
      amountMinor: commerceRefunds.amountMinor,
      reason: commerceRefunds.reason,
    }).from(commerceRefunds)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
      .where(eq(commerceRefunds.idempotencyKey, input.requestKey)).limit(1);
    if (earlier) {
      if (
        earlier.orderId === order.id &&
        earlier.amountMinor === input.amount &&
        earlier.reason === input.reason
      ) {
        return { refundId: earlier.id, isRepeat: true };
      }
      throw new CommerceRefusal(
        "This form already sent a different refund. Refresh the page to see it before sending another.",
      );
    }

    if (order.paymentState !== "paid" && order.paymentState !== "partially_refunded") {
      throw new CommerceRefusal("Only a paid order can be refunded.");
    }
    const refundable = await readRefundableInTransaction(tx, order.id);
    if (!refundable?.attempt.providerOrderId) {
      throw new CommerceRefusal("No captured Cashfree payment was found for this order.");
    }
    if (input.amount > refundable.remainingAmountMinor) {
      throw new CommerceRefusal(
        refundable.remainingAmountMinor > 0
          ? "The amount is more than what is left to refund on this order."
          : "This order has nothing left to refund.",
        ["amount"],
        "More than what is left to refund.",
      );
    }
    const refundId = await insertRefundInTransaction(tx, {
      order,
      paymentAttemptId: refundable.attempt.id,
      requestKey: input.requestKey,
      amountMinor: input.amount,
      reason: input.reason,
      actorUserId,
    });
    return { refundId, isRepeat: false };
  });
}

/**
 * Checks that a refund may be sent again and records who asked. Only a refund
 * Cashfree never confirmed qualifies: it goes out under the same reference and
 * key, so Cashfree cannot pay it twice.
 */
export async function prepareRefundResend(refundId: string, actorUserId: string): Promise<void> {
  if (!isCashfreeRefundConfigured()) throw new CommerceRefusal(REFUND_UNAVAILABLE_MESSAGE);
  const [owner] = await db.select({ orderId: paymentAttempts.orderId })
    .from(commerceRefunds)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
    .where(eq(commerceRefunds.id, refundId)).limit(1);
  if (!owner) throw new CommerceRefusal("Refund was not found.");
  await runDomainTransaction(async (tx) => {
    const [order] = await tx.select({ orderNumber: commerceOrders.orderNumber })
      .from(commerceOrders).where(eq(commerceOrders.id, owner.orderId)).for("update").limit(1);
    const [refund] = await tx.select({
      status: commerceRefunds.status,
      amountMinor: commerceRefunds.amountMinor,
      providerRefundId: commerceRefunds.providerRefundId,
    }).from(commerceRefunds).where(eq(commerceRefunds.id, refundId)).for("update").limit(1);
    if (!order || !refund) throw new CommerceRefusal("Refund was not found.");
    if (!canResendRefund(refund)) {
      throw new CommerceRefusal("Cashfree already has this refund. Refresh the page to see its status.");
    }
    await tx.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.refund.resent",
      targetType: REFUND_TARGET,
      targetId: refundId,
      metadata: safeAuditMetadata({
        order_number: order.orderNumber,
        amount_paise: refund.amountMinor,
      }),
    });
  });
}

export type RefundOutcome = "accepted" | "unknown" | "failed";

/** What is known of a refund that was already asked for. */
export async function readRefundOutcome(refundId: string): Promise<RefundOutcome> {
  const [refund] = await db.select({
    status: commerceRefunds.status,
    providerRefundId: commerceRefunds.providerRefundId,
  }).from(commerceRefunds).where(eq(commerceRefunds.id, refundId)).limit(1);
  if (!refund) throw new Error("Refund was not found");
  if (refund.status === "failed" || refund.status === "cancelled") return "failed";
  return canResendRefund(refund) ? "unknown" : "accepted";
}

export function canResendRefund(refund: Readonly<{ status: string; providerRefundId: string | null }>): boolean {
  return (refund.status === "requested" || refund.status === "processing") && refund.providerRefundId === null;
}

/**
 * Sends a saved refund to Cashfree and stores the answer. Never throws for a
 * provider problem. A refund Cashfree refused and does not have is "failed",
 * which frees its amount for a new one. Any other problem leaves it reserved as
 * "unknown", and the storefront reconciliation decides its final status.
 */
export async function sendRefund(refundId: string): Promise<RefundOutcome> {
  const [refund] = await db.select({
    idempotencyKey: commerceRefunds.idempotencyKey,
    amountMinor: commerceRefunds.amountMinor,
    reason: commerceRefunds.reason,
    orderId: paymentAttempts.orderId,
    providerOrderId: paymentAttempts.providerOrderId,
  }).from(commerceRefunds)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
    .where(eq(commerceRefunds.id, refundId)).limit(1);
  if (!refund) throw new Error("Refund was not found");

  // An answer never reopens a refund that reconciliation settled meanwhile.
  const isOpen = and(
    eq(commerceRefunds.id, refundId),
    inArray(commerceRefunds.status, ["requested", "processing"]),
  );
  try {
    if (!refund.providerOrderId) throw new Error("Refund has no Cashfree order");
    const providerRefund = await requestCashfreeRefund({
      providerOrderId: refund.providerOrderId,
      refundId: cashfreeRefundReference(refund.idempotencyKey),
      idempotencyKey: refund.idempotencyKey,
      amountMinor: refund.amountMinor,
      reason: refund.reason,
    });
    await runDomainTransaction(async (tx) => {
      await tx.select({ id: commerceOrders.id }).from(commerceOrders)
        .where(eq(commerceOrders.id, refund.orderId)).for("update");
      const now = new Date();
      const updated = await tx.update(commerceRefunds).set({
        providerRefundId: providerRefund.cf_refund_id,
        providerStatus: providerRefund.refund_status,
        arn: providerRefund.refund_arn ?? null,
        status: "processing",
        lastReconciledAt: now,
        nextReconcileAt: null,
        updatedAt: now,
      }).where(isOpen).returning({ id: commerceRefunds.id });
      if (updated.length === 0) return;
      const [event] = await tx.insert(commerceOrderEvents).values({
        orderId: refund.orderId,
        eventType: "refund_processing",
        idempotencyKey: `refund:${refundId}:processing`,
      }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
      if (event) {
        await tx.insert(notificationOutbox).values({
          orderEventId: event.id,
          kind: "refund_processing",
        }).onConflictDoNothing();
      }
    });
    return "accepted";
  } catch (error) {
    if (error instanceof CashfreeRefundRefusedError) {
      const now = new Date();
      await db.update(commerceRefunds).set({
        status: "failed",
        providerStatus: "REFUSED",
        processedAt: now,
        lastReconciledAt: now,
        nextReconcileAt: null,
        updatedAt: now,
      }).where(and(isOpen, isNull(commerceRefunds.providerRefundId)));
      console.error("[Cashfree refund] refused", { code: error.code });
      return readRefundOutcome(refundId);
    }
    await db.update(commerceRefunds).set({
      status: "processing",
      providerStatus: "REQUEST_UNKNOWN",
      lastReconciledAt: null,
      nextReconcileAt: null,
      updatedAt: new Date(),
    }).where(and(isOpen, isNull(commerceRefunds.providerRefundId)));
    console.error("[Cashfree refund] provider outcome requires reconciliation", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return "unknown";
  }
}
