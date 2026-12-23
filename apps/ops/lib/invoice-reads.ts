/**
 * Invoice list reads. A plain module, not "use server": only the capability
 * checks in `invoices.ts` may reach it.
 */
import {
  and,
  asc,
  BUSINESS_TIMEZONE,
  count,
  customers,
  db,
  desc,
  eq,
  ilike,
  invoiceBalanceCents,
  invoices,
  or,
  sql,
} from "@perfume-aura/db";
import {
  containsPattern,
  daysLate,
  normalizeSearch,
  type InvoiceFilter,
} from "./invoice-filters";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "./pagination";
import { sortOrder } from "./sort-order";
import type { Sort } from "./table-sort";

type InvoiceStatus = "draft" | "issued" | "paid" | "void";

export type InvoiceListItem = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  customerId: string;
  customerName: string;
  totalCents: number;
  amountPaidCents: number;
  balanceCents: number;
  issueDate: string | null;
  createdAt: Date;
};

export type UnpaidInvoiceItem = InvoiceListItem & {
  dueDate: string;
  daysLate: number;
};

export type UnpaidTotals = {
  totalCents: number;
  invoiceCount: number;
  customerCount: number;
};

const statusByFilter: Readonly<Record<Exclude<InvoiceFilter, "all">, InvoiceStatus>> = {
  unpaid: "issued",
  paid: "paid",
  draft: "draft",
  cancelled: "void",
};

const listColumns = {
  id: invoices.id,
  number: invoices.number,
  status: invoices.status,
  customerId: invoices.customerId,
  customerName: customers.name,
  totalCents: invoices.totalCents,
  amountPaidCents: invoices.amountPaidCents,
  issueDate: invoices.issueDate,
  createdAt: invoices.createdAt,
};

function withBalance<T extends { totalCents: number; amountPaidCents: number }>(row: T) {
  return { ...row, balanceCents: invoiceBalanceCents(row.totalCents, row.amountPaidCents) };
}

export async function readInvoices(input: {
  filter?: InvoiceFilter;
  search?: string;
  customerId?: string;
  sort?: Sort<"invoices">;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<InvoiceListItem>> {
  const filter = input.filter ?? "all";
  const search = normalizeSearch(input.search);
  const page = parsePage(input.page);
  const pageSize = normalizePageSize(input.pageSize);
  const where = and(
    filter === "all" ? undefined : eq(invoices.status, statusByFilter[filter]),
    input.customerId ? eq(invoices.customerId, input.customerId) : undefined,
    search
      ? or(
          ilike(invoices.number, containsPattern(search)),
          ilike(customers.name, containsPattern(search)),
          ilike(customers.phone, containsPattern(search)),
        )
      : undefined,
  );

  const [rows, [totals]] = await Promise.all([
    db
      .select(listColumns)
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(where)
      .orderBy(
        ...sortOrder(input.sort, {
          number: invoices.number,
          customer: customers.name,
          date: sql`coalesce(${invoices.issueDate}::timestamp at time zone ${sql.raw(`'${BUSINESS_TIMEZONE}'`)}, ${invoices.createdAt})`,
          total: invoices.totalCents,
          paid: invoices.amountPaidCents,
          left: sql`case when ${invoices.status} in ('issued', 'paid') then ${invoices.totalCents} - ${invoices.amountPaidCents} end`,
        }),
        desc(invoices.createdAt),
        desc(invoices.id),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db
      .select({ total: count(invoices.id) })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(where),
  ]);
  return paginatedResult(rows.map(withBalance), Number(totals?.total ?? 0), page, pageSize);
}

/** An invoice without an agreed due date is due the day it was issued. */
const effectiveDueDate = sql<string>`coalesce(${invoices.dueDate}, ${invoices.issueDate}, (coalesce(${invoices.issuedAt}, ${invoices.createdAt}) at time zone ${sql.raw(`'${BUSINESS_TIMEZONE}'`)})::date)::text`;

const isOwed = and(
  eq(invoices.status, "issued"),
  sql`${invoices.totalCents} > ${invoices.amountPaidCents}`,
);

/** Issued invoices with money left to pay, longest overdue first unless sorted. */
export async function readUnpaidInvoices(input: {
  /** Today's business date, `yyyy-mm-dd`. */
  today: string;
  sort?: Sort<"unpaid">;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<UnpaidInvoiceItem>> {
  const page = parsePage(input.page);
  const pageSize = normalizePageSize(input.pageSize);
  const [rows, [totals]] = await Promise.all([
    db
      .select({ ...listColumns, dueDate: effectiveDueDate })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(isOwed)
      .orderBy(
        ...sortOrder(input.sort, {
          customer: customers.name,
          due: effectiveDueDate,
          total: invoices.totalCents,
          left: sql`(${invoices.totalCents} - ${invoices.amountPaidCents})`,
        }),
        asc(effectiveDueDate),
        asc(invoices.id),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(invoices.id) }).from(invoices).where(isOwed),
  ]);
  return paginatedResult(
    rows.map((row) => ({
      ...withBalance(row),
      daysLate: daysLate(row.dueDate, input.today),
    })),
    Number(totals?.total ?? 0),
    page,
    pageSize,
  );
}

export async function readUnpaidTotals(): Promise<UnpaidTotals> {
  const [row] = await db
    .select({
      totalCents: sql<string>`coalesce(sum(${invoices.totalCents} - ${invoices.amountPaidCents}), 0)::bigint`,
      invoiceCount: count(invoices.id),
      customerCount: sql<number>`count(distinct ${invoices.customerId})::int`,
    })
    .from(invoices)
    .where(isOwed);
  return {
    totalCents: Number(row?.totalCents ?? 0),
    invoiceCount: Number(row?.invoiceCount ?? 0),
    customerCount: Number(row?.customerCount ?? 0),
  };
}
