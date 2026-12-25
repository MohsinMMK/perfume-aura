/**
 * One order's history as plain sentences: order events, parcel changes,
 * payments and refunds merged, newest first. Pure; the reader has already left
 * out whatever the viewer may not see.
 */
import { formatInr } from "./money";
import { humanizeCode, type ShipmentStatus } from "./commerce-fulfilment";
import { statusWord } from "./status-words";

export type OrderHistoryLine = {
  id: string;
  at: Date;
  text: string;
  detail: string | null;
  by: string;
};

type OrderEvent = {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  /** The payment or refund the event is about. */
  moneyId: string | null;
  actorName: string | null;
  createdAt: Date;
};

type ParcelEvent = {
  id: string;
  source: "manual" | "webhook" | "poll";
  fromStatus: ShipmentStatus | null;
  toStatus: ShipmentStatus;
  courier: string | null;
  trackingNumber: string | null;
  carrierStatusText: string | null;
  actorName: string | null;
  occurredAt: Date;
};

/** Rows only for viewers who manage payments. */
type PaymentRow = { id: string; status: string; amountMinor: number; verifiedAt: Date | null; updatedAt: Date };
type RefundRow = { id: string; amountMinor: number; reason: string; createdAt: Date };

const orderSentences: Readonly<Record<string, readonly [text: string, by: string]>> = {
  order_placed: ["Order placed", "Customer"],
  order_claimed: ["Customer added the order to their account", "Customer"],
  payment_confirmed: ["Payment received", "Cashfree"],
  payment_failed: ["Payment did not go through", "Cashfree"],
  late_payment_received: ["Payment arrived after the order was closed", "Cashfree"],
  second_payment_received: ["Customer paid a second time", "Cashfree"],
  checkout_expired: ["Closed because it was not paid in time", "Automatic"],
  cancelled: ["Order cancelled", "Automatic"],
  refund_requested: ["Refund asked for", "Automatic"],
  refund_processing: ["Refund is being sent by Cashfree", "Cashfree"],
  refund_succeeded: ["Refund paid to the customer", "Cashfree"],
  refund_failed: ["Refund failed", "Cashfree"],
  return_requested: ["Customer asked for a return", "Customer"],
  return_approved: ["Return accepted", "Automatic"],
  return_received: ["Returned bottles received", "Automatic"],
  return_rejected: ["Return refused", "Automatic"],
  return_cancelled: ["Return cancelled", "Automatic"],
  parcel_received_back: ["Parcel received back at the shop", "Automatic"],
  sent_again: ["Bottles taken from stock to send the order again", "Automatic"],
};

const parcelSentences: Readonly<Record<ShipmentStatus, string>> = {
  pending: "Parcel details started",
  packed: "Parcel packed",
  booked: "Courier booked",
  shipped: "Parcel handed to the courier",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery failed",
  delivered: "Delivered",
  rto: "Parcel is coming back to the shop",
  cancelled: "Packing or booking undone",
};

/** Order events a parcel change also writes; the parcel line says more. */
const parcelStatusByEvent: Readonly<Record<string, ShipmentStatus>> = {
  packed: "packed",
  shipment_booked: "booked",
  shipped: "shipped",
  out_for_delivery: "out_for_delivery",
  delivery_failed: "delivery_failed",
  delivered: "delivered",
  returned: "rto",
};

function orderText(event: OrderEvent): readonly [text: string, by: string] {
  const sentence = orderSentences[event.eventType];
  if (sentence) return sentence;
  const parcelStatus = parcelStatusByEvent[event.eventType];
  if (parcelStatus) return [parcelSentences[parcelStatus], "Automatic"];
  if (event.eventType === "status_changed" && event.toStatus) {
    return [`Order is now: ${statusWord("order", event.toStatus as "pending").label.toLowerCase()}`, "Automatic"];
  }
  return [humanizeCode(event.eventType), "Automatic"];
}

