/**
 * The one place that turns a stored status code into the words and colour
 * staff see. Screens never print a raw code.
 */
export type StatusTone = "success" | "warning" | "error" | "accent" | "neutral";
export type StatusWord = { label: string; tone: StatusTone };

const words = {
  record: {
    active: { label: "Active", tone: "success" },
    archived: { label: "Archived", tone: "neutral" },
  },
  invoice: {
    draft: { label: "Draft", tone: "neutral" },
    issued: { label: "Unpaid", tone: "warning" },
    paid: { label: "Paid", tone: "success" },
    void: { label: "Cancelled", tone: "neutral" },
  },
  order: {
    pending: { label: "Waiting for payment", tone: "neutral" },
    confirmed: { label: "To pack", tone: "accent" },
    processing: { label: "Being packed", tone: "accent" },
    shipped: { label: "On the way", tone: "accent" },
    delivered: { label: "Delivered", tone: "success" },
    cancelled: { label: "Cancelled", tone: "neutral" },
    returned: { label: "Returned", tone: "warning" },
  },
  orderPayment: {
    unpaid: { label: "Not paid", tone: "neutral" },
    prepaid_pending: { label: "Waiting for payment", tone: "warning" },
    paid: { label: "Paid", tone: "success" },
    cod_due: { label: "Cash due", tone: "warning" },
    cod_collected: { label: "Cash collected", tone: "success" },
    partially_refunded: { label: "Part refunded", tone: "warning" },
    refunded: { label: "Refunded", tone: "neutral" },
    failed: { label: "Payment failed", tone: "error" },
  },
  shipment: {
    pending: { label: "Not packed", tone: "neutral" },
    packed: { label: "Packed", tone: "accent" },
    booked: { label: "Courier booked", tone: "accent" },
    shipped: { label: "On the way", tone: "accent" },
    out_for_delivery: { label: "Out for delivery", tone: "accent" },
    delivery_failed: { label: "Delivery failed", tone: "error" },
    delivered: { label: "Delivered", tone: "success" },
    rto: { label: "Coming back to shop", tone: "warning" },
    cancelled: { label: "Cancelled", tone: "neutral" },
  },
  refund: {
    requested: { label: "To send", tone: "warning" },
    processing: { label: "On its way", tone: "accent" },
    succeeded: { label: "Refunded", tone: "success" },
    failed: { label: "Refund failed", tone: "error" },
    cancelled: { label: "Cancelled", tone: "neutral" },
  },
  customerReturn: {
    requested: { label: "Requested", tone: "warning" },
    approved: { label: "Accepted", tone: "accent" },
    received: { label: "Bottles received", tone: "accent" },
    refunded: { label: "Refunded", tone: "success" },
    rejected: { label: "Refused", tone: "neutral" },
    cancelled: { label: "Cancelled", tone: "neutral" },
  },
  publication: {
    draft: { label: "Not on website", tone: "neutral" },
    blocked: { label: "Blocked", tone: "error" },
    approved: { label: "Ready to publish", tone: "accent" },
    published: { label: "Published", tone: "success" },
    withdrawn: { label: "Taken off website", tone: "neutral" },
  },
  /** Whether shoppers can see a perfume, whatever its publication says. */
  website: {
    on_website: { label: "On website", tone: "success" },
    ready: { label: "Ready to publish", tone: "accent" },
    needs_work: { label: "Needs work", tone: "warning" },
  },
  email: {
    pending: { label: "Waiting to send", tone: "warning" },
    processing: { label: "Being sent", tone: "accent" },
    sent: { label: "Sent", tone: "success" },
    failed: { label: "Not sent", tone: "error" },
  },
  review: {
    pending: { label: "Waiting for you", tone: "warning" },
    approved: { label: "On website", tone: "success" },
    rejected: { label: "Hidden", tone: "neutral" },
  },
  message: {
    new: { label: "New", tone: "warning" },
    in_progress: { label: "Being handled", tone: "accent" },
    resolved: { label: "Done", tone: "success" },
    archived: { label: "Archived", tone: "neutral" },
  },
  /** Finished bottles, oil, and packaging history share these. */
  movement: {
    receive: { label: "Added", tone: "success" },
    filled: { label: "Filled here", tone: "success" },
    used: { label: "Used to fill bottles", tone: "accent" },
    sale: { label: "Sold", tone: "accent" },
    adjust: { label: "Corrected", tone: "warning" },
    damage: { label: "Damaged", tone: "error" },
    return: { label: "Returned", tone: "neutral" },
  },
} as const satisfies Record<string, Record<string, StatusWord>>;

export type StatusKind = keyof typeof words;
export type StatusCode<K extends StatusKind> = keyof (typeof words)[K] & string;

export function statusWord<K extends StatusKind>(
  kind: K,
  code: StatusCode<K>,
): StatusWord {
  return (words[kind] as Record<string, StatusWord>)[code]!;
}

export const PAYMENT_METHOD_WORDS = {
  cash: "Cash",
  bank_transfer: "Bank transfer or UPI",
  card: "Card",
  other: "Other",
} as const;
