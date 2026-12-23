import {
  commerceOrderItems,
  commerceOrders,
  db,
  eq,
  inArray,
  invoiceLines,
  invoices,
} from "@perfume-aura/db";

/** What a stock change belongs to, as words and a link. */
export type MovementSource = { label: string; href: string };

type MovementRef = { refType: string | null; refId: string | null };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const invoiceSource = (id: string, number: string | null): MovementSource => ({
  label: number ?? "Draft invoice",
  href: `/invoices/${id}`,
});
const orderSource = (orderNumber: string): MovementSource => ({
  label: `Online order ${orderNumber}`,
  href: `/commerce/orders/${encodeURIComponent(orderNumber)}`,
});

/**
 * The invoice or online order behind each history row, in at most four queries
 * for a whole page. The answer lines up with `rows`; a change made by hand, or
 * a reference to something else, gives null.
 */
export async function loadMovementSources(
  rows: readonly MovementRef[],
): Promise<(MovementSource | null)[]> {
  const idsOf = (...types: string[]) => [
    ...new Set(
      rows.flatMap(({ refType, refId }) =>
        refType && refId && types.includes(refType) && UUID.test(refId) ? [refId] : [],
      ),
    ),
  ];
  // A bottle made at sale names the sale it was made for: an invoice or an order.
  const invoiceIds = idsOf("invoice", "fill");
  const orderIds = idsOf("commerce_order", "fill");
  const lineIds = idsOf("invoice_line_return");
  const itemIds = idsOf("commerce_order_item");

  const [invoiceRows, orderRows, lineRows, itemRows] = await Promise.all([
    invoiceIds.length
      ? db
          .select({ id: invoices.id, number: invoices.number })
          .from(invoices)
          .where(inArray(invoices.id, invoiceIds))
      : [],
    orderIds.length
      ? db
          .select({ id: commerceOrders.id, orderNumber: commerceOrders.orderNumber })
          .from(commerceOrders)
          .where(inArray(commerceOrders.id, orderIds))
      : [],
    lineIds.length
      ? db
          .select({ id: invoiceLines.id, invoiceId: invoices.id, number: invoices.number })
          .from(invoiceLines)
          .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
          .where(inArray(invoiceLines.id, lineIds))
      : [],
    itemIds.length
      ? db
          .select({ id: commerceOrderItems.id, orderNumber: commerceOrders.orderNumber })
          .from(commerceOrderItems)
          .innerJoin(commerceOrders, eq(commerceOrders.id, commerceOrderItems.orderId))
          .where(inArray(commerceOrderItems.id, itemIds))
      : [],
  ]);

  const invoicesById = new Map(
    invoiceRows.map((row) => [row.id, invoiceSource(row.id, row.number)]),
  );
  const ordersById = new Map(orderRows.map((row) => [row.id, orderSource(row.orderNumber)]));
  const linesById = new Map(
    lineRows.map((row) => [row.id, invoiceSource(row.invoiceId, row.number)]),
  );
  const itemsById = new Map(itemRows.map((row) => [row.id, orderSource(row.orderNumber)]));

  return rows.map(({ refType, refId }) => {
    if (!refId) return null;
    switch (refType) {
      case "invoice":
        return invoicesById.get(refId) ?? null;
      case "commerce_order":
        return ordersById.get(refId) ?? null;
      case "fill":
        return invoicesById.get(refId) ?? ordersById.get(refId) ?? null;
      case "invoice_line_return":
        return linesById.get(refId) ?? null;
      case "commerce_order_item":
        return itemsById.get(refId) ?? null;
      default:
        return null;
    }
  });
}
