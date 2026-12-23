/**
 * The customer's view of order progress and delivery. Pure functions: the
 * database reads in `customer-orders.ts` select only the columns passed in
 * here, and these return only friendly labels, times, the courier name, the
 * AWB and a checked tracking link. Staff identities, internal notes, raw
 * courier payloads, costs and stock never reach the customer; the storefront
 * role cannot read `shipment_events` at all.
 */

export type CustomerShipmentStatus =
  | "pending"
  | "packed"
  | "booked"
  | "shipped"
  | "out_for_delivery"
  | "delivery_failed"
  | "delivered"
  | "rto"
  | "cancelled";

/** What a customer sees for each shipment status (never courier codes). */
export const customerShipmentStatusLabels: Readonly<Record<CustomerShipmentStatus, string>> = {
  pending: "Order placed",
  packed: "Packed",
  booked: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery attempt failed",
  delivered: "Delivered",
  rto: "Returning to us",
  cancelled: "Cancelled",
};

const paymentNotCompletedLabel = "Payment not completed";

const customerOrderStatusLabels: Readonly<Record<string, string>> = {
  pending: "Awaiting payment",
  confirmed: "Confirmed",
  processing: "Preparing your order",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

/**
 * An unpaid checkout closes as a cancelled order with a failed payment. The
 * customer never cancelled anything, so it reads as an unfinished payment.
 */
export function customerOrderStatusLabel(status: string, paymentState?: string): string {
  if (status === "cancelled" && paymentState === "failed") return paymentNotCompletedLabel;
  return customerOrderStatusLabels[status] ?? "In progress";
}

const customerPaymentLabels: Readonly<Record<string, string>> = {
  unpaid: "Awaiting payment",
  prepaid_pending: "Awaiting payment",
  paid: "Paid",
  cod_due: "Due on delivery",
  cod_collected: "Paid",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
  failed: "Not completed",
};

export function customerPaymentLabel(paymentState: string): string {
  return customerPaymentLabels[paymentState] ?? "Being checked";
}

const customerRefundLabels: Readonly<Record<string, string>> = {
  requested: "Requested",
  processing: "Processing",
  succeeded: "Completed",
  failed: "Needs review",
  cancelled: "Cancelled",
};

export function customerRefundLabel(status: string): string {
  return customerRefundLabels[status] ?? "Being checked";
}

/** Staff cannot stop a parcel once it has left, so the offer ends there. */
export function customerCanAskToCancel(
  orderStatus: string,
  shipmentStatus: CustomerShipmentStatus | undefined,
): boolean {
  return (orderStatus === "confirmed" || orderStatus === "processing") &&
    (shipmentStatus === undefined || shipmentStatus === "pending" ||
      shipmentStatus === "packed" || shipmentStatus === "booked");
}

export type CustomerPaymentStep =
  | Readonly<{ kind: "payable"; providerSessionId: string; expiresAt: Date }>
  | Readonly<{ kind: "confirming" | "not_completed" | "refund_due" | "settled" }>;

/**
 * What the customer can do about an order's payment. Only an open attempt
 * whose Cashfree order has not expired can be resumed. After that a payment
 * begun in time may still settle, so the order waits instead of failing.
 */
export function customerPaymentStep(
  input: Readonly<{
    orderStatus: string;
    paymentState: string;
    attempt: Readonly<{
      status: string;
      providerSessionId: string | null;
      providerOrderExpiresAt: Date | null;
    }> | null | undefined;
  }>,
  now: Date = new Date(),
): CustomerPaymentStep {
  if (input.orderStatus === "cancelled" && input.paymentState === "failed") {
    return { kind: "not_completed" };
  }
  // Closed with its money still here: cancelled by staff, or paid too late.
  if (
    input.orderStatus === "cancelled" &&
    (input.paymentState === "paid" || input.paymentState === "partially_refunded")
  ) {
    return { kind: "refund_due" };
  }
  if (input.orderStatus !== "pending") return { kind: "settled" };
  const attempt = input.attempt;
  if (
    (attempt?.status === "created" || attempt?.status === "pending") &&
    attempt.providerSessionId && attempt.providerOrderExpiresAt &&
    attempt.providerOrderExpiresAt.getTime() > now.getTime()
  ) {
    return {
      kind: "payable",
      providerSessionId: attempt.providerSessionId,
      expiresAt: attempt.providerOrderExpiresAt,
    };
  }
  return { kind: "confirming" };
}

/** Order events a customer may see, with their wording. Anything else is hidden. */
const customerEventLabels: Readonly<Record<string, string>> = {
  order_placed: "Order placed",
  payment_confirmed: "Payment confirmed",
  late_payment_received: "Payment received after the order closed",
  payment_failed: paymentNotCompletedLabel,
  checkout_expired: paymentNotCompletedLabel,
  order_confirmed: "Order confirmed",
  processing: "Preparing your order",
  packed: "Packed",
  shipment_booked: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery attempt failed",
  delivered: "Delivered",
  cancelled: "Order cancelled",
  returned: "Returning to us",
  sent_again: "Preparing to send it again",
  refund_requested: "Refund requested",
  refund_processing: "Refund processing",
  refund_succeeded: "Refund completed",
  refund_failed: "Refund needs review",
  return_requested: "Return requested",
  return_approved: "Return approved",
  return_received: "Return received",
  return_rejected: "Return not approved",
  return_cancelled: "Return cancelled",
};

const customerReturnLabels: Readonly<Record<string, string>> = {
  requested: "Waiting for our answer",
  approved: "Approved",
  received: "Received, being checked",
  refunded: "Refunded",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

/** A return as the customer sees it; staff notes show only as an answer. */
export function customerReturnView(
  request: Readonly<{ status: string; resolutionNotes: string | null }>,
): Readonly<{ label: string; note: string | null }> {
  return {
    label: customerReturnLabels[request.status] ?? "Being checked",
    note: ["approved", "rejected", "cancelled"].includes(request.status)
      ? request.resolutionNotes?.trim() || null
      : null,
  };
}

export type CustomerTimelineEntry = Readonly<{ label: string; at: Date }>;

/**
 * Allow-listed order events, oldest first. A step that repeats the label just
 * before it (packed, then booked) is shown once, at its first time; a second
 * delivery attempt after a failure is shown again.
 */
export function customerOrderTimeline(
  events: ReadonlyArray<Readonly<{ eventType: string; createdAt: Date }>>,
): CustomerTimelineEntry[] {
  const timeline: CustomerTimelineEntry[] = [];
  const sorted = [...events].sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
  for (const event of sorted) {
    if (!Object.hasOwn(customerEventLabels, event.eventType)) continue;
    const label = customerEventLabels[event.eventType] as string;
    if (timeline.at(-1)?.label === label) continue;
    timeline.push({ label, at: event.createdAt });
  }
  return timeline;
}

const TRACKING_URL_SHAPE = /^https:\/\/[^\s/?#@]+([/?#]\S*)?$/;

/**
 * Re-checks a stored tracking link before it becomes an `href`: https only,
 * no user name or password, no custom port, a public host name. Anything else
 * renders as no link. Ops validates on save and the database refuses
 * non-https values; this is the last line before the browser.
 */
export function safeCustomerTrackingUrl(value: string | null | undefined): string | null {
  if (!value || value.length > 2048 || !TRACKING_URL_SHAPE.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    return null;
  }
  return url.href;
}

/** Shown instead of the internal "Own rider" courier value. */
const OWN_RIDER_LABEL = "Perfume Aura delivery rider";

export type CustomerShipmentView = Readonly<{
  status: CustomerShipmentStatus;
  statusLabel: string;
  courier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
}>;

/** The delivery card: label, courier, AWB and a safe tracking link only. */
export function customerShipmentView(
  shipment: Readonly<{
    status: CustomerShipmentStatus;
    courier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
  }> | null | undefined,
): CustomerShipmentView | null {
  if (!shipment) return null;
  const courier = shipment.courier?.trim() || null;
  const isOwnRider = courier?.toLowerCase() === "own rider";
  return {
    status: shipment.status,
    statusLabel: customerShipmentStatusLabels[shipment.status],
    courier: isOwnRider ? OWN_RIDER_LABEL : courier,
    trackingNumber: shipment.trackingNumber?.trim() || null,
    trackingUrl: isOwnRider ? null : safeCustomerTrackingUrl(shipment.trackingUrl),
  };
}

/**
 * The delivery address an order was placed with, as printed lines. Snapshots
 * are stored JSON, and orders placed before the address book have no landmark
 * or alternate phone, so every field is checked.
 */
export function orderAddressLines(snapshot: unknown): string[] {
  if (!snapshot || typeof snapshot !== "object") return [];
  const address = snapshot as Record<string, unknown>;
  const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const landmark = text(address.landmark);
  return [
    text(address.recipientName),
    text(address.addressLine1),
    text(address.addressLine2),
    landmark && `Landmark: ${landmark}`,
    [address.city, address.state, address.postalCode].map(text).filter(Boolean).join(", "),
    [address.phone, address.alternatePhone].map(text).filter(Boolean).join(", "),
  ].filter(Boolean);
}
