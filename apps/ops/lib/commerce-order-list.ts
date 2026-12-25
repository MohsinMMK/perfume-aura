/**
 * Order list read for Ops. A plain module, not "use server": its function
 * takes the viewer's payment visibility, so only an authorized caller in
 * `commerce.ts` may reach it.
 */
import {
  and,
  commerceOrderItems,
  commerceOrders,
  count,
  db,
  desc,
  eq,
  inArray,
  ORDER_SENT_AGAIN_EVENT_TYPE,
  shipments,
  sql,
} from "@perfume-aura/db";
import {
  PARCEL_RECEIVED_EVENT_TYPE,
  type OrderPaymentFilter,
  type OrderStage,
  type ShipmentStatus,
} from "./commerce-fulfilment";
import { isRefundCovered } from "./commerce-refund-cover";
import { cleanSearch, likePattern } from "./commerce-search";
import {
  DEFAULT_PAGE_SIZE,
  pageOffset,
  paginatedResult,
  type PaginatedResult,
} from "./pagination";
import { sortOrder } from "./sort-order";
import type { Sort } from "./table-sort";

export type CommerceOrderRow = {
  id: string;
  orderNumber: string;
  status: string;
  paymentState: string | null;
  totalAmountMinor: number | null;
  customerName: string | null;
  city: string | null;
  items: OrderListItem[];
  /** Paid, still in the shop and not being refunded in full: it may be packed and sent. */
  canSend: boolean;
  /** Coming back to the shop and not received yet. */
  awaitsParcel: boolean;
  /** A refund somebody must send; null unless the viewer manages payments. */
  isRefundDue: boolean | null;
  /** Cashfree has a refund and is paying it; null as above. */
  isRefundOnItsWay: boolean | null;
  placedAt: Date;
  shipmentStatus: ShipmentStatus | null;
  /** Sent back with a shipment save so a stale form is refused. */
  shipmentUpdatedAt: Date | null;
  courier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
};

export type OrderListItem = { productName: string; sizeMl: number; quantity: number };

const isOpenOrder = sql`${commerceOrders.status} IN ('confirmed', 'processing')`;
const hasNoParcel = sql`(${shipments.status} IS NULL OR ${shipments.status} IN ('pending', 'cancelled'))`;

/**
 * An order nobody has packed. One whose money is all going back no longer
 * ships, so it is left out; it still shows under All.
 */
const isToPack = and(isOpenOrder, hasNoParcel, sql`NOT ${isRefundCovered}`);

/** A parcel coming back that staff have not marked as received since it was last sent. */
const awaitsParcel = sql`(coalesce(${shipments.status} = 'rto', false) AND NOT EXISTS (
  SELECT 1 FROM commerce_order_events AS received
  WHERE received.order_id = ${commerceOrders.id} AND received.event_type = ${PARCEL_RECEIVED_EVENT_TYPE}
    AND NOT EXISTS (
      SELECT 1 FROM commerce_order_events AS resent
      WHERE resent.order_id = received.order_id AND resent.event_type = ${ORDER_SENT_AGAIN_EVENT_TYPE}
        AND resent.created_at >= received.created_at
    )
))`;

const stageConditions: Readonly<Record<OrderStage, ReturnType<typeof and>>> = {
  to_pack: isToPack,
  packing: and(isOpenOrder, sql`${shipments.status} IN ('packed', 'booked')`),
  with_courier: eq(commerceOrders.status, "shipped"),
  delivery_problem: sql`(${shipments.status} = 'delivery_failed' OR ${awaitsParcel})`,
  delivered: eq(commerceOrders.status, "delivered"),
  cancelled: eq(commerceOrders.status, "cancelled"),
  returned: eq(commerceOrders.status, "returned"),
  awaiting_payment: eq(commerceOrders.status, "pending"),
};

/** How long an unconfirmed late payment stays listed; the storefront stops asking after a week. */
const UNCONFIRMED_LATE_PAYMENT_DAYS = 14;

/** An unfinished refund, split by whether Cashfree has answered; without an answer `canResendRefund` allows sending it again. */
const hasRefund = (isWithCashfree: boolean) => sql`EXISTS (
  SELECT 1 FROM commerce_refunds AS open_refund
  INNER JOIN payment_attempts AS refunded_payment ON refunded_payment.id = open_refund.payment_attempt_id
  WHERE refunded_payment.order_id = ${commerceOrders.id} AND open_refund.status IN ('requested', 'processing')
    AND open_refund.provider_refund_id IS ${isWithCashfree ? sql`NOT NULL` : sql`NULL`}
)`;

