/**
 * Pure order-fulfilment rules shared by the Ops shipment form (client) and the
 * shipment write path (server). No database or framework imports belong here.
 */

export const SHIPMENT_STATUSES = [
  "pending",
  "booked",
  "shipped",
  "delivered",
  "rto",
  "cancelled",
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** States that mean the parcel has left with a courier: both values stay required. */
export const TRACKED_SHIPMENT_STATUSES = ["shipped", "delivered", "rto"] as const satisfies readonly ShipmentStatus[];

/** Courier and AWB may be deliberately cleared only before the parcel ships. */
export const CLEARABLE_SHIPMENT_STATUSES = ["pending", "booked", "cancelled"] as const satisfies readonly ShipmentStatus[];

export const SHIPMENT_TRANSITIONS: Readonly<Record<ShipmentStatus, readonly ShipmentStatus[]>> = {
  pending: ["pending", "booked", "cancelled"],
  booked: ["booked", "shipped", "cancelled"],
  shipped: ["shipped", "delivered", "rto"],
  delivered: ["delivered", "rto"],
  rto: ["rto"],
  cancelled: ["cancelled", "booked"],
};

export const TRACKING_REQUIRED_MESSAGE =
  "Courier and tracking number are required once a shipment is shipped, delivered or returned.";

export function isTrackedShipmentStatus(status: ShipmentStatus): boolean {
  return (TRACKED_SHIPMENT_STATUSES as readonly ShipmentStatus[]).includes(status);
}

export function canClearShipmentTracking(status: ShipmentStatus): boolean {
  return (CLEARABLE_SHIPMENT_STATUSES as readonly ShipmentStatus[]).includes(status);
}

export function canTransitionShipment(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return SHIPMENT_TRANSITIONS[from].includes(to);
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
  if (!tracking.trackingNumber) missing.push("trackingNumber");
  return missing;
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
  "shipment_booked",
  "shipped",
  "delivered",
  "returned",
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
