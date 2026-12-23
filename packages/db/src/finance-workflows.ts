import { and, eq, gte, lt, sql } from "drizzle-orm";
import {
  BUSINESS_TIMEZONE,
  businessPeriodBounds,
} from "./business-time";
import { db } from "./client";
import {
  getSalesByChannel,
  type SalesByChannel,
  type SalesPeriod,
} from "./sales-channels";
import { oilLots, productVariants, stockMovements } from "./schema";

export type ReturnedBottles = {
  /** Came back after leaving the shop, undelivered parcels included. */
  byCustomers: { bottles: number; costCents: number };
  /** Website orders cancelled before the parcel left. */
  cancelled: { bottles: number; costCents: number };
  /** Bottles whose original sale was not found, so no cost is given back. */
  withoutCost: number;
};

export type StockValue = {
  bottles: number;
  bottlesCostCents: number;
  bottlesRetailCents: number;
  bottlesWithoutCost: number;
  /** On the shelf in archived sizes; in none of the figures above. */
  archivedBottles: number;
  /** What was paid for the oil that is still left. */
  oilCostCents: number;
  oilPurchasesWithoutCost: number;
};

export type FinanceSnapshot = {
  from: string;
  to: string;
  timeZone: string;
  sales: SalesByChannel;
  cogsSnapshotCents: number;
  cogsLegacyCurrentCents: number;
  cogsTotalCents: number;
  cogsSnapshotDefectCount: number;
  /** Bottles sold with no cost, or a cost of zero because none was entered. */
  bottlesSoldWithoutCost: number;
  returned: ReturnedBottles;
  /** Cost of bottles sold, less the cost of those that came back. */
  netCostCents: number;
  /** Net sales less net cost. Courier and payment charges are not recorded. */
  profitCents: number;
  stock: StockValue;
};

/**
 * Bottles put back into stock in a period, with the cost they were sold at.
 *
 * A return row stores no cost, so it is read from the sale the row points to:
 * through the order item or invoice line, for the same size, averaged by
 * quantity when that sale took several rows. The size's present cost is never
 * used, because it may have changed since.
 */
export async function getReturnedBottles({ from, to }: SalesPeriod): Promise<ReturnedBottles> {
  const result = await db.execute<
    Record<"customer_bottles" | "customer_cost" | "cancelled_bottles" | "cancelled_cost" | "without_cost", string>
  >(sql`
    with returned as (
      select
        movement.variant_id,
        movement.quantity_delta as bottles,
        coalesce(movement.idempotency_key like 'commerce-order-cancel:%', false) as is_cancelled,
        case when item.id is not null then 'commerce_order' else 'invoice' end as sale_ref_type,
        coalesce(item.order_id, line.invoice_id)::text as sale_ref_id
      from stock_movements as movement
      left join commerce_order_items as item
        on movement.ref_type = 'commerce_order_item' and item.id::text = movement.ref_id
      left join invoice_lines as line
        on movement.ref_type = 'invoice_line_return' and line.id::text = movement.ref_id
      where movement.type = 'return'
        and movement.created_at >= ${from} and movement.created_at < ${to}
    ), priced as (
      select returned.bottles, returned.is_cancelled,
        round(returned.bottles * sale.cost / sale.bottles) as cost
      from returned
      left join lateral (
        select
          sum(-sold.quantity_delta::numeric * sold.unit_cost_cents) as cost,
          sum(-sold.quantity_delta) as bottles
        from stock_movements as sold
        where sold.type = 'sale'
          and sold.ref_type = returned.sale_ref_type
          and sold.ref_id = returned.sale_ref_id
          and sold.variant_id = returned.variant_id
      ) as sale on true
    )
    select
      coalesce(sum(bottles) filter (where not is_cancelled), 0) as customer_bottles,
      coalesce(sum(cost) filter (where not is_cancelled), 0) as customer_cost,
      coalesce(sum(bottles) filter (where is_cancelled), 0) as cancelled_bottles,
      coalesce(sum(cost) filter (where is_cancelled), 0) as cancelled_cost,
      coalesce(sum(bottles) filter (where cost is null), 0) as without_cost
    from priced
  `);
  const row = result.rows[0];
  return {
    byCustomers: {
      bottles: Number(row?.customer_bottles ?? 0),
      costCents: Number(row?.customer_cost ?? 0),
    },
    cancelled: {
      bottles: Number(row?.cancelled_bottles ?? 0),
      costCents: Number(row?.cancelled_cost ?? 0),
    },
    withoutCost: Number(row?.without_cost ?? 0),
  };
}