/** A returned order `sendOrderAgain` would accept, apart from the bottles it needs. */
export const canSendAgain = sql<boolean>`(${commerceOrders.status} = 'returned'
  AND coalesce(${shipments.status} = 'rto', false) AND NOT ${awaitsParcel}
  AND ${commerceOrders.paymentState} = 'paid'
  AND NOT ${hasRefund(true)} AND NOT ${hasRefund(false)}
  AND NOT EXISTS (
    SELECT 1 FROM commerce_returns AS open_return
    WHERE open_return.order_id = ${commerceOrders.id} AND open_return.status IN ('requested', 'approved', 'received')
  ))`;

/**
 * Money somebody must still send back: a refund Cashfree has not confirmed, a
 * cancelled order whose money is still here, or one where Cashfree shows a late
 * payment it has not confirmed. Nobody else brings these to staff.
 */
export const isRefundDue = sql`(${hasRefund(false)} OR ${commerceOrders.status} = 'cancelled' AND (
  (${commerceOrders.paymentState} IN ('paid', 'partially_refunded') AND EXISTS (
    SELECT 1 FROM payment_attempts AS captured
    WHERE captured.order_id = ${commerceOrders.id} AND captured.provider = 'cashfree' AND captured.status = 'succeeded'
      AND captured.amount_minor > coalesce((
        SELECT sum(refund.amount_minor) FROM commerce_refunds AS refund
        WHERE refund.payment_attempt_id = captured.id AND refund.status NOT IN ('failed', 'cancelled')
      ), 0)
  ))
  OR (${commerceOrders.paymentState} = 'failed'
    AND ${commerceOrders.cancelledAt} > now() - make_interval(days => ${UNCONFIRMED_LATE_PAYMENT_DAYS})
    AND EXISTS (
      SELECT 1 FROM payment_attempts AS unconfirmed
      WHERE unconfirmed.order_id = ${commerceOrders.id}
        AND unconfirmed.last_reconciliation_error_code = 'late_payment_unconfirmed'
    ))
))`;

const paymentConditions: Readonly<Record<OrderPaymentFilter, ReturnType<typeof and>>> = {
  paid: eq(commerceOrders.paymentState, "paid"),
  unpaid: sql`${commerceOrders.paymentState} IN ('unpaid', 'prepaid_pending', 'failed')`,
  refunded: sql`${commerceOrders.paymentState} IN ('partially_refunded', 'refunded')`,
  refund_due: isRefundDue,
};

/** What `orderStatusWord` and `nextOrderStep` need, for a query joined to `shipments`. */
export function orderProgressColumns(canManagePayments: boolean) {
  return {
    canSend: sql<boolean>`(${isOpenOrder} AND NOT ${isRefundCovered})`,
    awaitsParcel: sql<boolean>`${awaitsParcel}`,
    isRefundDue: canManagePayments ? sql<boolean | null>`${isRefundDue}` : sql<boolean | null>`null::boolean`,
    isRefundOnItsWay: canManagePayments ? sql<boolean | null>`${hasRefund(true)}` : sql<boolean | null>`null::boolean`,
  };
}

/** Order number, name, phone or email. The phone also matches without spaces or +91. */
function searchCondition(value: string | undefined) {
  const pattern = likePattern(value);
  if (!pattern) return undefined;
  const term = cleanSearch(value);
  const digits = /^[+\d\s()-]+$/.test(term) ? term.replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "") : "";
  const address = commerceOrders.shippingAddressSnapshot;
  return sql`(${commerceOrders.orderNumber} ILIKE ${pattern}
    OR ${commerceOrders.guestEmail} ILIKE ${pattern}
    OR ${address}->>'recipientName' ILIKE ${pattern}
    ${digits.length >= 4 ? sql`OR regexp_replace(concat_ws('/', ${address}->>'phone', ${address}->>'alternatePhone'), '[^0-9/]', '', 'g') LIKE ${`%${digits}%`}` : sql``})`;
}

