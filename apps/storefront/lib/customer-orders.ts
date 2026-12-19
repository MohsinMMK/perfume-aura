import { createHash } from "node:crypto";
import {
  and,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceRefunds,
  commerceReturns,
  db,
  desc,
  eq,
  paymentAttempts,
  reviews,
  shipments,
  sql,
} from "@perfume-aura/db";
import {
  customerOrderStatusLabel,
  customerOrderTimeline,
  customerShipmentView,
} from "./customer-order-tracking";

export async function listCustomerOrders(userId: string) {
  return db.select({
    orderNumber: commerceOrders.orderNumber,
    status: commerceOrders.status,
    paymentState: commerceOrders.paymentState,
    totalAmountMinor: commerceOrders.totalAmountMinor,
    placedAt: commerceOrders.placedAt,
  }).from(commerceOrders)
    .where(eq(commerceOrders.customerUserId, userId))
    .orderBy(desc(commerceOrders.placedAt))
    .limit(100);
}

export async function getCustomerOrder(userId: string, orderNumber: string) {
  const [order] = await db.select({
    id: commerceOrders.id,
    orderNumber: commerceOrders.orderNumber,
    status: commerceOrders.status,
    paymentState: commerceOrders.paymentState,
    currency: commerceOrders.currency,
    subtotalAmountMinor: commerceOrders.subtotalAmountMinor,
    shippingAmountMinor: commerceOrders.shippingAmountMinor,
    taxAmountMinor: commerceOrders.taxAmountMinor,
    discountAmountMinor: commerceOrders.discountAmountMinor,
    totalAmountMinor: commerceOrders.totalAmountMinor,
    shippingAddressSnapshot: commerceOrders.shippingAddressSnapshot,
    placedAt: commerceOrders.placedAt,
  }).from(commerceOrders).where(and(
    eq(commerceOrders.orderNumber, orderNumber),
    eq(commerceOrders.customerUserId, userId),
  )).limit(1);
  if (!order) return null;

  const [items, eventRows, shipmentRows, refundRows, returnRows] = await Promise.all([
    db.select({
      id: commerceOrderItems.id,
      productName: commerceOrderItems.productNameSnapshot,
      sku: commerceOrderItems.skuSnapshot,
      sizeMl: commerceOrderItems.sizeMlSnapshot,
      unitPriceAmountMinor: commerceOrderItems.unitPriceAmountMinor,
      quantity: commerceOrderItems.quantity,
      fulfilledQuantity: commerceOrderItems.fulfilledQuantity,
      lineTotalAmountMinor: commerceOrderItems.lineTotalAmountMinor,
      reviewStatus: reviews.status,
    }).from(commerceOrderItems)
      .leftJoin(reviews, eq(reviews.orderItemId, commerceOrderItems.id))
      .where(eq(commerceOrderItems.orderId, order.id)),
    orderTimelineEvents(order.id),
    db.select({
      ...customerShipmentColumns,
      returnWindowOpen: sql<boolean>`${shipments.deliveredAt} is not null and ${shipments.deliveredAt} >= now() - interval '7 days'`,
    }).from(shipments).where(eq(shipments.orderId, order.id)).orderBy(desc(shipments.createdAt)).limit(1),
    db.select({
      status: commerceRefunds.status,
      amountMinor: commerceRefunds.amountMinor,
      createdAt: commerceRefunds.createdAt,
      processedAt: commerceRefunds.processedAt,
    }).from(commerceRefunds)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
      .where(eq(paymentAttempts.orderId, order.id))
      .orderBy(desc(commerceRefunds.createdAt)),
    db.select({
      id: commerceReturns.id,
      status: commerceReturns.status,
      reason: commerceReturns.reason,
      requestedAt: commerceReturns.requestedAt,
    }).from(commerceReturns)
      .where(eq(commerceReturns.orderId, order.id))
      .orderBy(desc(commerceReturns.requestedAt)),
  ]);
  const shipmentRow = shipmentRows[0];
  return {
    ...order,
    statusLabel: customerOrderStatusLabel(order.status),
    paymentMethod: "UPI" as const,
    items,
    shipment: customerShipmentView(shipmentRow),
    returnWindowOpen: shipmentRow?.returnWindowOpen === true,
    refunds: refundRows,
    returns: returnRows,
    timeline: customerOrderTimeline(eventRows),
  };
}

/**
 * Shipment columns a customer may see. Milestone times come from order
 * events; `delivery_failure_reason` and `shipment_events` stay staff-only.
 */
const customerShipmentColumns = {
  status: shipments.status,
  courier: shipments.courier,
  trackingNumber: shipments.trackingNumber,
  trackingUrl: shipments.trackingUrl,
};

function orderTimelineEvents(orderId: string) {
  // Only the type and time: actor ids, metadata and idempotency keys stay unread.
  return db.select({ eventType: commerceOrderEvents.eventType, createdAt: commerceOrderEvents.createdAt })
    .from(commerceOrderEvents).where(eq(commerceOrderEvents.orderId, orderId))
    .orderBy(commerceOrderEvents.createdAt, commerceOrderEvents.id)
    .limit(200);
}

const ORDER_ACCESS_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The private `/order/[token]` status page: order number, status, totals,
 * lines, the delivery card and the timeline, found by the access token's
 * SHA-256 digest. Returns null for a malformed or unknown token.
 */
export async function getOrderStatusByAccessToken(token: string) {
  if (!ORDER_ACCESS_TOKEN.test(token)) return null;
  const digest = createHash("sha256").update(token).digest("hex");
  const [order] = await db.select({
    id: commerceOrders.id,
    orderNumber: commerceOrders.orderNumber,
    status: commerceOrders.status,
    paymentState: commerceOrders.paymentState,
    totalAmountMinor: commerceOrders.totalAmountMinor,
    placedAt: commerceOrders.placedAt,
  }).from(commerceOrders).where(eq(commerceOrders.accessTokenDigest, digest)).limit(1);
  if (!order) return null;

  const [lines, eventRows, shipmentRows] = await Promise.all([
    db.select({
      id: commerceOrderItems.id,
      productName: commerceOrderItems.productNameSnapshot,
      sizeMl: commerceOrderItems.sizeMlSnapshot,
      quantity: commerceOrderItems.quantity,
      lineTotalAmountMinor: commerceOrderItems.lineTotalAmountMinor,
    }).from(commerceOrderItems).where(eq(commerceOrderItems.orderId, order.id)),
    orderTimelineEvents(order.id),
    db.select(customerShipmentColumns).from(shipments)
      .where(eq(shipments.orderId, order.id)).orderBy(desc(shipments.createdAt)).limit(1),
  ]);
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: customerOrderStatusLabel(order.status),
    paymentState: order.paymentState,
    totalAmountMinor: order.totalAmountMinor,
    placedAt: order.placedAt,
    lines,
    shipment: customerShipmentView(shipmentRows[0]),
    timeline: customerOrderTimeline(eventRows),
  };
}
