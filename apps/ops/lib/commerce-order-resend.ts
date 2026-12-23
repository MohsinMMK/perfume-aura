/**
 * Sends the bottles of a returned parcel to the customer again. Callers
 * authorize first: the server action in `commerce.ts` requires
 * `commerce.shipments.update`. Not a "use server" file, so nothing here is
 * reachable from a browser directly.
 */
import { randomUUID } from "node:crypto";
import {
  and,
  applyMovementInTransaction,
  asc,
  availableQuantity,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceRefunds,
  commerceReturns,
  countOrderResends,
  eq,
  inArray,
  opsAuditEvents,
  ORDER_SENT_AGAIN_EVENT_TYPE,
  orderRoundSuffix,
  paymentAttempts,
  productVariants,
  runDomainTransaction,
  shipmentEvents,
  shipments,
} from "@perfume-aura/db";
import { z } from "zod";
import { CommerceRefusal } from "./commerce-refusal";
import { assertShipmentUnchanged, nextShipmentUpdateTime } from "./commerce-shipments";
import { safeAuditMetadata } from "./ops-audit";
import { readBookingState } from "./shiprocket-booking-state";

export const orderResendSchema = z.object({
  orderId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime(),
});

export type OrderResendInput = z.infer<typeof orderResendSchema>;

export function readOrderResendForm(formData: FormData) {
  return { orderId: formData.get("orderId"), expectedUpdatedAt: formData.get("expectedUpdatedAt") };
}

/**
 * Takes the order's bottles from ready stock and puts the order back to be
 * packed, in one transaction with the order row locked first. The returned
 * parcel must be back at the shop and all of its money still here: every bottle
 * goes out again, so one already paid back would be given away.
 *
 * The same shipment row starts over; its earlier trip stays in
 * `shipment_events`. Everything keyed "once per order" is keyed by the number
 * of earlier resends too, so the new trip has its own events and emails.
 */
