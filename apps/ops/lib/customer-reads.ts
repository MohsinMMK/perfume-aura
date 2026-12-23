/**
 * Customer reads. A plain module, not "use server": its functions take what
 * the viewer may see, so only the checks in `customers.ts` may reach it.
 */
import {
  and,
  commerceOrders,
  count,
  customers,
  db,
  desc,
  eq,
  ilike,
  inArray,
  invoiceLines,
  invoices,
  or,
  payments,
  products,
  productVariants,
  shipments,
  sql,
  type CustomerPhoneMatch,
  type SQL,
} from "@perfume-aura/db";
import { containsPattern, normalizeSearch } from "./invoice-filters";
import { normalizeWhatsAppRecipient } from "./invoice-sharing";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "./pagination";
import { sortOrder } from "./sort-order";
import type { Sort } from "./table-sort";
import type { ActionResult } from "./action-result";

export type CustomerListItem = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  status: "active" | "archived";
  createdAt: Date;
};

export type CustomerListRow = CustomerListItem & {
  /** Invoices sent, paid or not; drafts and cancelled ones do not count. */
  invoiceCount: number;
  lastBoughtAt: Date | null;
  /** Null for people who may not see money totals. */
  owedCents: number | null;
};

/** Saving a new customer can stop to ask about people who have the number. */
export type NewCustomerResult<T> = ActionResult<T> & {
  phoneMatches?: CustomerPhoneMatch[];
};

export type CustomerOverview = {
  invoiceCount: number;
  lastPurchaseAt: Date | null;
  /** The three totals are null for people who may not see money totals. */
  lifetimeValueCents: number | null;
  amountPaidCents: number | null;
  openBalanceCents: number | null;
  favoriteProducts: Array<{ description: string; quantity: number }>;
};

/** What a possible match may show: no amounts and no payment state. */
export type PossibleWebsiteOrder = {
  orderNumber: string;
  placedAt: Date;
  status: (typeof commerceOrders.$inferSelect)["status"];
  shipmentStatus: (typeof shipments.$inferSelect)["status"] | null;
};

const isSale = sql`${invoices.status} in ('issued', 'paid')`;
const owedCents = sql<number>`coalesce(sum(${invoices.totalCents} - ${invoices.amountPaidCents}) filter (where ${invoices.status} = 'issued'), 0)::bigint`.mapWith(Number);
const lastIssuedAt = sql<Date | null>`max(${invoices.issuedAt})`.mapWith(invoices.issuedAt);
const hidden = sql<null>`null::bigint`;

export async function readCustomers(input: {
  search?: string;
  status?: "active" | "archived" | "all";
  sort?: Sort<"customers">;
  page?: number;
  pageSize?: number;
  canSeeMoney: boolean;
}): Promise<PaginatedResult<CustomerListRow>> {
  const search = normalizeSearch(input.search);
  const status = input.status ?? "active";
  const page = parsePage(input.page);
  const pageSize = normalizePageSize(input.pageSize);
  const pattern = containsPattern(search);
  const where = and(
    status === "all" ? undefined : eq(customers.status, status),
    search
      ? or(
          ilike(customers.name, pattern),
          ilike(customers.email, pattern),
          ilike(customers.phone, pattern),
          ilike(customers.city, pattern),
        )
      : undefined,
  );

  // One figure per customer, worked out only when the list is ordered by it.
  const ofSales = (figure: SQL) =>
    sql`(select ${figure} from ${invoices} where ${invoices.customerId} = ${customers.id} and ${isSale})`;
  // The order alone would give away who owes the most.
  const isHiddenOrder = !input.canSeeMoney && input.sort?.endsWith("owed");

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: customers.id,
        name: customers.name,
        email: customers.email,
        phone: customers.phone,
        city: customers.city,
        status: customers.status,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .where(where)
      .orderBy(
        ...sortOrder(isHiddenOrder ? undefined : input.sort, {
          name: customers.name,
          city: customers.city,
          last: ofSales(sql`max(${invoices.issuedAt})`),
          invoices: ofSales(sql`count(*)`),
          owed: ofSales(owedCents),
        }),
        desc(customers.createdAt),
        desc(customers.id),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(customers.id) }).from(customers).where(where),
  ]);

  const bought = rows.length
    ? await db
        .select({
          customerId: invoices.customerId,
          invoiceCount: count(invoices.id),
          lastBoughtAt: lastIssuedAt,
          owedCents: input.canSeeMoney ? owedCents : hidden,
        })
        .from(invoices)
        .where(and(isSale, inArray(invoices.customerId, rows.map((row) => row.id))))
        .groupBy(invoices.customerId)
    : [];
  const boughtById = new Map(bought.map((row) => [row.customerId, row]));

  return paginatedResult(
    rows.map((row) => {
      const sales = boughtById.get(row.id);
      return {
        ...row,
        invoiceCount: sales?.invoiceCount ?? 0,
        lastBoughtAt: sales?.lastBoughtAt ?? null,
        owedCents: input.canSeeMoney ? (sales?.owedCents ?? 0) : null,
      };
    }),
    Number(totals?.total ?? 0),
    page,
    pageSize,
  );
}

