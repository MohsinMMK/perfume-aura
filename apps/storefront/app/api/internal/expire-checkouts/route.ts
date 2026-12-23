import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import {
  and,
  asc,
  checkoutSessions,
  commerceOrders,
  db,
  eq,
  inArray,
  lte,
  paymentAttempts,
} from "@perfume-aura/db";
import { getCashfreeOrder, hasUnsettledCashfreePayment } from "@/lib/cashfree";
import { deleteExpiredCarts } from "@/lib/durable-cart";
import { deleteExpiredRateLimits } from "@/lib/inquiry-security";
import { startMaintenanceBudget } from "@/lib/maintenance-budget";
import { recoverCashfreePaymentBinding } from "@/lib/payment-binding-recovery";
import { cancelCashfreePaymentAttempt } from "@/lib/payment-finalizer-client";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    if (Number(process.env.CASHFREE_PAYMENT_TTL_MINUTES) !== 20) {
      throw new Error("Cashfree payment TTL must be configured to 20 minutes");
    }
    const now = new Date();
    const candidates = await db.select({
      checkoutSessionId: checkoutSessions.id,
      paymentAttemptId: paymentAttempts.id,
      orderNumber: commerceOrders.orderNumber,
      amountMinor: paymentAttempts.amountMinor,
      providerOrderId: paymentAttempts.providerOrderId,
    }).from(checkoutSessions)
      .innerJoin(commerceOrders, eq(commerceOrders.checkoutSessionId, checkoutSessions.id))
      .innerJoin(paymentAttempts, and(
        eq(paymentAttempts.orderId, commerceOrders.id),
        eq(paymentAttempts.provider, "cashfree"),
      ))
      .where(and(
        inArray(checkoutSessions.status, ["open", "payment_pending"]),
        lte(checkoutSessions.expiresAt, now),
      ))
      .orderBy(asc(checkoutSessions.expiresAt), asc(checkoutSessions.id))
      .limit(100);

    let expiredCheckoutCount = 0;
    let releasedReservationCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const isOutOfTime = startMaintenanceBudget();
    for (const candidate of candidates) {
      if (isOutOfTime()) break;
      let providerOrderId = candidate.providerOrderId;
      let recoveredProviderStatus:
        | "ACTIVE"
        | "PAID"
        | "EXPIRED"
        | "TERMINATED"
        | "ABSENT"
        | undefined;
      if (!providerOrderId) {
        try {
          const recovery = await recoverCashfreePaymentBinding({
            paymentAttemptId: candidate.paymentAttemptId,
            createdOrderNumber: candidate.orderNumber,
            expectedAmountMinor: candidate.amountMinor,
            boundAt: now,
          });
          if (recovery.kind === "pending") {
            skippedCount += 1;
            continue;
          }
          if (recovery.kind === "bound") {
            providerOrderId = recovery.providerOrderId;
          }
          recoveredProviderStatus = recovery.kind === "absent"
            ? "ABSENT"
            : recovery.providerStatus;
        } catch (error) {
          console.warn("[checkout expiry] provider binding recovery failed", {
            checkoutSessionId: candidate.checkoutSessionId,
            name: error instanceof Error ? error.name : "UnknownError",
          });
          failedCount += 1;
          continue;
        }
      }
      if (providerOrderId || recoveredProviderStatus) {
        try {
          const providerStatus = recoveredProviderStatus ??
            (providerOrderId ? (await getCashfreeOrder(providerOrderId)).order_status : undefined);
          if (
            providerStatus !== "ABSENT" &&
            providerStatus !== "EXPIRED" &&
            providerStatus !== "TERMINATED"
          ) {
            skippedCount += 1;
            continue;
          }
          // Cancelling refuses any later payment, so keep the order open until
          // Cashfree has settled every payment made on it.
          if (
            providerStatus !== "ABSENT" &&
            await hasUnsettledCashfreePayment(providerOrderId ?? candidate.orderNumber)
          ) {
            console.warn("[checkout expiry] payment not settled; order kept open", {
              checkoutSessionId: candidate.checkoutSessionId,
            });
            skippedCount += 1;
            continue;
          }
        } catch (error) {
          console.warn("[checkout expiry] provider status lookup failed", {
            checkoutSessionId: candidate.checkoutSessionId,
            name: error instanceof Error ? error.name : "UnknownError",
          });
          failedCount += 1;
          continue;
        }
      }

      try {
        const result = await cancelCashfreePaymentAttempt({
          paymentAttemptId: candidate.paymentAttemptId,
          reason: "expired",
          cancelledAt: now,
        });
        if (!result.idempotent) {
          expiredCheckoutCount += 1;
          releasedReservationCount += result.releasedCount;
        }
      } catch (error) {
        // A concurrent finalization owns the checkout lock and wins safely;
        // leave that candidate for the next bounded maintenance run instead of
        // failing the entire batch.
        console.warn("[checkout expiry] cancellation transition skipped", {
          checkoutSessionId: candidate.checkoutSessionId,
          name: error instanceof Error ? error.name : "UnknownError",
        });
        skippedCount += 1;
      }
    }
    const result = {
      expiredCheckoutCount,
      releasedReservationCount,
      skippedCount,
      failedCount,
      deletedCartCount: await deleteExpiredCarts(now),
      deletedRateLimitCount: await deleteExpiredRateLimits(now),
    };
    // Cashfree could not be asked about some orders: their bottles stay held.
    if (failedCount > 0) return NextResponse.json({ status: "degraded", ...result }, { status: 503 });
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[checkout expiry] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Checkout expiry failed" }, { status: 500 });
  }
}
