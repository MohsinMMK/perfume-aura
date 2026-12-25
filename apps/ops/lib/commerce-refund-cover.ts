/**
 * Whether the customer is getting all of their money back, so the parcel must
 * not leave. A refund counts from the moment staff ask for it: the order turns
 * `refunded` only when Cashfree confirms, which can take days.
 */
import { commerceOrders, eq, sql, type db } from "@perfume-aura/db";

type Reader = Pick<typeof db, "select">;

export const DO_NOT_SEND_MESSAGE = "Do not send this order. It has to be cancelled, which puts its bottles back in stock.";

/** For any query on `commerce_orders`. The names are written out because Drizzle drops the table name in a query without a join. */
export const isRefundCovered = sql<boolean>`("commerce_orders"."payment_state" = 'refunded' OR EXISTS (
  SELECT 1 FROM payment_attempts AS captured
  WHERE captured.order_id = "commerce_orders"."id" AND captured.provider = 'cashfree' AND captured.status = 'succeeded'
    AND captured.amount_minor <= coalesce((
      SELECT sum(refund.amount_minor) FROM commerce_refunds AS refund
      WHERE refund.payment_attempt_id = captured.id AND refund.status NOT IN ('failed', 'cancelled')
    ), 0)
))`;

/**
 * The same question for one order. Call it after locking the order row, as its
 * own statement: a refund saved while the lock was awaited is seen only then.
 */
export async function isOrderRefundCovered(reader: Reader, orderId: string): Promise<boolean> {
  const [row] = await reader.select({ isCovered: isRefundCovered })
    .from(commerceOrders).where(eq(commerceOrders.id, orderId)).limit(1);
  return row?.isCovered ?? false;
}