function parcelLine(event: ParcelEvent): OrderHistoryLine {
  const details = [
    event.courier,
    event.trackingNumber ? `tracking ${event.trackingNumber}` : null,
    event.carrierStatusText ? `courier says “${event.carrierStatusText}”` : null,
  ].filter(Boolean);
  return {
    id: event.id,
    at: event.occurredAt,
    text: event.fromStatus === event.toStatus ? "Parcel details changed" : parcelSentences[event.toStatus],
    detail: details.join(" · ") || null,
    by: event.actorName ?? (event.source === "manual" ? "Staff" : "Courier"),
  };
}

export function buildOrderHistory(input: Readonly<{
  events: readonly OrderEvent[];
  parcelEvents: readonly ParcelEvent[];
  payments: readonly PaymentRow[];
  refunds: readonly RefundRow[];
}>): OrderHistoryLine[] {
  const money = new Map<string, string>([
    ...input.payments.map((payment) => [payment.id, formatInr(payment.amountMinor)] as const),
    ...input.refunds.map((refund) => [refund.id, `${formatInr(refund.amountMinor)} · ${refund.reason}`] as const),
  ]);
  const told = new Set(input.events.map((event) => event.moneyId));
  const parcelSteps = new Set(input.parcelEvents.filter((event) => event.fromStatus !== event.toStatus).map((event) => event.toStatus));
  const lines: OrderHistoryLine[] = input.parcelEvents
    // Starting over after a return is told by the order's own "sent again" line.
    .filter((event) => !(event.fromStatus === "rto" && event.toStatus === "pending"))
    .map(parcelLine);

  for (const event of input.events) {
    const parcelStatus = parcelStatusByEvent[event.eventType];
    if (parcelStatus && parcelSteps.has(parcelStatus)) continue;
    const [text, by] = orderText(event);
    lines.push({
      id: event.id,
      at: event.createdAt,
      text,
      detail: (event.moneyId && money.get(event.moneyId)) || null,
      by: event.actorName ?? by,
    });
  }
  // Payments and refunds that no order event mentions, such as a declined card.
  for (const payment of input.payments) {
    if (told.has(payment.id) || (payment.status !== "succeeded" && payment.status !== "failed")) continue;
    lines.push({
      id: payment.id,
      at: payment.verifiedAt ?? payment.updatedAt,
      text: payment.status === "succeeded" ? "Payment received" : "Payment did not go through",
      detail: formatInr(payment.amountMinor),
      by: "Cashfree",
    });
  }
  for (const refund of input.refunds) {
    if (told.has(refund.id)) continue;
    lines.push({ id: refund.id, at: refund.createdAt, text: "Refund asked for", detail: money.get(refund.id) ?? null, by: "Automatic" });
  }
  return lines.sort((left, right) => right.at.getTime() - left.at.getTime());
}

/** Emails to the customer, by outbox kind. Alerts to the shop are not listed. */
export const ORDER_EMAIL_WORDS: Readonly<Record<string, string>> = {
  order_confirmed: "Order confirmed",
  order_shipped: "Order is on its way",
  order_out_for_delivery: "Out for delivery",
  order_delivery_failed: "Delivery failed",
  order_returning: "Parcel is coming back",
  order_delivered: "Delivered",
  order_cancelled: "Order cancelled",
  late_payment_received: "Payment arrived late",
  refund_processing: "Refund is being sent",
  refund_succeeded: "Refund complete",
  refund_failed: "Refund needs attention",
  return_requested: "Return request received",
  return_approved: "Return accepted",
  return_received: "Return received",
  return_rejected: "Return refused",
  return_cancelled: "Return cancelled",
};

/** Emails that would tell staff about a payment or refund. */
const isMoneyEmail = (kind: string) => kind.startsWith("refund_") || kind.includes("payment");

export function visibleEmailKinds(canManagePayments: boolean): string[] {
  return Object.keys(ORDER_EMAIL_WORDS).filter((kind) => canManagePayments || !isMoneyEmail(kind));
}