/** The first lines of each order on the page, in one query. */
async function readItems(orderIds: readonly string[]): Promise<ReadonlyMap<string, OrderListItem[]>> {
  const items = new Map<string, OrderListItem[]>();
  if (orderIds.length === 0) return items;
  const rows = await db.select({
    orderId: commerceOrderItems.orderId,
    productName: commerceOrderItems.productNameSnapshot,
    sizeMl: commerceOrderItems.sizeMlSnapshot,
    quantity: commerceOrderItems.quantity,
  }).from(commerceOrderItems)
    .where(inArray(commerceOrderItems.orderId, [...orderIds]))
    .orderBy(commerceOrderItems.createdAt, commerceOrderItems.id);
  for (const { orderId, ...item } of rows) items.set(orderId, [...(items.get(orderId) ?? []), item]);
  return items;
}

/**
 * One page of orders, newest first unless sorted. Without payment access the
 * payment filter and the order by total are ignored, and payment state and
 * totals are never read.
 */
export async function readCommerceOrders(input: Readonly<{
  stage?: OrderStage | undefined;
  payment?: OrderPaymentFilter | undefined;
  search?: string | undefined;
  sort?: Sort<"orders"> | undefined;
  page: number;
  canManagePayments: boolean;
}>): Promise<PaginatedResult<CommerceOrderRow>> {
  const { canManagePayments } = input;
  const customerName = sql<string | null>`nullif(btrim(${commerceOrders.shippingAddressSnapshot}->>'recipientName'), '')`;
  const sort = !canManagePayments && input.sort?.endsWith("total") ? undefined : input.sort;
  const where = and(
    input.stage ? stageConditions[input.stage] : undefined,
    input.payment && canManagePayments ? paymentConditions[input.payment] : undefined,
    searchCondition(input.search),
  );
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: commerceOrders.id,
        orderNumber: commerceOrders.orderNumber,
        status: commerceOrders.status,
        paymentState: canManagePayments
          ? sql<string | null>`CASE WHEN ${commerceOrders.paymentState} IN ('cod_due', 'cod_collected') THEN NULL ELSE ${commerceOrders.paymentState}::text END`
          : sql<string | null>`null::text`,
        totalAmountMinor: canManagePayments
          ? commerceOrders.totalAmountMinor
          : sql<number | null>`null::bigint`,
        customerName,
        city: sql<string | null>`nullif(btrim(${commerceOrders.shippingAddressSnapshot}->>'city'), '')`,
        ...orderProgressColumns(canManagePayments),
        placedAt: commerceOrders.placedAt,
        shipmentStatus: shipments.status,
        shipmentUpdatedAt: shipments.updatedAt,
        courier: shipments.courier,
        trackingNumber: shipments.trackingNumber,
        trackingUrl: shipments.trackingUrl,
      })
      .from(commerceOrders)
      .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
      .where(where)
      .orderBy(
        ...sortOrder(sort, {
          date: commerceOrders.placedAt,
          customer: customerName,
          total: commerceOrders.totalAmountMinor,
        }),
        desc(commerceOrders.placedAt),
        desc(commerceOrders.id),
      )
      .limit(DEFAULT_PAGE_SIZE)
      .offset(pageOffset(input.page, DEFAULT_PAGE_SIZE)),
    db
      .select({ total: count(commerceOrders.id) })
      .from(commerceOrders)
      .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
      .where(where),
  ]);
  const items = await readItems(rows.map((row) => row.id));
  return paginatedResult(
    rows.map((row) => ({ ...row, items: items.get(row.id) ?? [] })),
    Number(totals?.total ?? 0),
    input.page,
    DEFAULT_PAGE_SIZE,
  );
}

async function countOrders(where: ReturnType<typeof and>): Promise<number> {
  const [row] = await db
    .select({ total: count(commerceOrders.id) })
    .from(commerceOrders)
    .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
    .where(where);
  return Number(row?.total ?? 0);
}

/** How many orders `/commerce/orders?stage=` lists. */
export async function readOrderStageCount(stage: OrderStage): Promise<number> {
  return countOrders(stageConditions[stage]);
}

export async function readOrdersToPackCount(): Promise<number> {
  return readOrderStageCount("to_pack");
}

/** How many orders `/commerce/orders?payment=refund_due` lists; payment managers only. */
export async function readRefundsDueCount(): Promise<number> {
  return countOrders(isRefundDue);
}
