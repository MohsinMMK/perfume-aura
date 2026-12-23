import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { DomainError } from "./domain-errors";
import { applyMovementInTransaction } from "./inventory";
import { commerceOrderEvents, commerceOrderItems, products, productVariants, stockMovements } from "./schema";
import type { DbTransaction } from "./transactions";

const RESTOCK_REF_TYPE = "commerce_order_item";

/** The order event written each time a returned parcel is sent to the customer again. */
export const ORDER_SENT_AGAIN_EVENT_TYPE = "sent_again";

/** How often the order's bottles were sent again. Hold the order row lock. */
export async function countOrderResends(tx: DbTransaction, orderId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(commerceOrderEvents)
    .where(and(eq(commerceOrderEvents.orderId, orderId), eq(commerceOrderEvents.eventType, ORDER_SENT_AGAIN_EVENT_TYPE)));
  return row?.total ?? 0;
}

/** Ends a "once per order" key, so each trip to the customer has its own. Empty for the first trip. */
export const orderRoundSuffix = (resends: number): string => (resends > 0 ? `:again-${resends}` : "");

export type RestockLine = Readonly<{ orderItemId: string; quantity: number }>;

/**
 * Puts bottles of a storefront order back into finished stock. The caller
 * holds the order row lock and has checked that this return happens once.
 *
 * Bottles made at sale come back as finished bottles: oil, base and packaging
 * are never restored. Across cancellation, customer returns and parcels
 * returned to origin, an item can never bring back more than was sold, counting
 * the bottles again each time the order was sent again. Rows
 * are locked products first, then variants, each in id order.
 *
 * Returns the number of bottles restocked. An item whose size was deleted has
 * no stock row and is skipped.
 */
export async function restockOrderItemsInTransaction(
  tx: DbTransaction,
  input: Readonly<{
    orderId: string;
    lines: readonly RestockLine[];
    /** Names this restock; one movement per item is keyed `<prefix>:<item id>`. */
    idempotencyPrefix: string;
    note: string;
    actorUserId: string;
  }>,
): Promise<number> {
  const quantities = new Map<string, number>();
  for (const line of input.lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 0) {
      throw new DomainError("INVALID_INPUT", "Restock quantity must be a whole number, zero or more");
    }
    if (quantities.has(line.orderItemId)) {
      throw new DomainError("INVALID_INPUT", "An order item was listed twice");
    }
    quantities.set(line.orderItemId, line.quantity);
  }
  const itemIds = [...quantities.keys()];
  if (itemIds.length === 0) return 0;

  const items = await tx
    .select({
      id: commerceOrderItems.id,
      variantId: commerceOrderItems.variantId,
      quantity: commerceOrderItems.quantity,
    })
    .from(commerceOrderItems)
    .where(and(eq(commerceOrderItems.orderId, input.orderId), inArray(commerceOrderItems.id, itemIds)));
  if (items.length !== itemIds.length) {
    throw new DomainError("NOT_FOUND", "A bottle does not belong to this order");
  }

  const earlier = await tx
    .select({
      itemId: stockMovements.refId,
      quantity: sql<number>`coalesce(sum(${stockMovements.quantityDelta}), 0)::int`,
    })
    .from(stockMovements)
    .where(and(
      eq(stockMovements.type, "return"),
      eq(stockMovements.refType, RESTOCK_REF_TYPE),
      inArray(stockMovements.refId, itemIds),
    ))
    .groupBy(stockMovements.refId);
  const restocked = new Map(earlier.map((row) => [row.itemId, Number(row.quantity)]));

  const timesSold = 1 + await countOrderResends(tx, input.orderId);
  const restocks: Array<{ itemId: string; variantId: string; quantity: number }> = [];
  for (const item of items) {
    const quantity = quantities.get(item.id) ?? 0;
    if (quantity === 0) continue;
    if ((restocked.get(item.id) ?? 0) + quantity > item.quantity * timesSold) {
      throw new DomainError("CONFLICT", "More bottles would go back to stock than were sold");
    }
    if (item.variantId) restocks.push({ itemId: item.id, variantId: item.variantId, quantity });
  }
  if (restocks.length === 0) return 0;

  const variantIds = [...new Set(restocks.map((restock) => restock.variantId))];
  const variants = await tx
    .select({ productId: productVariants.productId })
    .from(productVariants)
    .where(inArray(productVariants.id, variantIds));
  await tx
    .select({ id: products.id })
    .from(products)
    .where(inArray(products.id, [...new Set(variants.map((variant) => variant.productId))]))
    .orderBy(asc(products.id))
    .for("update");
  await tx
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(inArray(productVariants.id, variantIds))
    .orderBy(asc(productVariants.id))
    .for("update");

  let total = 0;
  for (const restock of restocks) {
    await applyMovementInTransaction(tx, {
      variantId: restock.variantId,
      type: "return",
      quantity: restock.quantity,
      refType: RESTOCK_REF_TYPE,
      refId: restock.itemId,
      note: input.note,
      userId: input.actorUserId,
      idempotencyKey: `${input.idempotencyPrefix}:${restock.itemId}`,
    });
    total += restock.quantity;
  }
  return total;
}
