/**
 * People who paid for an order on the website, for the Customers page. A plain
 * module, not "use server": only the checks in `customers.ts` may reach it.
 *
 * Buyers come from the orders alone, because the website's account tables are
 * never read here. A signed-in shopper is one buyer whatever address they use;
 * a guest is one buyer per email.
 */
import { commerceOrders, db, sql } from "@perfume-aura/db";
import { cleanSearch, likePattern } from "./commerce-search";
import {
  DEFAULT_PAGE_SIZE,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "./pagination";
import { sortOrder } from "./sort-order";
import type { Sort } from "./table-sort";

export type WebsiteBuyerRow = {
  /** The newest paid order; its name, phone and city are the ones shown. */
  orderNumber: string;
  name: string | null;
  phone: string | null;
  city: string | null;
  orderCount: number;
  lastOrderedAt: Date;
};

const address = commerceOrders.shippingAddressSnapshot;
const newestFirst = sql`order by ${commerceOrders.placedAt} desc, ${commerceOrders.id} desc`;
const buyer = sql`coalesce(${commerceOrders.customerUserId}, lower(btrim(${commerceOrders.guestEmail})))`;

/** Money arrived, also when some or all of it was sent back later. */
const isPaid = sql`${commerceOrders.paymentState} in ('paid', 'partially_refunded', 'refunded')`;

/** The words may be on an older order, so they pick the buyer, not the order. */
function searchCondition(value: string | undefined) {
  const pattern = likePattern(value);
  if (!pattern) return undefined;
  const digits = cleanSearch(value).replace(/\D/g, "");
  return sql`bool_or(
    ${address}->>'recipientName' ilike ${pattern}
    or ${address}->>'city' ilike ${pattern}
    or ${commerceOrders.guestEmail} ilike ${pattern}
    ${digits.length >= 4 ? sql`or ${address}->>'phone' like ${`%${digits}%`}` : sql``}
  )`;
}

export async function readWebsiteBuyers(input: {
  search?: string;
  sort?: Sort<"websiteBuyers">;
  page?: number;
}): Promise<PaginatedResult<WebsiteBuyerRow>> {
  const page = parsePage(input.page);
  const latest = (field: string) =>
    sql<string | null>`nullif(btrim((array_agg(${address}->>${sql.raw(`'${field}'`)} ${newestFirst}))[1]), '')`;
  const buyers = db
    .select({
      orderNumber: sql<string>`(array_agg(${commerceOrders.orderNumber} ${newestFirst}))[1]`.as("order_number"),
      name: latest("recipientName").as("name"),
      phone: latest("phone").as("phone"),
      city: latest("city").as("city"),
      orderCount: sql<number>`count(*)::int`.as("order_count"),
      lastOrderedAt: sql<Date>`max(${commerceOrders.placedAt})`
        .mapWith(commerceOrders.placedAt)
        .as("last_ordered_at"),
    })
    .from(commerceOrders)
    .where(isPaid)
    .groupBy(buyer)
    .having(searchCondition(input.search) ?? sql`true`)
    .as("buyers");

  const [rows, [totals]] = await Promise.all([
    db
      .select()
      .from(buyers)
      .orderBy(
        ...sortOrder(input.sort, {
          name: buyers.name,
          last: buyers.lastOrderedAt,
          orders: buyers.orderCount,
        }),
        sql`${buyers.lastOrderedAt} desc`,
        sql`${buyers.orderNumber} desc`,
      )
      .limit(DEFAULT_PAGE_SIZE)
      .offset(pageOffset(page, DEFAULT_PAGE_SIZE)),
    db.select({ total: sql<number>`count(*)::int` }).from(buyers),
  ]);
  return paginatedResult(rows, Number(totals?.total ?? 0), page, DEFAULT_PAGE_SIZE);
}
