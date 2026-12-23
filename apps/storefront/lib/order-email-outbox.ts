import {
  and,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceReturns,
  db,
  desc,
  eq,
  inArray,
  lte,
  notificationOutbox,
  or,
  sql,
  shipments,
} from "@perfume-aura/db";
import {
  isStaffAlertKind,
  sendCommerceOrderEmail,
  sendStaffOrderAlert,
  type OrderMail,
  type OrderMailKind,
  type StaffAlertKind,
} from "./customer-mail";
import { customerShipmentView } from "./customer-order-tracking";
import { formatMoney } from "./money";

/** Queued beside `return_requested`, and sent to support instead of the customer. */
export const RETURN_ALERT_KIND = "staff_return_requested" satisfies StaffAlertKind;

const supportedKinds = new Set<OrderMailKind>([
  "order_confirmed",
  "order_shipped",
  "order_out_for_delivery",
  "order_delivery_failed",
  "order_returning",
  "order_delivered",
  "order_cancelled",
  "late_payment_received",
  "refund_succeeded",
  "refund_processing",
  "refund_failed",
  "return_requested",
  "return_approved",
  "return_received",
  "return_rejected",
  "return_cancelled",
]);

/** Emails that tell the customer where the parcel is. */
const parcelKinds = new Set<OrderMailKind>(["order_shipped", "order_out_for_delivery", "order_delivery_failed"]);
/** Emails that carry the message staff wrote for the customer. */
const returnReplyKinds = new Set<OrderMailKind>(["return_approved", "return_rejected", "return_cancelled"]);

/** Unpaid checkouts queue `order_cancelled`, but the customer cancelled nothing. */
const unpaidOrderEvents = new Set(["payment_failed", "checkout_expired"]);
const receivedPaymentStates = new Set(["paid", "partially_refunded", "refunded"]);

function isOrderMailKind(value: string): value is OrderMailKind {
  return supportedKinds.has(value as OrderMailKind);
}

async function mailExtras(
  kind: OrderMailKind,
  message: Readonly<{
    orderId: string;
    totalAmountMinor: number;
    shipment: Parameters<typeof customerShipmentView>[0];
  }>,
): Promise<Pick<OrderMail, "details" | "trackingUrl">> {
  if (kind === "order_confirmed") {
    const items = await db.select({
      name: commerceOrderItems.productNameSnapshot,
      sizeMl: commerceOrderItems.sizeMlSnapshot,
      quantity: commerceOrderItems.quantity,
    }).from(commerceOrderItems)
      .where(eq(commerceOrderItems.orderId, message.orderId))
      .orderBy(commerceOrderItems.createdAt, commerceOrderItems.id);
    return {
      details: [
        ...items.map((item) => `${item.quantity} × ${item.name}, ${item.sizeMl} ml`),
        `Total paid: ${formatMoney({ currency: "INR", amountMinor: message.totalAmountMinor })}`,
      ],
    };
  }
  if (parcelKinds.has(kind)) {
    const parcel = customerShipmentView(message.shipment);
    return {
      details: [
        [parcel?.courier, parcel?.trackingNumber ? `Tracking ${parcel.trackingNumber}` : null].filter(Boolean).join(" · "),
      ],
      trackingUrl: parcel?.trackingUrl,
    };
  }
  if (returnReplyKinds.has(kind)) {
    const [request] = await db.select({ status: commerceReturns.status, note: commerceReturns.resolutionNotes })
      .from(commerceReturns).where(eq(commerceReturns.orderId, message.orderId))
      .orderBy(desc(commerceReturns.requestedAt)).limit(1);
    // A late email must not carry the note of a later step.
    return `return_${request?.status}` === kind && request?.note ? { details: [request.note] } : {};
  }
  return {};
}

