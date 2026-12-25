/**
 * Pure order-fulfilment rules shared by the Ops shipment form (client) and the
 * shipment write path (server). No database or framework imports belong here.
 */
import { statusWord, type StatusWord } from "./status-words";

/** Every `shipment_status` database value, in lifecycle order. */
export const SHIPMENT_STATUSES = [
  "pending",
  "packed",
  "booked",
  "shipped",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "rto",
  "cancelled",
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** States that mean the parcel has left: courier (and AWB, unless own rider) stay required. */
export const TRACKED_SHIPMENT_STATUSES = [
  "shipped",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "rto",
] as const satisfies readonly ShipmentStatus[];

/** Courier and AWB may be deliberately cleared only before the parcel ships. */
export const CLEARABLE_SHIPMENT_STATUSES = ["pending", "packed", "booked", "cancelled"] as const satisfies readonly ShipmentStatus[];

/**
 * Where staff may move a shipment from each status. The status itself is
 * always listed so courier, AWB and link stay correctable in place. A parcel
 * never moves back before dispatch once it has shipped; a failed attempt may
 * go out for delivery again.
 */
export const SHIPMENT_TRANSITIONS: Readonly<Record<ShipmentStatus, readonly ShipmentStatus[]>> = {
  pending: ["pending", "packed", "booked", "cancelled"],
  packed: ["packed", "booked", "cancelled"],
  booked: ["booked", "shipped", "cancelled"],
  shipped: ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"],
  out_for_delivery: ["out_for_delivery", "delivery_failed", "delivered", "rto"],
  delivery_failed: ["delivery_failed", "out_for_delivery", "delivered", "rto"],
  delivered: ["delivered", "rto"],
  rto: ["rto"],
  cancelled: ["cancelled", "packed", "booked"],
};

/**
 * The step buttons on the order page, in lifecycle order. Each posts the same
 * shipment save as the form, with the status preset. Cancel stays in the form.
 */
export const SHIPMENT_STEP_STATUSES = [
  "packed",
  "booked",
  "shipped",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "rto",
] as const satisfies readonly ShipmentStatus[];

export type ShipmentStepStatus = (typeof SHIPMENT_STEP_STATUSES)[number];

/** What a step button says: "Mark packed", "Mark out for delivery". */
export const SHIPMENT_STEP_LABELS = Object.fromEntries(
  SHIPMENT_STEP_STATUSES.map((status) => [status, `Mark ${statusWord("shipment", status).label.toLowerCase()}`]),
) as Readonly<Record<ShipmentStepStatus, string>>;

/**
 * Courier value for parcels carried by our own rider. They have no AWB or
 * courier tracking page, so only the courier is required once shipped.
 */
export const OWN_RIDER_COURIER = "Own rider";

export function isOwnRiderCourier(courier: string | null | undefined): boolean {
  return (courier ?? "").trim().toLowerCase() === OWN_RIDER_COURIER.toLowerCase();
}

export const TRACKING_REQUIRED_MESSAGE =
  "Courier and tracking number are required once a shipment has shipped. Own rider needs only the courier.";

/** The audit trail refuses a longer value. */
export const DELIVERY_FAILURE_REASON_MAX_LENGTH = 256;
export const SHIPMENT_TEXT_MAX_LENGTH = 100;
export const TRACKING_URL_MAX_LENGTH = 2048;

export function isTrackedShipmentStatus(status: ShipmentStatus): boolean {
  return (TRACKED_SHIPMENT_STATUSES as readonly ShipmentStatus[]).includes(status);
}

export function canClearShipmentTracking(status: ShipmentStatus): boolean {
  return (CLEARABLE_SHIPMENT_STATUSES as readonly ShipmentStatus[]).includes(status);
}

export function canTransitionShipment(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return SHIPMENT_TRANSITIONS[from].includes(to);
}

/**
 * Staff may set a status: a new shipment starts only where a pending one may
 * go (pending, packed, booked or cancelled), never mid-delivery.
 */
export function canStaffSetShipmentStatus(from: ShipmentStatus | null, to: ShipmentStatus): boolean {
  return canTransitionShipment(from ?? "pending", to);
}

/** Status choices for the shipment form: the saved status and its legal moves. */
export function staffShipmentStatusOptions(saved: ShipmentStatus | null): ShipmentStatus[] {
  return SHIPMENT_STATUSES.filter((status) => canStaffSetShipmentStatus(saved, status));
}

/** Step buttons to offer: legal moves away from the saved status. */
export function nextShipmentSteps(saved: ShipmentStatus | null): ShipmentStepStatus[] {
  return SHIPMENT_STEP_STATUSES.filter((status) => status !== saved && canStaffSetShipmentStatus(saved, status));
}

/** Shipment states from which an order may still be cancelled: nothing has left. */
const CANCELLABLE_SHIPMENT_STATUSES: readonly ShipmentStatus[] = ["pending", "packed", "booked", "cancelled"];

/** A paid order may be cancelled until its parcel is handed to a courier. */
export function canCancelOrder(orderStatus: string, shipmentStatus: ShipmentStatus | null): boolean {
  return (orderStatus === "confirmed" || orderStatus === "processing")
    && (shipmentStatus === null || CANCELLABLE_SHIPMENT_STATUSES.includes(shipmentStatus));
}

/** Order event for a parcel that is physically back after RTO. */
export const PARCEL_RECEIVED_EVENT_TYPE = "parcel_received_back";

/** Form field for one order item's sellable count: `sellable:<order item id>`. */
export const SELLABLE_FIELD_PREFIX = "sellable:";

/** Filters of the order list, by where the parcel is. */
export const ORDER_STAGES = [
  "to_pack",
  "packing",
  "with_courier",
  "delivery_problem",
  "delivered",
  "cancelled",
  "returned",
  "awaiting_payment",
] as const;

export type OrderStage = (typeof ORDER_STAGES)[number];

export const ORDER_STAGE_LABELS: Readonly<Record<OrderStage, string>> = {
  to_pack: statusWord("order", "confirmed").label,
  packing: statusWord("shipment", "packed").label,
  with_courier: statusWord("order", "shipped").label,
  delivery_problem: "Delivery problem",
  delivered: statusWord("order", "delivered").label,
  cancelled: statusWord("order", "cancelled").label,
  returned: statusWord("order", "returned").label,
  awaiting_payment: statusWord("order", "pending").label,
};

/** Shown instead of the payment state while money still has to go back. */
const REFUND_TO_SEND: StatusWord = { label: "Refund to send", tone: "warning" };

/** Payment filters of the order list, for `commerce.refunds.manage` only. */
export const ORDER_PAYMENT_FILTERS = ["paid", "unpaid", "refunded", "refund_due"] as const;

export type OrderPaymentFilter = (typeof ORDER_PAYMENT_FILTERS)[number];

export const ORDER_PAYMENT_FILTER_LABELS: Readonly<Record<OrderPaymentFilter, string>> = {
  paid: statusWord("orderPayment", "paid").label,
  unpaid: statusWord("orderPayment", "unpaid").label,
  refunded: statusWord("orderPayment", "refunded").label,
  refund_due: REFUND_TO_SEND.label,
};

/** An unknown or missing filter value in the address bar means no filter. */
export function parseOrderStage(value: string | undefined): OrderStage | undefined {
  return ORDER_STAGES.find((stage) => stage === value);
}

export function parseOrderPaymentFilter(value: string | undefined): OrderPaymentFilter | undefined {
  return ORDER_PAYMENT_FILTERS.find((filter) => filter === value);
}

export type OrderProgress = Readonly<{
  /** The order's own status. */
  status: string;
  shipmentStatus: ShipmentStatus | null;
  /** Paid, still in the shop and not being refunded in full. */
  canSend: boolean;
  /** Coming back to the shop and not received yet. */
  awaitsParcel: boolean;
}>;

const isInShop = (order: OrderProgress) => order.status === "confirmed" || order.status === "processing";
const isPackedParcel = (order: OrderProgress) => order.shipmentStatus === "packed" || order.shipmentStatus === "booked";

/** "2 × Oud 50 ml", then how many more lines the order has. */
export function orderItemsText(
  items: readonly Readonly<{ productName: string; sizeMl: number; quantity: number }>[],
): { first: string; more: string | null } {
  const [first, ...rest] = items;
  if (!first) return { first: "No items", more: null };
  return {
    first: `${first.quantity} × ${first.productName} ${first.sizeMl} ml`,
    more: rest.length > 0 ? `+${rest.length} more` : null,
  };
}

/** The one status staff see for an order, from its own state and its parcel's. */
export function orderStatusWord(order: OrderProgress): StatusWord {
  const { status, shipmentStatus } = order;
  if (isInShop(order)) {
    // All its money is going back before it left. Staff are told what to do, not why.
    if (!order.canSend) return { label: "Do not send", tone: "warning" };
    return shipmentStatus && isPackedParcel(order) ? statusWord("shipment", shipmentStatus) : statusWord("order", "confirmed");
  }
  if (status === "shipped") return statusWord("shipment", shipmentStatus && isTrackedShipmentStatus(shipmentStatus) ? shipmentStatus : "shipped");
  if (status === "returned" && order.awaitsParcel) return statusWord("shipment", "rto");
  return statusWord("order", status as "pending" | "delivered" | "cancelled" | "returned");
}

export type OrderNextStep =
  /** Saved straight from the list or the order page. */
  | { kind: "shipment"; step: ShipmentStepStatus }
  /** Done on the order page. */
  | { kind: "order"; task: "refund" | "book" | "receive" | "problem" | "cancel"; label: string };

/** What the payment column says to viewers who manage payments. */
export function orderPaymentWord(order: Readonly<{
  paymentState: string;
  isRefundDue: boolean | null;
  isRefundOnItsWay: boolean | null;
}>): StatusWord {
  if (order.isRefundDue) return REFUND_TO_SEND;
  if (order.isRefundOnItsWay) return { label: "Refund on its way", tone: "accent" };
  return statusWord("orderPayment", order.paymentState as "paid");
}

/** The one thing to do next, or null when there is nothing to do. The parcel comes before the money. */
export function nextOrderStep(order: OrderProgress & Readonly<{ isRefundDue: boolean | null }>): OrderNextStep | null {
  const parcelStep = nextParcelStep(order);
  if (parcelStep) return parcelStep;
  if (order.isRefundDue) return { kind: "order", task: "refund", label: "Send refund" };
  // Only someone who manages payments can cancel; `isRefundDue` is null for everyone else.
  return isInShop(order) && order.isRefundDue !== null ? { kind: "order", task: "cancel", label: "Cancel order" } : null;
}

function nextParcelStep(order: OrderProgress): OrderNextStep | null {
  if (isInShop(order)) {
    if (!order.canSend) return null;
    if (order.shipmentStatus === "packed") return { kind: "order", task: "book", label: "Book courier" };
    if (order.shipmentStatus === "booked") return { kind: "shipment", step: "shipped" };
    return { kind: "shipment", step: "packed" };
  }
  if (order.awaitsParcel) return { kind: "order", task: "receive", label: "Receive parcel" };
  if (order.status !== "shipped") return null;
  if (order.shipmentStatus === "delivery_failed") return { kind: "order", task: "problem", label: "Sort out delivery" };
  return { kind: "shipment", step: order.shipmentStatus === "out_for_delivery" ? "delivered" : "out_for_delivery" };
}

export type TrackingUrlCheck =
  | { ok: true; url: string }
  | { ok: false; message: string };

const TRACKING_URL_SHAPE = /^https:\/\/[^\s/?#@]+([/?#]\S*)?$/;
const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Accepts only a public https courier tracking page: no `javascript:`, `data:`
 * or other scheme, no user:password, no IP address, localhost or custom port.
 * At least as strict as the `shipments_tracking_url_check` constraint, so a
 * bad link is a field error rather than a database error. Returns the
 * normalized URL to store.
 */
export function parseTrackingUrl(value: string): TrackingUrlCheck {
  const trimmed = value.trim();
  const refuse = (message: string): TrackingUrlCheck => ({ ok: false, message });
  if (!trimmed) return refuse("Enter the courier's tracking link.");
  if (trimmed.length > TRACKING_URL_MAX_LENGTH) return refuse("The tracking link is too long.");
  // Reject control characters, spaces and anything the DB constraint refuses.
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed) || !TRACKING_URL_SHAPE.test(trimmed)) {
    return refuse("Use the full https:// tracking link from the courier.");
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return refuse("Use the full https:// tracking link from the courier.");
  }
  if (url.protocol !== "https:") return refuse("The tracking link must start with https://.");
  if (url.username || url.password) return refuse("The tracking link must not contain a user name or password.");
  if (url.port) return refuse("The tracking link must not name a port.");
  const host = url.hostname.toLowerCase();
  const labels = host.split(".");
  const isPublicName = labels.length >= 2
    && labels.every((label) => HOST_LABEL.test(label))
    && /^[a-z]{2,63}$/.test(labels.at(-1) ?? "")
    && host !== "localhost"
    && !host.endsWith(".localhost")
    && !host.endsWith(".local")
    && !host.endsWith(".internal");
  if (!isPublicName) return refuse("The tracking link must be a public courier website.");
  const normalized = url.href;
  if (normalized.length > TRACKING_URL_MAX_LENGTH || !TRACKING_URL_SHAPE.test(normalized)) {
    return refuse("Use the full https:// tracking link from the courier.");
  }
  return { ok: true, url: normalized };
}

