/**
 * The Reports page's numbers. A plain module, not "use server": it does not
 * check who is asking, so only `reports.ts` may reach it.
 */
import {
  and,
  asc,
  count,
  db,
  desc,
  eq,
  getReturnedBottles,
  getSalesByChannel,
  gte,
  invoices,
  lt,
  oilDaysLeft,
  oilLots,
  oilMovements,
  payments,
  products,
  productVariants,
  sql,
  stockMovements,
  type ReturnedBottles,
  type SalesByChannel,
  type SalesPeriod,
} from "@perfume-aura/db";

const TOP_PERFUMES = 10;
const OIL_ROWS = 10;

export type OperationsReport = {
  from: Date;
  to: Date;
  sales: SalesByChannel;
  returned: ReturnedBottles;
  oilUsedMl: number;
  /** Unpaid invoices as they stand now, not only those of the period. */
  unpaid: { count: number; amountCents: number };
  topPerfumes: Array<{
    variantId: string;
    productId: string;
    productName: string;
    sizeMl: number;
    quantity: number;
    websiteQuantity: number;
  }>;
  shopPayments: Array<{
    method: "cash" | "bank_transfer" | "card" | "other";
    count: number;
    amountCents: number;
  }>;
  oilRunningOut: Array<{
    productId: string;
    productName: string;
    freeMl: number;
    usedMl: number;
    daysLeft: number | null;
  }>;
};

export async function readOperationsReport(
  { from, to }: SalesPeriod,
  days: number,
): Promise<OperationsReport> {
  const isOilUsed = and(
    eq(oilMovements.type, "sale"),
    gte(oilMovements.createdAt, from),
    lt(oilMovements.createdAt, to),
  );
  const soldBottles = sql<number>`sum(-${stockMovements.quantityDelta})::int`;
  const oilFree = db
    .select({
      productId: oilLots.productId,
      freeMl: sql<number>`sum(${oilLots.remainingQuantityMl} - ${oilLots.reservedQuantityMl})::int`.as("free_ml"),
    })
    .from(oilLots)
    .groupBy(oilLots.productId)
    .as("oil_free");
  const oilUsed = db
    .select({
      productId: oilMovements.productId,
      usedMl: sql<number>`sum(-${oilMovements.quantityDeltaMl})::int`.as("used_ml"),
    })
    .from(oilMovements)
    .where(isOilUsed)
    .groupBy(oilMovements.productId)
    .as("oil_used");

  const [
    sales,
    returned,
    [oilTotal],
    [unpaid],
    topPerfumes,
    shopPayments,
    oilRows,
  ] = await Promise.all([
    getSalesByChannel({ from, to }),
    getReturnedBottles({ from, to }),
    db
      .select({ usedMl: sql<string>`coalesce(sum(-${oilMovements.quantityDeltaMl}), 0)` })
      .from(oilMovements)
      .where(isOilUsed),
    db
      .select({
        count: count(invoices.id),
        amountCents: sql<string>`coalesce(sum(${invoices.totalCents} - ${invoices.amountPaidCents}), 0)`,
      })
      .from(invoices)
      .where(eq(invoices.status, "issued")),
    db
      .select({
        variantId: productVariants.id,
        productId: products.id,
        productName: products.name,
        sizeMl: productVariants.sizeMl,
        quantity: soldBottles,
        websiteQuantity: sql<number>`coalesce(sum(-${stockMovements.quantityDelta}) filter (where ${stockMovements.refType} = 'commerce_order'), 0)::int`,
      })
      .from(stockMovements)
      .innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(
        and(
          eq(stockMovements.type, "sale"),
          gte(stockMovements.createdAt, from),
          lt(stockMovements.createdAt, to),
        ),
      )
      .groupBy(productVariants.id, products.id)
      .orderBy(desc(soldBottles), asc(products.name), asc(productVariants.sizeMl), asc(productVariants.id))
      .limit(TOP_PERFUMES),
    db
      .select({
        method: payments.method,
        count: count(payments.id),
        amountCents: sql<string>`sum(${payments.amountCents})`,
      })
      .from(payments)
      .where(and(gte(payments.paidAt, from), lt(payments.paidAt, to)))
      .groupBy(payments.method)
      .orderBy(desc(sql`sum(${payments.amountCents})`), asc(payments.method)),
    db
      .select({
        productId: products.id,
        productName: products.name,
        freeMl: oilFree.freeMl,
        usedMl: oilUsed.usedMl,
      })
      .from(oilUsed)
      .innerJoin(oilFree, eq(oilFree.productId, oilUsed.productId))
      .innerJoin(products, eq(products.id, oilUsed.productId))
      .where(eq(products.status, "active"))
      .orderBy(asc(sql`${oilFree.freeMl}::numeric / ${oilUsed.usedMl}`), asc(products.name), asc(products.id))
      .limit(OIL_ROWS),
  ]);

  return {
    from,
    to,
    sales,
    returned,
    oilUsedMl: Number(oilTotal?.usedMl ?? 0),
    unpaid: {
      count: Number(unpaid?.count ?? 0),
      amountCents: Number(unpaid?.amountCents ?? 0),
    },
    topPerfumes,
    shopPayments: shopPayments.map((row) => ({
      ...row,
      amountCents: Number(row.amountCents),
    })),
    oilRunningOut: oilRows.map((row) => ({
      ...row,
      daysLeft: oilDaysLeft(row.freeMl, row.usedMl, days),
    })),
  };
}
