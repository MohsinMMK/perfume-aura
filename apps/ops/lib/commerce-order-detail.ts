/**
 * Order detail read for Ops. A plain module, not "use server": its function
 * takes the viewer's payment visibility, so only an authorized caller in
 * `commerce.ts` may reach it.
 */
import {
  and,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceRefunds,
  commerceReturnItems,
  commerceReturns,
  db,
  desc,
  eq,
  paymentAttempts,
  shipmentEvents,
  shipments,
  sql,
  user,
} from "@perfume-aura/db";
import { z } from "zod";
import {
  canCancelOrder,
  PARCEL_RECEIVED_EVENT_TYPE,
  readShippingAddressSnapshot,
  visibleOrderEvents,
  type ShipmentStatus,
  type ShippingAddressView,
} from "./commerce-fulfilment";
import { canResendRefund } from "./commerce-refunds";
import { isShiprocketConfigured } from "./shiprocket";
import { readBookingState } from "./shiprocket-booking-state";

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
    /** What was captured less every refund that has not failed. */
    refundableAmountMinor: number;
    /** Cashfree shows a payment made after closing that it does not call paid. */
    hasUnconfirmedLatePayment: boolean;
    /** Newest first. */
    refunds: Array<{
      id: string;
      status: string;
      amountMinor: number;
      reason: string;
      arn: string | null;
      createdAt: Date;
      processedAt: Date | null;
      /** Cashfree never confirmed it, so it may be sent again. */
      canResend: boolean;
    }>;
  } | null;
  /** Paid and not dispatched; the page also checks the viewer's capability. */
  canCancel: boolean;
  /** A returned-to-origin parcel staff have not yet received back. */
  awaitsParcel: boolean;
  returns: Array<{
    id: string;
    status: string;
    reason: string;
    bottles: number;
    requestedAt: Date;
  }>;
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
    /** The courier's own words; null for a staff save. */
    carrierStatusText: string | null;
    actorName: string | null;
    occurredAt: Date;
  }>;
  /** What staff can do with Shiprocket here; null while it is not connected. */
  booking: {
    /** `none`, a booking that stopped half way, or one with its AWB. */
    stage: "none" | "unfinished" | "booked";
    isPickupRequested: boolean;
    /** The unfinished booking's parcel, which must be used to finish it. */
    parcel: { weightGrams: number; lengthCm: number; breadthCm: number; heightCm: number } | null;
  } | null;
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

  const [paymentRows, refunds, returns, items, events, shipmentRows, shipmentHistory] = await Promise.all([
    // Payment state and totals are read only for payment managers, as the list does.
    canManagePayments
      ? db.select({
        paymentState: sql<string | null>`CASE WHEN ${commerceOrders.paymentState} IN ('cod_due', 'cod_collected') THEN NULL ELSE ${commerceOrders.paymentState}::text END`,
        subtotalAmountMinor: commerceOrders.subtotalAmountMinor,
        shippingAmountMinor: commerceOrders.shippingAmountMinor,
        taxAmountMinor: commerceOrders.taxAmountMinor,
        discountAmountMinor: commerceOrders.discountAmountMinor,
        totalAmountMinor: commerceOrders.totalAmountMinor,
        capturedAmountMinor: sql<number>`coalesce((SELECT sum(${paymentAttempts.amountMinor}) FROM ${paymentAttempts} WHERE ${paymentAttempts.orderId} = ${order.id} AND ${paymentAttempts.provider} = 'cashfree' AND ${paymentAttempts.status} = 'succeeded'), 0)::int`,
        hasUnconfirmedLatePayment: sql<boolean>`(${commerceOrders.status} = 'cancelled' AND ${commerceOrders.paymentState} = 'failed' AND EXISTS (SELECT 1 FROM ${paymentAttempts} WHERE ${paymentAttempts.orderId} = ${order.id} AND ${paymentAttempts.lastReconciliationErrorCode} = 'late_payment_unconfirmed'))`,
      }).from(commerceOrders).where(eq(commerceOrders.id, order.id)).limit(1)
      : Promise.resolve([]),
    canManagePayments
      ? db.select({
        id: commerceRefunds.id,
        status: commerceRefunds.status,
        amountMinor: commerceRefunds.amountMinor,
        reason: commerceRefunds.reason,
        arn: commerceRefunds.arn,
        providerRefundId: commerceRefunds.providerRefundId,
        createdAt: commerceRefunds.createdAt,
        processedAt: commerceRefunds.processedAt,
      }).from(commerceRefunds)
        .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
        .where(eq(paymentAttempts.orderId, order.id))
        .orderBy(desc(commerceRefunds.createdAt), desc(commerceRefunds.id))
      : Promise.resolve([]),
    db.select({
      id: commerceReturns.id,
      status: commerceReturns.status,
      reason: commerceReturns.reason,
      bottles: sql<number>`coalesce(sum(${commerceReturnItems.quantity}), 0)::int`,
      requestedAt: commerceReturns.requestedAt,
    }).from(commerceReturns)
      .leftJoin(commerceReturnItems, eq(commerceReturnItems.returnId, commerceReturns.id))
      .where(eq(commerceReturns.orderId, order.id))
      .groupBy(commerceReturns.id)
      .orderBy(desc(commerceReturns.requestedAt)),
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
      id: shipments.id,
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
      carrierStatusText: shipmentEvents.carrierStatusText,
      actorName: user.name,
      occurredAt: shipmentEvents.occurredAt,
    }).from(shipmentEvents)
      .leftJoin(user, eq(user.id, shipmentEvents.actorId))
      .where(and(
        eq(shipmentEvents.orderId, order.id),
        // Booking bookkeeping is not a shipment change.
        sql`(NOT ${shipmentEvents.metadata} ? 'shiprocket_step' OR ${shipmentEvents.fromStatus} IS DISTINCT FROM ${shipmentEvents.toStatus})`,
      ))
      .orderBy(desc(shipmentEvents.occurredAt), desc(shipmentEvents.recordedAt))
      .limit(100),
  ]);

  const paymentRow = paymentRows[0];
  const shipmentRow = shipmentRows[0];
  let shipment: CommerceOrderDetail["shipment"] = null;
  let booking: CommerceOrderDetail["booking"] = null;
  if (shipmentRow) {
    const { id: shipmentId, ...savedShipment } = shipmentRow;
    shipment = savedShipment;
    if (isShiprocketConfigured()) {
      const { active } = await readBookingState(db, shipmentId);
      booking = {
        stage: !active ? "none" : active.awb ? "booked" : "unfinished",
        isPickupRequested: active?.isPickupRequested ?? false,
        parcel: active && !active.awb ? {
          weightGrams: active.weightGrams,
          lengthCm: active.lengthCm,
          breadthCm: active.breadthCm,
          heightCm: active.heightCm,
        } : null,
      };
    }
  }
  let payment: CommerceOrderDetail["payment"] = null;
  if (paymentRow) {
    const { capturedAmountMinor, ...amounts } = paymentRow;
    const reservedAmountMinor = refunds
      .filter((refund) => refund.status !== "failed" && refund.status !== "cancelled")
      .reduce((total, refund) => total + refund.amountMinor, 0);
    payment = {
      ...amounts,
      refundableAmountMinor: Math.max(0, capturedAmountMinor - reservedAmountMinor),
      refunds: refunds.map(({ providerRefundId, ...refund }) => ({
        ...refund,
        canResend: canResendRefund({ status: refund.status, providerRefundId }),
      })),
    };
  }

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
    payment,
    canCancel: canCancelOrder(order.status, shipment?.status ?? null),
    awaitsParcel: shipment?.status === "rto"
      && !events.some((event) => event.eventType === PARCEL_RECEIVED_EVENT_TYPE),
    returns,
    items,
    events: visibleOrderEvents(events, canManagePayments),
    shipment,
    shipmentHistory,
    booking,
  };
}
