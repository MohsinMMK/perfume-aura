/**
 * Reads behind Home. A plain module, not "use server": it is told whether the
 * viewer may see money, so only `home.ts` may reach it.
 */
import {
  and,
  businessDateAt,
  businessPeriodBounds,
  count,
  db,
  eq,
  getBottlesByChannel,
  getSalesByChannel,
  invoices,
  sql,
  type BottlesByChannel,
} from "@perfume-aura/db";

export type HomeToday = {
  bottles: BottlesByChannel;
  /** Null for people who may not see money. */
  sales: { shopCents: number; websiteCents: number; totalCents: number } | null;
};

/** Sales since midnight. Without money access no amount is read at all. */
export async function readHomeToday(
  { canViewMoney }: Readonly<{ canViewMoney: boolean }>,
  now = new Date(),
): Promise<HomeToday> {
  const today = businessPeriodBounds(1, now);
  if (!canViewMoney) {
    return { bottles: await getBottlesByChannel(today), sales: null };
  }
  const { shop, website, total } = await getSalesByChannel(today);
  return {
    bottles: { shop: shop.bottles, website: website.bottles, total: total.bottles },
    sales: {
      shopCents: shop.salesCents,
      websiteCents: website.salesCents,
      totalCents: total.salesCents,
    },
  };
}

/**
 * Invoices still unpaid after the day they were due. Ops does not ask for a due
 * date yet, so an invoice without one is due the day it was issued: today's
 * sales are not chased until tomorrow.
 */
export async function readPastDueInvoiceCount(now = new Date()): Promise<number> {
  const [row] = await db
    .select({ total: count(invoices.id) })
    .from(invoices)
    .where(
      and(
        eq(invoices.status, "issued"),
        sql`coalesce(${invoices.dueDate}, ${invoices.issueDate}) < ${businessDateAt(now)}::date`,
      ),
    );
  return Number(row?.total ?? 0);
}
