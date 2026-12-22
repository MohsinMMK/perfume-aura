/**
 * Cancelling a paid order before dispatch. Callers authorize first:
 * `cancelOrderAction` in `commerce.ts` requires `commerce.refunds.manage`,
 * because a cancellation returns the customer's money. Not a "use server"
 * file, so nothing here is reachable from a browser directly.
 */
import {
  CASHFREE_REFUND_NOTE_MAX_LENGTH,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  eq,
  notificationOutbox,
  opsAuditEvents,
  restockOrderItemsInTransaction,
  runDomainTransaction,
  shipmentEvents,
  shipments,
} from "@perfume-aura/db";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isCashfreeRefundConfigured } from "./cashfree-refunds";
import { canCancelOrder } from "./commerce-fulfilment";
import { CommerceRefusal } from "./commerce-refusal";
import {
  insertRefundInTransaction,
  readRefundableInTransaction,
  REFUND_UNAVAILABLE_MESSAGE,
} from "./commerce-refunds";
import { assertShipmentUnchanged, nextShipmentUpdateTime } from "./commerce-shipments";
import { safeAuditMetadata } from "./ops-audit";
import { assertNoShiprocketBooking } from "./shiprocket-booking-state";

const REFUND_REASON_PREFIX = "Order cancelled: ";
export const CANCEL_REASON_MAX_LENGTH = CASHFREE_REFUND_NOTE_MAX_LENGTH - REFUND_REASON_PREFIX.length;

export const orderCancelSchema = z.object({
  orderId: z.string().uuid(),
  /** The shipment's `updated_at` when the page was rendered; absent without one. */
  expectedUpdatedAt: z.string().datetime().optional(),
  reason: z.string().trim()
    .min(5, "Use at least 5 characters.")
    .max(CANCEL_REASON_MAX_LENGTH, `Use at most ${CANCEL_REASON_MAX_LENGTH} characters.`),
});

export type OrderCancelInput = z.infer<typeof orderCancelSchema>;

export function readOrderCancelForm(formData: FormData) {
  return {
    orderId: formData.get("orderId"),
    expectedUpdatedAt: String(formData.get("expectedUpdatedAt") ?? "").trim() || undefined,
    reason: formData.get("reason"),
  };
}

/**
 * Cancels the order, its shipment and its sale in one transaction, with the
 * order row locked first: every bottle goes back to stock, whatever is left of
 * the payment becomes one refund request, and the actor is recorded. Returns
 * the refund to send after commit, or null when nothing is left to refund.
 *
 * It happens once: a second cancel, or one racing a dispatch, is refused by
 * the state it finds under the lock.
 */
export async function cancelPaidOrder(input: OrderCancelInput, actorUserId: string): Promise<string | null> {
  return runDomainTransaction(async (tx) => {
    const [order] = await tx.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
      paymentState: commerceOrders.paymentState,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new CommerceRefusal("Order was not found.");
    if (order.status === "cancelled") throw new CommerceRefusal("This order is already cancelled.");
    const [shipment] = await tx.select({
      id: shipments.id,
      status: shipments.status,
      courier: shipments.courier,
      trackingNumber: shipments.trackingNumber,
      updatedAt: shipments.updatedAt,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
    if (!canCancelOrder(order.status, shipment?.status ?? null)) {
      throw new CommerceRefusal("Only a paid order that has not shipped can be cancelled.");
    }
    if (!["paid", "partially_refunded", "refunded"].includes(order.paymentState)) {
      throw new CommerceRefusal("Only a paid order can be cancelled here. Unpaid checkouts close by themselves.");
    }

    // The courier must be told first, or it collects a parcel nobody ordered.
    if (shipment) await assertNoShiprocketBooking(tx, shipment.id);

    const refundable = await readRefundableInTransaction(tx, order.id);
    const refundAmountMinor = refundable?.remainingAmountMinor ?? 0;
    if (order.paymentState !== "refunded" && !refundable?.attempt.providerOrderId) {
      throw new CommerceRefusal("No captured Cashfree payment was found, so this order cannot be refunded here.");
    }
    if (refundAmountMinor > 0 && !isCashfreeRefundConfigured()) {
      throw new CommerceRefusal(REFUND_UNAVAILABLE_MESSAGE);
    }

    const now = nextShipmentUpdateTime(shipment);
    if (shipment && shipment.status !== "cancelled") {
      await tx.update(shipments).set({ status: "cancelled", updatedAt: now }).where(eq(shipments.id, shipment.id));
      const shipmentEventId = randomUUID();
      await tx.insert(shipmentEvents).values({
        id: shipmentEventId,
        shipmentId: shipment.id,
        orderId: order.id,
        source: "manual",
        actorId: actorUserId,
        fromStatus: shipment.status,
        toStatus: "cancelled",
        courier: shipment.courier,
        trackingNumber: shipment.trackingNumber,
        occurredAt: now,
        metadata: { order_cancelled: true },
        idempotencyKey: `ops:${shipment.id}:${shipmentEventId}`,
      });
    }

    const items = await tx.select({ orderItemId: commerceOrderItems.id, quantity: commerceOrderItems.quantity })
      .from(commerceOrderItems).where(eq(commerceOrderItems.orderId, order.id));
    const restockedBottles = await restockOrderItemsInTransaction(tx, {
      orderId: order.id,
      lines: items,
      idempotencyPrefix: "commerce-order-cancel",
      note: `Order ${order.orderNumber} cancelled`,
      actorUserId,
    });

    await tx.update(commerceOrders)
      .set({ status: "cancelled", cancelledAt: now, updatedAt: now })
      .where(eq(commerceOrders.id, order.id));
    const [event] = await tx.insert(commerceOrderEvents).values({
      orderId: order.id,
      eventType: "cancelled",
      fromStatus: order.status,
      toStatus: "cancelled",
      idempotencyKey: `ops-cancel:${order.id}`,
      actorId: actorUserId,
    }).returning({ id: commerceOrderEvents.id });
    if (!event) throw new Error("Order cancellation event could not be recorded");
    await tx.insert(notificationOutbox).values({ orderEventId: event.id, kind: "order_cancelled" });

    const refundId = refundable && refundAmountMinor > 0
      ? await insertRefundInTransaction(tx, {
        order,
        paymentAttemptId: refundable.attempt.id,
        requestKey: randomUUID(),
        amountMinor: refundAmountMinor,
        reason: `${REFUND_REASON_PREFIX}${input.reason}`,
        actorUserId,
      })
      : null;
    await tx.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.order.cancelled",
      targetType: "commerce_order",
      targetId: order.id,
      metadata: safeAuditMetadata({
        order_number: order.orderNumber,
        from_status: order.status,
        from_shipment_status: shipment?.status ?? null,
        reason: input.reason,
        restocked_bottles: restockedBottles,
        refund_paise: refundAmountMinor,
      }),
    });
    return refundId;
  });
}
