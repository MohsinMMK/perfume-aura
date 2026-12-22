/**
 * Order list read for Ops. A plain module, not "use server": its function
 * takes the viewer's payment visibility, so only an authorized caller in
 * `commerce.ts` may reach it.
 */
import {
  and,
  commerceOrders,
  count,
  db,
  desc,
  eq,
  shipments,
  sql,
} from "@perfume-aura/db";
import {
  maskPhone,
  type OrderPaymentFilter,
  type OrderStage,
  type ShipmentStatus,
} from "./commerce-fulfilment";
import {
  DEFAULT_PAGE_SIZE,
  pageOffset,
  paginatedResult,
  type PaginatedResult,
} from "./pagination";

export type CommerceOrderRow = {
  id: string;
  orderNumber: string;
  status: string;
  paymentState: string | null;
  totalAmountMinor: number | null;
  guestEmail: string | null;
  /** Last four digits only; the full number is on the order detail page. */
  phoneMasked: string | null;
  placedAt: Date;
  shipmentStatus: ShipmentStatus | null;
  /** Sent back with a shipment save so a stale form is refused. */
  shipmentUpdatedAt: Date | null;
  courier: string | null;
  trackingNumber: string | null;
};

const isOpenOrder = sql`${commerceOrders.status} IN ('confirmed', 'processing')`;
const hasNoParcel = sql`(${shipments.status} IS NULL OR ${shipments.status} IN ('pending', 'cancelled'))`;

/**
 * An order nobody has packed. A fully refunded one no longer ships, so it is
 * left out; it still shows under All.
 */
const isToPack = and(isOpenOrder, hasNoParcel, sql`${commerceOrders.paymentState} <> 'refunded'`);

const stageConditions: Readonly<Record<OrderStage, ReturnType<typeof and>>> = {
  to_pack: isToPack,
  packing: and(isOpenOrder, sql`${shipments.status} IN ('packed', 'booked')`),
  with_courier: eq(commerceOrders.status, "shipped"),
  delivered: eq(commerceOrders.status, "delivered"),
  cancelled: eq(commerceOrders.status, "cancelled"),
  returned: eq(commerceOrders.status, "returned"),
  awaiting_payment: eq(commerceOrders.status, "pending"),
};

/** How long an unconfirmed late payment stays listed; the storefront stops asking after a week. */
const UNCONFIRMED_LATE_PAYMENT_DAYS = 14;

/**
 * A cancelled order whose money is still here with no refund on its way, or
 * where Cashfree shows a late payment it has not confirmed. Nobody else brings
 * these to staff.
 */
export const isRefundDue = sql`(${commerceOrders.status} = 'cancelled' AND (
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

export async function readRefundsDueCount(): Promise<number> {
  const [row] = await db.select({ total: count(commerceOrders.id) }).from(commerceOrders).where(isRefundDue);
  return Number(row?.total ?? 0);
}

const paymentConditions: Readonly<Record<OrderPaymentFilter, ReturnType<typeof and>>> = {
  paid: eq(commerceOrders.paymentState, "paid"),
  unpaid: sql`${commerceOrders.paymentState} IN ('unpaid', 'prepaid_pending', 'failed')`,
  refunded: sql`${commerceOrders.paymentState} IN ('partially_refunded', 'refunded')`,
  refund_due: isRefundDue,
};

/**
 * One page of orders, newest first. Without payment access the payment filter
 * is ignored and payment state and totals are never read.
 */
export async function readCommerceOrders(input: Readonly<{
  stage?: OrderStage | undefined;
  payment?: OrderPaymentFilter | undefined;
  page: number;
  canManagePayments: boolean;
}>): Promise<PaginatedResult<CommerceOrderRow>> {
  const { canManagePayments } = input;
  const where = and(
    input.stage ? stageConditions[input.stage] : undefined,
    input.payment && canManagePayments ? paymentConditions[input.payment] : undefined,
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
        guestEmail: commerceOrders.guestEmail,
        phone: sql<string | null>`${commerceOrders.shippingAddressSnapshot}->>'phone'`,
        placedAt: commerceOrders.placedAt,
        shipmentStatus: shipments.status,
        shipmentUpdatedAt: shipments.updatedAt,
        courier: shipments.courier,
        trackingNumber: shipments.trackingNumber,
      })
      .from(commerceOrders)
      .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
      .where(where)
      .orderBy(desc(commerceOrders.placedAt), desc(commerceOrders.id))
      .limit(DEFAULT_PAGE_SIZE)
      .offset(pageOffset(input.page, DEFAULT_PAGE_SIZE)),
    db
      .select({ total: count(commerceOrders.id) })
      .from(commerceOrders)
      .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
      .where(where),
  ]);
  return paginatedResult(
    rows.map(({ phone, ...row }) => ({ ...row, phoneMasked: maskPhone(phone) })),
    Number(totals?.total ?? 0),
    input.page,
    DEFAULT_PAGE_SIZE,
  );
}

export async function readOrdersToPackCount(): Promise<number> {
  const [row] = await db
    .select({ total: count(commerceOrders.id) })
    .from(commerceOrders)
    .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
    .where(isToPack);
  return Number(row?.total ?? 0);
}