export type ShipmentTracking = {
  courier: string | null;
  trackingNumber: string | null;
};

/**
 * A blank submitted field never erases a saved value: only the explicit clear
 * action removes courier and AWB.
 */
export function mergeShipmentTracking(
  saved: ShipmentTracking | null,
  submitted: { courier?: string | undefined; trackingNumber?: string | undefined },
): ShipmentTracking {
  return {
    courier: submitted.courier || saved?.courier || null,
    trackingNumber: submitted.trackingNumber || saved?.trackingNumber || null,
  };
}

export function missingTrackingFields(
  status: ShipmentStatus,
  tracking: ShipmentTracking,
): Array<"courier" | "trackingNumber"> {
  if (!isTrackedShipmentStatus(status)) return [];
  const missing: Array<"courier" | "trackingNumber"> = [];
  if (!tracking.courier) missing.push("courier");
  if (!tracking.trackingNumber && !isOwnRiderCourier(tracking.courier)) missing.push("trackingNumber");
  return missing;
}

/**
 * The tracking link to keep after a save. A submitted link wins. A blank field
 * keeps the saved link only while it still belongs to the saved AWB: a new
 * AWB, or an own-rider parcel, drops it, so a customer is never sent to
 * another parcel's page.
 */
export function mergeTrackingUrl(
  saved: (ShipmentTracking & { trackingUrl: string | null }) | null,
  submittedUrl: string | undefined,
  merged: ShipmentTracking,
): string | null {
  if (isOwnRiderCourier(merged.courier)) return null;
  if (submittedUrl) return submittedUrl;
  if (!saved?.trackingUrl) return null;
  return saved.trackingNumber === merged.trackingNumber ? saved.trackingUrl : null;
}