export async function sendOrderAgain(input: OrderResendInput, actorUserId: string): Promise<void> {
  await runDomainTransaction(async (tx) => {
    const [order] = await tx.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
      paymentState: commerceOrders.paymentState,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new CommerceRefusal("Order was not found.");
    const [shipment] = await tx.select({
      id: shipments.id,
      status: shipments.status,
      courier: shipments.courier,
      trackingNumber: shipments.trackingNumber,
      updatedAt: shipments.updatedAt,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
    if (order.status !== "returned" || shipment?.status !== "rto") {
      throw new CommerceRefusal("Only an order whose parcel came back to the shop can be sent again.");
    }
    const earlierResends = await countOrderResends(tx, order.id);
    const [received] = await tx.select({ id: commerceOrderEvents.id }).from(commerceOrderEvents)
      .where(eq(commerceOrderEvents.idempotencyKey, `parcel-received:${order.id}${orderRoundSuffix(earlierResends)}`)).limit(1);
    if (!received) throw new CommerceRefusal("Receive the returned parcel first, then send it again.");
    if (order.paymentState === "partially_refunded") {
      throw new CommerceRefusal("Part of the customer's money has gone back, so the whole order cannot be sent again. Refund the rest instead.");
    }
    if (order.paymentState !== "paid") {
      throw new CommerceRefusal("The customer has their money back, so this order cannot be sent again.");
    }
    const [openRefund] = await tx.select({ id: commerceRefunds.id }).from(commerceRefunds)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
      .where(and(eq(paymentAttempts.orderId, order.id), inArray(commerceRefunds.status, ["requested", "processing"]))).limit(1);
    if (openRefund) throw new CommerceRefusal("A refund for this order is on its way, so it cannot be sent again.");
    const [openReturn] = await tx.select({ id: commerceReturns.id }).from(commerceReturns)
      .where(and(eq(commerceReturns.orderId, order.id), inArray(commerceReturns.status, ["requested", "approved", "received"]))).limit(1);
    if (openReturn) throw new CommerceRefusal("The customer's return for this order is still open. Finish it first.");

    const items = await tx.select({
      id: commerceOrderItems.id,
      variantId: commerceOrderItems.variantId,
      name: commerceOrderItems.productNameSnapshot,
      sizeMl: commerceOrderItems.sizeMlSnapshot,
      quantity: commerceOrderItems.quantity,
    }).from(commerceOrderItems).where(eq(commerceOrderItems.orderId, order.id))
      .orderBy(asc(commerceOrderItems.variantId), asc(commerceOrderItems.id));
    const variantIds = items.flatMap((item) => item.variantId ?? []);
    const stock = new Map((await tx.select({
      id: productVariants.id,
      onHand: productVariants.quantityOnHand,
      reserved: productVariants.qtyReserved,
    }).from(productVariants).where(inArray(productVariants.id, variantIds))
      .orderBy(asc(productVariants.id)).for("update"))
      .map((row) => [row.id, availableQuantity(row.onHand, row.reserved)]));
    const round = earlierResends + 1;
    const suffix = orderRoundSuffix(round);
    let bottles = 0;
    for (const item of items) {
      const bottle = `${item.name} ${item.sizeMl} ml`;
      if (!item.variantId) throw new CommerceRefusal(`${bottle} is no longer in the catalog, so this order cannot be sent again.`);
      const ready = stock.get(item.variantId) ?? 0;
      if (ready < item.quantity) {
        throw new CommerceRefusal(`${bottle}: ${item.quantity} needed, ${ready} ready. Fill bottles first, then send it again.`);
      }
      stock.set(item.variantId, ready - item.quantity);
      await applyMovementInTransaction(tx, {
        variantId: item.variantId,
        type: "sale",
        quantity: item.quantity,
        refType: "commerce_order",
        refId: order.id,
        note: `Order ${order.orderNumber} sent again`,
        userId: actorUserId,
        idempotencyKey: `commerce-resend${suffix}:${item.id}`,
      });
      bottles += item.quantity;
    }

    // The trip this booking was for is over; the next one gets its own.
    const { active } = await readBookingState(tx, shipment.id);
    const now = nextShipmentUpdateTime(shipment);
    await tx.update(shipments).set({
      status: "pending",
      courier: null,
      trackingNumber: null,
      trackingUrl: null,
      packedAt: null,
      shippedAt: null,
      outForDeliveryAt: null,
      lastDeliveryFailureAt: null,
      deliveryFailureReason: null,
      deliveredAt: null,
      rtoAt: null,
      updatedAt: now,
    }).where(eq(shipments.id, shipment.id));
    await tx.insert(shipmentEvents).values({
      shipmentId: shipment.id,
      orderId: order.id,
      source: "manual",
      actorId: actorUserId,
      fromStatus: shipment.status,
      toStatus: "pending",
      courier: shipment.courier,
      trackingNumber: shipment.trackingNumber,
      occurredAt: now,
      metadata: {
        sent_again: true,
        ...(active ? { shiprocket_attempt: active.attempt, shiprocket_step: "released" } : {}),
      },
      idempotencyKey: active ? `shiprocket:released:${shipment.id}:${active.attempt}` : `ops:${shipment.id}:${randomUUID()}`,
    });

    await tx.update(commerceOrders).set({ status: "processing", updatedAt: now }).where(eq(commerceOrders.id, order.id));
    await tx.update(commerceOrderItems).set({ fulfilledQuantity: 0 }).where(eq(commerceOrderItems.orderId, order.id));
    await tx.insert(commerceOrderEvents).values({
      orderId: order.id,
      eventType: ORDER_SENT_AGAIN_EVENT_TYPE,
      fromStatus: order.status,
      toStatus: "processing",
      idempotencyKey: `sent-again:${order.id}${suffix}`,
      actorId: actorUserId,
    });
    await tx.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.order.sent_again",
      targetType: "commerce_order",
      targetId: order.id,
      metadata: safeAuditMetadata({ order_number: order.orderNumber, bottles, resend_number: round }),
    });
  });
}