/** What the shelf is worth now: ready bottles in active sizes, and oil. */
export async function getStockValue(): Promise<StockValue> {
  const isActive = eq(productVariants.status, "active");
  const onHand = productVariants.quantityOnHand;
  const [[bottles], [oil]] = await Promise.all([
    db
      .select({
        total: sql<string>`coalesce(sum(${onHand}) filter (where ${isActive}), 0)`,
        cost: sql<string>`coalesce(sum(${onHand}::bigint * ${productVariants.costCents}) filter (where ${isActive}), 0)`,
        retail: sql<string>`coalesce(sum(${onHand}::bigint * ${productVariants.retailCents}) filter (where ${isActive}), 0)`,
        withoutCost: sql<string>`coalesce(sum(${onHand}) filter (where ${isActive} and ${productVariants.costCents} = 0), 0)`,
        archived: sql<string>`coalesce(sum(${onHand}) filter (where not ${isActive}), 0)`,
      })
      .from(productVariants),
    db
      .select({
        cost: sql<string>`coalesce(round(sum(${oilLots.totalCostCents}::numeric * ${oilLots.remainingQuantityMl} / ${oilLots.receivedQuantityMl})), 0)`,
        withoutCost: sql<string>`count(*) filter (where ${oilLots.totalCostCents} is null)`,
      })
      .from(oilLots)
      .where(sql`${oilLots.remainingQuantityMl} > 0`),
  ]);
  return {
    bottles: Number(bottles?.total ?? 0),
    bottlesCostCents: Number(bottles?.cost ?? 0),
    bottlesRetailCents: Number(bottles?.retail ?? 0),
    bottlesWithoutCost: Number(bottles?.withoutCost ?? 0),
    archivedBottles: Number(bottles?.archived ?? 0),
    oilCostCents: Number(oil?.cost ?? 0),
    oilPurchasesWithoutCost: Number(oil?.withoutCost ?? 0),
  };
}

/**
 * Read-only finance projection.
 *
 * New sale rows are valued only from captured `snapshot` cost. Historical
 * expansion rows remain visibly separated as `legacy_current`; malformed sale
 * rows are surfaced as defects and never silently repriced from a live variant.
 */
export async function getFinanceSnapshot(
  days = 30,
  options: { now?: Date; timeZone?: string } = {},
): Promise<FinanceSnapshot> {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? BUSINESS_TIMEZONE;
  const { from, to } = businessPeriodBounds(days, now, timeZone);
  const { costBasis, quantityDelta, unitCostCents } = stockMovements;
  const cost = sql`-${quantityDelta}::bigint * ${unitCostCents}`;

  const [sales, returned, stock, [cogs]] = await Promise.all([
    getSalesByChannel({ from, to }),
    getReturnedBottles({ from, to }),
    getStockValue(),
    db
      .select({
        snapshot: sql<string>`coalesce(sum(${cost}) filter (where ${costBasis} = 'snapshot'), 0)`,
        legacy: sql<string>`coalesce(sum(${cost}) filter (where ${costBasis} = 'legacy_current'), 0)`,
        defects: sql<string>`count(*) filter (where ${costBasis} is null or ${unitCostCents} is null)`,
        withoutCost: sql<string>`coalesce(sum(-${quantityDelta}) filter (where coalesce(${unitCostCents}, 0) = 0), 0)`,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.type, "sale"),
          gte(stockMovements.createdAt, from),
          lt(stockMovements.createdAt, to),
        ),
      ),
  ]);

  const cogsSnapshotCents = Number(cogs?.snapshot ?? 0);
  const cogsLegacyCurrentCents = Number(cogs?.legacy ?? 0);
  const cogsTotalCents = cogsSnapshotCents + cogsLegacyCurrentCents;
  const netCostCents =
    cogsTotalCents - returned.byCustomers.costCents - returned.cancelled.costCents;

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    timeZone,
    sales,
    cogsSnapshotCents,
    cogsLegacyCurrentCents,
    cogsTotalCents,
    cogsSnapshotDefectCount: Number(cogs?.defects ?? 0),
    bottlesSoldWithoutCost: Number(cogs?.withoutCost ?? 0),
    returned,
    netCostCents,
    profitCents: sales.total.netCents - netCostCents,
    stock,
  };
}