export async function drainOrderEmailOutbox(input: Readonly<{
  now?: Date;
  limit?: number;
  isOutOfTime?: () => boolean;
  sendImplementation?: typeof sendCommerceOrderEmail;
  sendAlertImplementation?: typeof sendStaffOrderAlert;
}> = {}): Promise<Readonly<{ sent: number; failed: number }>> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Email outbox batch limit must be from 1 to 100");
  }
  const leaseExpiresAt = new Date(now.getTime() + 2 * 60 * 1_000);
  const claimed = await db.transaction(async (transaction) => {
    const rows = await transaction.select({ id: notificationOutbox.id })
      .from(notificationOutbox)
      .where(and(
        inArray(notificationOutbox.status, ["pending", "failed", "processing"]),
        // A message that can never be sent stays failed; it is not retried.
        sql`${notificationOutbox.errorCode} IS DISTINCT FROM 'invalid_message'`,
        lte(notificationOutbox.nextAttemptAt, now),
        or(
          sql`${notificationOutbox.leaseExpiresAt} IS NULL`,
          lte(notificationOutbox.leaseExpiresAt, now),
        ),
      ))
      .orderBy(notificationOutbox.nextAttemptAt, notificationOutbox.id)
      .limit(limit)
      .for("update", { skipLocked: true });
    const claims: Array<{ attemptCount: number; id: string }> = [];
    for (const row of rows) {
      const [claim] = await transaction.update(notificationOutbox).set({
        status: "processing",
        leaseExpiresAt,
        attemptCount: sql`${notificationOutbox.attemptCount} + 1`,
        updatedAt: now,
      }).where(eq(notificationOutbox.id, row.id)).returning({
        attemptCount: notificationOutbox.attemptCount,
        id: notificationOutbox.id,
      });
      if (claim) claims.push(claim);
    }
    return claims;
  });

  let sent = 0;
  let failed = 0;
  for (const [index, claim] of claimed.entries()) {
    if (input.isOutOfTime?.()) {
      // Hand the rest back untried, so the next run sends them without waiting.
      for (const untried of claimed.slice(index)) {
        await db.update(notificationOutbox).set({
          status: untried.attemptCount > 1 ? "failed" : "pending",
          attemptCount: untried.attemptCount - 1,
          leaseExpiresAt: null,
          updatedAt: new Date(),
        }).where(and(
          eq(notificationOutbox.id, untried.id),
          eq(notificationOutbox.status, "processing"),
          eq(notificationOutbox.attemptCount, untried.attemptCount),
        ));
      }
      break;
    }
    const [message] = await db.select({
      kind: notificationOutbox.kind,
      eventType: commerceOrderEvents.eventType,
      paymentState: commerceOrders.paymentState,
      email: commerceOrders.guestEmail,
      orderId: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      totalAmountMinor: commerceOrders.totalAmountMinor,
      shipment: {
        status: shipments.status,
        courier: shipments.courier,
        trackingNumber: shipments.trackingNumber,
        trackingUrl: shipments.trackingUrl,
      },
    }).from(notificationOutbox)
      .innerJoin(commerceOrderEvents, eq(commerceOrderEvents.id, notificationOutbox.orderEventId))
      .innerJoin(commerceOrders, eq(commerceOrders.id, commerceOrderEvents.orderId))
      .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
      .where(and(
        eq(notificationOutbox.id, claim.id),
        eq(notificationOutbox.status, "processing"),
        eq(notificationOutbox.attemptCount, claim.attemptCount),
      )).limit(1);
    if (!message) continue;
    const isUnpaidNotice = message.kind === "order_cancelled" && unpaidOrderEvents.has(message.eventType);
    // The money arrived before this could be sent. `late_payment_received` tells
    // the customer instead, so this one is closed without sending.
    const isOutdated = isUnpaidNotice && receivedPaymentStates.has(message.paymentState);
    const alertKind = isStaffAlertKind(message.kind) ? message.kind : null;
    if (!alertKind && (!message.email || !isOrderMailKind(message.kind))) {
      const invalidated = await db.update(notificationOutbox).set({
        status: "failed",
        leaseExpiresAt: null,
        errorCode: "invalid_message",
        updatedAt: new Date(),
      }).where(and(
        eq(notificationOutbox.id, claim.id),
        eq(notificationOutbox.status, "processing"),
        eq(notificationOutbox.attemptCount, claim.attemptCount),
      )).returning({ id: notificationOutbox.id });
      if (invalidated.length === 1) failed += 1;
      continue;
    }
    try {
      if (alertKind) {
        await (input.sendAlertImplementation ?? sendStaffOrderAlert)({ kind: alertKind, orderNumber: message.orderNumber });
      } else if (!isOutdated && message.email && isOrderMailKind(message.kind)) {
        const storefrontUrl = new URL(process.env.STOREFRONT_URL ?? "https://perfumeaura.com");
        await (input.sendImplementation ?? sendCommerceOrderEmail)({
          to: message.email,
          kind: isUnpaidNotice ? "payment_not_completed" : message.kind,
          orderNumber: message.orderNumber,
          orderUrl: new URL(`/account/orders/${encodeURIComponent(message.orderNumber)}`, storefrontUrl).toString(),
          ...await mailExtras(message.kind, message),
        });
      }
      const completed = await db.update(notificationOutbox).set({
        status: "sent",
        sentAt: new Date(),
        leaseExpiresAt: null,
        errorCode: null,
        updatedAt: new Date(),
      }).where(and(
        eq(notificationOutbox.id, claim.id),
        eq(notificationOutbox.status, "processing"),
        eq(notificationOutbox.attemptCount, claim.attemptCount),
      )).returning({ id: notificationOutbox.id });
      if (completed.length === 1) sent += 1;
    } catch {
      const retryMinutes = Math.min(24 * 60, 2 ** Math.min(claim.attemptCount, 10));
      const deferred = await db.update(notificationOutbox).set({
        status: "failed",
        leaseExpiresAt: null,
        errorCode: "delivery_failed",
        nextAttemptAt: new Date(Date.now() + retryMinutes * 60 * 1_000),
        updatedAt: new Date(),
      }).where(and(
        eq(notificationOutbox.id, claim.id),
        eq(notificationOutbox.status, "processing"),
        eq(notificationOutbox.attemptCount, claim.attemptCount),
      )).returning({ id: notificationOutbox.id });
      if (deferred.length === 1) failed += 1;
    }
  }
  return { sent, failed };
}
