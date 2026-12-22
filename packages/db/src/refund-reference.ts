/** Cashfree's limits for `refund_id` and `refund_note` (API 2026-01-01). */
export const CASHFREE_REFUND_ID_MAX_LENGTH = 40;
export const CASHFREE_REFUND_NOTE_MAX_LENGTH = 100;

/** Every refund status Cashfree documents, plus `FAILED`. */
export const CASHFREE_REFUND_STATUSES = [
  "SUCCESS",
  "PENDING",
  "PENDING_APPROVAL",
  "ONHOLD",
  "CANCELLED",
  "REJECTED",
  "FAILED",
] as const;

export type CashfreeRefundStatus = (typeof CASHFREE_REFUND_STATUSES)[number];

/** Cashfree may still pay an open refund, so its amount stays reserved. */
export function isCashfreeRefundOpen(status: CashfreeRefundStatus): boolean {
  return status === "PENDING" || status === "PENDING_APPROVAL" || status === "ONHOLD";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The refund's name at Cashfree, derived from its idempotency key. Ops sends
 * it and the storefront reconciliation looks it up, so both must use this. The
 * reference has letters and digits only, as Cashfree asks, and no hyphens.
 */
export function cashfreeRefundReference(idempotencyKey: string): string {
  if (!UUID.test(idempotencyKey)) throw new Error("Refund idempotency key must be a UUID");
  return `refund${idempotencyKey.replaceAll("-", "").toLowerCase()}`;
}