/** One perfume and size, however older invoices wrote it; typed items keep their words. */
const boughtItem = sql<string>`coalesce(${products.name} || ' · ' || ${productVariants.sizeMl} || ' ml', ${invoiceLines.description})`;

export async function readCustomerOverview(
  customerId: string,
  { canSeeMoney }: { canSeeMoney: boolean },
): Promise<CustomerOverview> {
  const [[summary], productRows, [paid]] = await Promise.all([
    db
      .select({
        invoiceCount: count(invoices.id),
        lastPurchaseAt: lastIssuedAt,
        lifetimeValueCents: canSeeMoney
          ? sql<number>`coalesce(sum(${invoices.totalCents}), 0)::bigint`.mapWith(Number)
          : hidden,
        openBalanceCents: canSeeMoney ? owedCents : hidden,
      })
      .from(invoices)
      .where(and(eq(invoices.customerId, customerId), isSale)),
    db
      .select({
        description: boughtItem,
        quantity: sql<number>`sum(${invoiceLines.quantity})::int`,
      })
      .from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .leftJoin(productVariants, eq(productVariants.id, invoiceLines.variantId))
      .leftJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(invoices.customerId, customerId), isSale))
      .groupBy(boughtItem)
      .orderBy(desc(sql`sum(${invoiceLines.quantity})`), boughtItem)
      .limit(5),
    canSeeMoney
      ? db
          .select({
            totalCents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint`.mapWith(Number),
          })
          .from(payments)
          .where(eq(payments.customerId, customerId))
      : Promise.resolve([]),
  ]);
  return {
    invoiceCount: summary?.invoiceCount ?? 0,
    lastPurchaseAt: summary?.lastPurchaseAt ?? null,
    lifetimeValueCents: canSeeMoney ? (summary?.lifetimeValueCents ?? 0) : null,
    amountPaidCents: canSeeMoney ? (paid?.totalCents ?? 0) : null,
    openBalanceCents: canSeeMoney ? (summary?.openBalanceCents ?? 0) : null,
    favoriteProducts: productRows,
  };
}

const MAX_POSSIBLE_ORDERS = 10;

/**
 * Newest website orders placed with this customer's exact email or phone. A
 * shared phone or a typing mistake can match, so callers must say "possible".
 * Orders from a signed-in shopper may hold no email; those match by phone only,
 * because the website's account tables are never read here.
 */
export async function readPossibleWebsiteOrders(
  customerId: string,
): Promise<PossibleWebsiteOrder[]> {
  const [customer] = await db
    .select({ email: customers.email, phone: customers.phone })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  const email = customer?.email?.trim().toLowerCase() ?? "";
  const phone = normalizeWhatsAppRecipient(customer?.phone ?? "");
  if (!email && !phone) return [];

  return db
    .select({
      orderNumber: commerceOrders.orderNumber,
      placedAt: commerceOrders.placedAt,
      status: commerceOrders.status,
      shipmentStatus: shipments.status,
    })
    .from(commerceOrders)
    .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
    .where(
      or(
        email ? sql`lower(btrim(${commerceOrders.guestEmail})) = ${email}` : undefined,
        // The website stores every phone as +91 and ten digits.
        phone
          ? sql`${commerceOrders.shippingAddressSnapshot}->>'phone' = ${`+${phone}`}`
          : undefined,
      ),
    )
    .orderBy(desc(commerceOrders.placedAt), desc(commerceOrders.id))
    .limit(MAX_POSSIBLE_ORDERS);
}