/** Shows only the last four digits, for lists that do not need the full number. */
export function maskPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `•••••• ${digits.slice(-4)}`;
}

export type ShippingAddressView = {
  recipientName: string | null;
  phone: string | null;
  alternatePhone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
};

function snapshotText(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Order address snapshots are immutable JSON written at checkout. Every field is
 * optional so older and future snapshot shapes still render.
 */
export function readShippingAddressSnapshot(snapshot: unknown): ShippingAddressView {
  const record = snapshot !== null && typeof snapshot === "object" && !Array.isArray(snapshot)
    ? (snapshot as Record<string, unknown>)
    : {};
  return {
    recipientName: snapshotText(record, "recipientName"),
    phone: snapshotText(record, "phone"),
    alternatePhone: snapshotText(record, "alternatePhone"),
    addressLine1: snapshotText(record, "addressLine1"),
    addressLine2: snapshotText(record, "addressLine2"),
    landmark: snapshotText(record, "landmark"),
    city: snapshotText(record, "city"),
    state: snapshotText(record, "state") ?? snapshotText(record, "stateCode"),
    postalCode: snapshotText(record, "postalCode"),
    country: snapshotText(record, "country"),
  };
}

/**
 * Order events staff without `commerce.refunds.manage` may see by name: the
 * order and fulfilment milestones written by checkout, expiry and the shipment
 * write path. Anything else (payment, refund or an event type added later) is
 * never named for them.
 */
export const STAFF_VISIBLE_ORDER_EVENT_TYPES: ReadonlySet<string> = new Set([
  "order_placed",
  "cancelled",
  "packed",
  "shipment_booked",
  "shipped",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "returned",
  PARCEL_RECEIVED_EVENT_TYPE,
  "sent_again",
  "return_requested",
  "return_approved",
  "return_received",
  "return_rejected",
  "return_cancelled",
]);

/**
 * Order history for viewers without `commerce.refunds.manage`: only allow-listed
 * events keep their name. Any other event that moved the order status stays as
 * a neutral status change; the rest are hidden.
 */
export function visibleOrderEvents<T extends { eventType: string; fromStatus: string | null; toStatus: string | null }>(
  events: readonly T[],
  canManagePayments: boolean,
): T[] {
  if (canManagePayments) return [...events];
  return events.flatMap((event) => {
    if (STAFF_VISIBLE_ORDER_EVENT_TYPES.has(event.eventType)) return [event];
    return event.toStatus && event.toStatus !== event.fromStatus
      ? [{ ...event, eventType: "status_changed" }]
      : [];
  });
}

export function humanizeCode(value: string | null | undefined): string {
  if (!value) return "—";
  const words = value.replace(/[_.]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "—";
}
