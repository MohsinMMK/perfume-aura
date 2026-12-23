import { sql } from "drizzle-orm";
import { db } from "./client";

export type SalesPeriod = Readonly<{ from: Date; to: Date }>;

export type BottlesByChannel = {
  shop: number;
  website: number;
  total: number;
};

export type ChannelSales = {
  orders: number;
  bottles: number;
  /** What the goods sold for. Website delivery is not in it. */
  salesCents: number;
  deliveryCents: number;
  refundedCents: number;
  /** Sales plus delivery, less refunds. */
  netCents: number;
};

export type SalesByChannel = {
  shop: ChannelSales;
  website: ChannelSales;
  total: ChannelSales;
};

/**
 * Bottles that left finished stock, by the document that took them: website
 * orders, and everything else as shop. Returned bottles are not taken off.
 */
export async function getBottlesByChannel({ from, to }: SalesPeriod): Promise<BottlesByChannel> {
  const result = await db.execute<{ website: number; total: number }>(sql`
    select
      coalesce(sum(-quantity_delta) filter (where ref_type = 'commerce_order'), 0)::int as website,
      coalesce(sum(-quantity_delta), 0)::int as total
    from stock_movements
    where type = 'sale' and created_at >= ${from} and created_at < ${to}
  `);
  const website = Number(result.rows[0]?.website ?? 0);
  const total = Number(result.rows[0]?.total ?? 0);
  return { shop: total - website, website, total };
}

/**
 * The one source for sales by channel; Home, Reports and Profit all read it.
 *
 * Shop is every issued or paid invoice, dated when issued. Website is every
 * order with a succeeded payment and no invoice, dated by its first succeeded
 * payment, so an order counts once however many attempts it took, and an order
 * linked to an invoice counts through that invoice only.
 *
 * A refund can give back delivery as well as goods and is stored as one
 * amount, so it is taken from sales plus delivery: an order refunded in full
 * nets to zero. A refund lands on the row that holds its sale, in the period
 * the money went back, even when the sale was in an earlier one. Giving back a
 * second payment for the same order also lowers net, though only the first
 * payment was counted: nothing stored tells the two refunds apart.
 */
export async function getSalesByChannel(period: SalesPeriod): Promise<SalesByChannel> {
  const { from, to } = period;
  const [bottles, money] = await Promise.all([
    getBottlesByChannel(period),
    db.execute<Record<
      | "shop_orders" | "shop_sales" | "shop_refunded"
      | "website_orders" | "website_sales" | "website_delivery" | "website_refunded",
      string
    >>(sql`
      with shop as (
        select count(*) as orders, coalesce(sum(total_cents), 0) as sales
        from invoices
        where status in ('issued', 'paid') and issued_at >= ${from} and issued_at < ${to}
      ), paid_order as (
        select order_id
        from payment_attempts
        where status = 'succeeded'
        group by order_id
        having min(verified_at) >= ${from} and min(verified_at) < ${to}
      ), website as (
        select
          count(*) as orders,
          coalesce(sum(placed.total_amount_minor - placed.shipping_amount_minor), 0) as sales,
          coalesce(sum(placed.shipping_amount_minor), 0) as delivery
        from paid_order
        inner join commerce_orders as placed on placed.id = paid_order.order_id
        where placed.invoice_id is null
      ), refunded as (
        select
          coalesce(sum(refund.amount_minor) filter (where placed.invoice_id is not null), 0) as shop,
          coalesce(sum(refund.amount_minor) filter (where placed.invoice_id is null), 0) as website
        from commerce_refunds as refund
        inner join payment_attempts as attempt on attempt.id = refund.payment_attempt_id
        inner join commerce_orders as placed on placed.id = attempt.order_id
        where refund.status = 'succeeded'
          and refund.processed_at >= ${from} and refund.processed_at < ${to}
      )
      select
        shop.orders as shop_orders, shop.sales as shop_sales, refunded.shop as shop_refunded,
        website.orders as website_orders, website.sales as website_sales,
        website.delivery as website_delivery, refunded.website as website_refunded
      from shop, website, refunded
    `),
  ]);
  const row = money.rows[0];
  if (!row) throw new Error("Sales totals could not be read");

  const shop = channel({
    orders: Number(row.shop_orders),
    bottles: bottles.shop,
    salesCents: Number(row.shop_sales),
    deliveryCents: 0,
    refundedCents: Number(row.shop_refunded),
  });
  const website = channel({
    orders: Number(row.website_orders),
    bottles: bottles.website,
    salesCents: Number(row.website_sales),
    deliveryCents: Number(row.website_delivery),
    refundedCents: Number(row.website_refunded),
  });
  return {
    shop,
    website,
    total: channel({
      orders: shop.orders + website.orders,
      bottles: bottles.total,
      salesCents: shop.salesCents + website.salesCents,
      deliveryCents: website.deliveryCents,
      refundedCents: shop.refundedCents + website.refundedCents,
    }),
  };
}

function channel(figures: Omit<ChannelSales, "netCents">): ChannelSales {
  return {
    ...figures,
    netCents: figures.salesCents + figures.deliveryCents - figures.refundedCents,
  };
}
