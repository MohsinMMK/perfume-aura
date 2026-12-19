/**
 * Order detail read for Ops. A plain module, not "use server": its function
 * takes the viewer's payment visibility, so only an authorized caller in
 * `commerce.ts` may reach it.
 */
import {
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  db,
  desc,
  eq,
  shipmentEvents,
  shipments,
  sql,
  user,
} from "@perfume-aura/db";
import { z } from "zod";
import {
  readShippingAddressSnapshot,
  visibleOrderEvents,
  type ShipmentStatus,
  type ShippingAddressView,
} from "./commerce-fulfilment";

export type CommerceOrderDetail = {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    isAccountOrder: boolean;
    guestEmail: string | null;
    placedAt: Date;
    cancelledAt: Date | null;
    shippingAddress: ShippingAddressView;
  };
  /** Present only for `commerce.refunds.manage`; integer INR paise. */
  payment: {
    paymentState: string | null;
    subtotalAmountMinor: number;
    shippingAmountMinor: number;
    taxAmountMinor: number;
    discountAmountMinor: number;
    totalAmountMinor: number;
  } | null;
  items: Array<{
    id: string;
    productName: string;
    sku: string;
    sizeMl: number;
    quantity: number;
    fulfilledQuantity: number;
    /** Null unless the viewer can manage payments. */
    unitPriceAmountMinor: number | null;
    lineTotalAmountMinor: number | null;
  }>;
  events: Array<{
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    actorName: string | null;
    createdAt: Date;
  }>;
  shipment: {
    status: ShipmentStatus;
    courier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    packedAt: Date | null;
    shippedAt: Date | null;
    outForDeliveryAt: Date | null;
    lastDeliveryFailureAt: Date | null;
    deliveryFailureReason: string | null;
    deliveredAt: Date | null;
    rtoAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  /** Newest first: every recorded shipment change, from `shipment_events`. */
  shipmentHistory: Array<{
    id: string;
    source: "manual" | "webhook" | "poll";
    fromStatus: ShipmentStatus | null;
    toStatus: ShipmentStatus;
    courier: string | null;
    trackingNumber: string | null;
    actorName: string | null;
    occurredAt: Date;
  }>;
};

const orderNumberSchema = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9-]+$/);

/**
 * Reads one order for the Ops order page. Callers authorize first:
 * `getCommerceOrderDetail` in `commerce.ts` requires `commerce.view` and passes
 * whether the viewer holds `commerce.refunds.manage`. Without it, payment
 * state, totals and item prices are never read, and payment or refund events
 * are not named in the history.
 */
export async function readCommerceOrderDetail(
  orderNumber: string,
  { canManagePayments }: Readonly<{ canManagePayments: boolean }>,
): Promise<CommerceOrderDetail | null> {
  const parsedOrderNumber = orderNumberSchema.safeParse(orderNumber);
  if (!parsedOrderNumber.success) return null;

  const [order] = await db.select({
    id: commerceOrders.id,
    orderNumber: commerceOrders.orderNumber,
    status: commerceOrders.status,
    customerUserId: commerceOrders.customerUserId,
    guestEmail: commerceOrders.guestEmail,
    placedAt: commerceOrders.placedAt,
    cancelledAt: commerceOrders.cancelledAt,
    shippingAddressSnapshot: commerceOrders.shippingAddressSnapshot,
  }).from(commerceOrders).where(eq(commerceOrders.orderNumber, parsedOrderNumber.data)).limit(1);
  if (!order) return null;

  const [paymentRows, items, events, shipmentRows, shipmentHistory] = await Promise.all([
    // Payment state and totals are read only for payment managers, as the list does.
    canManagePayments
      ? db.select({
        paymentState: sql<string | null>`CASE WHEN ${commerceOrders.paymentState} IN ('cod_due', 'cod_collected') THEN NULL ELSE ${commerceOrders.paymentState}::text END`,
        subtotalAmountMinor: commerceOrders.subtotalAmountMinor,
        shippingAmountMinor: commerceOrders.shippingAmountMinor,
        taxAmountMinor: commerceOrders.taxAmountMinor,
        discountAmountMinor: commerceOrders.discountAmountMinor,
        totalAmountMinor: commerceOrders.totalAmountMinor,
      }).from(commerceOrders).where(eq(commerceOrders.id, order.id)).limit(1)
      : Promise.resolve([]),
    db.select({
      id: commerceOrderItems.id,
      productName: commerceOrderItems.productNameSnapshot,
      sku: commerceOrderItems.skuSnapshot,
      sizeMl: commerceOrderItems.sizeMlSnapshot,
      quantity: commerceOrderItems.quantity,
      fulfilledQuantity: commerceOrderItems.fulfilledQuantity,
      unitPriceAmountMinor: canManagePayments
        ? commerceOrderItems.unitPriceAmountMinor
        : sql<number | null>`null::integer`,
      lineTotalAmountMinor: canManagePayments
        ? commerceOrderItems.lineTotalAmountMinor
        : sql<number | null>`null::integer`,
    }).from(commerceOrderItems)
      .where(eq(commerceOrderItems.orderId, order.id))
      .orderBy(commerceOrderItems.createdAt, commerceOrderItems.id),
    db.select({
      id: commerceOrderEvents.id,
      eventType: commerceOrderEvents.eventType,
      fromStatus: commerceOrderEvents.fromStatus,
      toStatus: commerceOrderEvents.toStatus,
      actorName: user.name,
      createdAt: commerceOrderEvents.createdAt,
    }).from(commerceOrderEvents)
      .leftJoin(user, eq(user.id, commerceOrderEvents.actorId))
      .where(eq(commerceOrderEvents.orderId, order.id))
      .orderBy(commerceOrderEvents.createdAt, commerceOrderEvents.id)
      .limit(200),
    db.select({
      status: shipments.status,
      courier: shipments.courier,
      trackingNumber: shipments.trackingNumber,
      trackingUrl: shipments.trackingUrl,
      packedAt: shipments.packedAt,
      shippedAt: shipments.shippedAt,
      outForDeliveryAt: shipments.outForDeliveryAt,
      lastDeliveryFailureAt: shipments.lastDeliveryFailureAt,
      deliveryFailureReason: shipments.deliveryFailureReason,
      deliveredAt: shipments.deliveredAt,
      rtoAt: shipments.rtoAt,
      createdAt: shipments.createdAt,
      updatedAt: shipments.updatedAt,
    }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
    // Raw courier payloads and free-form metadata are never read here.
    db.select({
      id: shipmentEvents.id,
      source: shipmentEvents.source,
      fromStatus: shipmentEvents.fromStatus,
      toStatus: shipmentEvents.toStatus,
      courier: shipmentEvents.courier,
      trackingNumber: shipmentEvents.trackingNumber,
      actorName: user.name,
      occurredAt: shipmentEvents.occurredAt,
    }).from(shipmentEvents)
      .leftJoin(user, eq(user.id, shipmentEvents.actorId))
      .where(eq(shipmentEvents.orderId, order.id))
      .orderBy(desc(shipmentEvents.occurredAt), desc(shipmentEvents.recordedAt))
      .limit(100),
  ]);

  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      isAccountOrder: order.customerUserId !== null,
      guestEmail: order.guestEmail,
      placedAt: order.placedAt,
      cancelledAt: order.cancelledAt,
      shippingAddress: readShippingAddressSnapshot(order.shippingAddressSnapshot),
    },
    payment: paymentRows[0] ?? null,
    items,
    events: visibleOrderEvents(events, canManagePayments),
    shipment: shipmentRows[0] ?? null,
    shipmentHistory,
  };
}
