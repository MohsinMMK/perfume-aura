/**
 * Messages, returns and reviews from website customers. A plain module, not
 * "use server": the callers in `commerce.ts` check the capability of each list.
 * A count and the list it opens always share one condition from here.
 */
import {
  commerceInquiries,
  commerceOrderItems,
  commerceOrders,
  commerceReturnItems,
  commerceReturns,
  count,
  db,
  desc,
  eq,
  inArray,
  inquiryNotificationOutbox,
  productVariants,
  reviews,
  sql,
} from "@perfume-aura/db";
import { DEFAULT_PAGE_SIZE, pageOffset, paginatedResult, type PaginatedResult } from "./pagination";

export const MESSAGE_STATUSES = ["new", "in_progress", "resolved", "archived"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
/** A return is open until its money is back or it was refused. */
export const RETURN_FILTERS = ["open", "finished"] as const;
export type ReturnFilter = (typeof RETURN_FILTERS)[number];

export const parseMessageStatus = (value: string | undefined) => MESSAGE_STATUSES.find((status) => status === value);
export const parseReviewStatus = (value: string | undefined) => REVIEW_STATUSES.find((status) => status === value);
export const parseReturnFilter = (value: string | undefined) => RETURN_FILTERS.find((filter) => filter === value);

const returnConditions = {
  open: sql`${commerceReturns.status} IN ('requested', 'approved', 'received')`,
  finished: sql`${commerceReturns.status} IN ('refunded', 'rejected', 'cancelled')`,
} as const;

const messageCondition = (status?: MessageStatus) => (status ? eq(commerceInquiries.status, status) : undefined);
const returnCondition = (filter?: ReturnFilter) => (filter ? returnConditions[filter] : undefined);
const reviewCondition = (status?: ReviewStatus) => (status ? eq(reviews.status, status) : undefined);

export async function readMessageCount(status?: MessageStatus): Promise<number> {
  const [row] = await db.select({ total: count() }).from(commerceInquiries).where(messageCondition(status));
  return Number(row?.total ?? 0);
}

export async function readReturnCount(filter?: ReturnFilter): Promise<number> {
  const [row] = await db.select({ total: count() }).from(commerceReturns).where(returnCondition(filter));
  return Number(row?.total ?? 0);
}

export async function readReviewCount(status?: ReviewStatus): Promise<number> {
  const [row] = await db.select({ total: count() }).from(reviews).where(reviewCondition(status));
  return Number(row?.total ?? 0);
}

function readMessageRows(status: MessageStatus | undefined, page: number) {
  return db.select({
    id: commerceInquiries.id,
    kind: commerceInquiries.kind,
    status: commerceInquiries.status,
    name: commerceInquiries.name,
    email: commerceInquiries.email,
    businessName: commerceInquiries.businessName,
    message: commerceInquiries.message,
    consentVersion: commerceInquiries.consentVersion,
    createdAt: commerceInquiries.createdAt,
    updatedAt: commerceInquiries.updatedAt,
    /** The email that tells the shop about this message. */
    alertStatus: inquiryNotificationOutbox.status,
  }).from(commerceInquiries)
    .leftJoin(inquiryNotificationOutbox, sql`${inquiryNotificationOutbox.inquiryId} = ${commerceInquiries.id}
      AND ${inquiryNotificationOutbox.kind} = 'support_inquiry_received'`)
    .where(messageCondition(status))
    .orderBy(desc(commerceInquiries.createdAt), desc(commerceInquiries.id))
    .limit(DEFAULT_PAGE_SIZE)
    .offset(pageOffset(page, DEFAULT_PAGE_SIZE));
}

export type CustomerMessage = Awaited<ReturnType<typeof readMessageRows>>[number];

export async function readMessages(input: Readonly<{ status?: MessageStatus | undefined; page: number }>): Promise<PaginatedResult<CustomerMessage>> {
  const [rows, total] = await Promise.all([readMessageRows(input.status, input.page), readMessageCount(input.status)]);
  return paginatedResult(rows, total, input.page, DEFAULT_PAGE_SIZE);
}

function readReturnRows(filter: ReturnFilter | undefined, page: number) {
  return db.select({
    id: commerceReturns.id,
    orderNumber: commerceOrders.orderNumber,
    status: commerceReturns.status,
    reason: commerceReturns.reason,
    customerNotes: commerceReturns.customerNotes,
    resolutionNotes: commerceReturns.resolutionNotes,
    requestedAt: commerceReturns.requestedAt,
  }).from(commerceReturns)
    .innerJoin(commerceOrders, eq(commerceOrders.id, commerceReturns.orderId))
    .where(returnCondition(filter))
    .orderBy(desc(commerceReturns.requestedAt), desc(commerceReturns.id))
    .limit(DEFAULT_PAGE_SIZE)
    .offset(pageOffset(page, DEFAULT_PAGE_SIZE));
}

/** The bottles of every return on the page, in one query. */
function readReturnItems(returnIds: readonly string[]) {
  return db.select({
    returnId: commerceReturnItems.returnId,
    orderItemId: commerceReturnItems.orderItemId,
    productName: commerceOrderItems.productNameSnapshot,
    sizeMl: commerceOrderItems.sizeMlSnapshot,
    quantity: commerceReturnItems.quantity,
  }).from(commerceReturnItems)
    .innerJoin(commerceOrderItems, eq(commerceOrderItems.id, commerceReturnItems.orderItemId))
    .where(inArray(commerceReturnItems.returnId, [...returnIds]))
    .orderBy(commerceOrderItems.createdAt, commerceOrderItems.id);
}

export type CustomerReturn = Awaited<ReturnType<typeof readReturnRows>>[number] & {
  items: Awaited<ReturnType<typeof readReturnItems>>;
};

export async function readReturns(input: Readonly<{ filter?: ReturnFilter | undefined; page: number }>): Promise<PaginatedResult<CustomerReturn>> {
  const [rows, total] = await Promise.all([readReturnRows(input.filter, input.page), readReturnCount(input.filter)]);
  const items = rows.length === 0 ? [] : await readReturnItems(rows.map((row) => row.id));
  return paginatedResult(
    rows.map((row) => ({ ...row, items: items.filter((item) => item.returnId === row.id) })),
    total,
    input.page,
    DEFAULT_PAGE_SIZE,
  );
}

function readReviewRows(status: ReviewStatus | undefined, page: number) {
  return db.select({
    id: reviews.id,
    rating: reviews.rating,
    title: reviews.title,
    body: reviews.body,
    status: reviews.status,
    createdAt: reviews.createdAt,
    productId: productVariants.productId,
    productName: commerceOrderItems.productNameSnapshot,
    sizeMl: commerceOrderItems.sizeMlSnapshot,
    orderNumber: commerceOrders.orderNumber,
  }).from(reviews)
    .innerJoin(commerceOrderItems, eq(commerceOrderItems.id, reviews.orderItemId))
    .innerJoin(commerceOrders, eq(commerceOrders.id, commerceOrderItems.orderId))
    .leftJoin(productVariants, eq(productVariants.id, commerceOrderItems.variantId))
    .where(reviewCondition(status))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(DEFAULT_PAGE_SIZE)
    .offset(pageOffset(page, DEFAULT_PAGE_SIZE));
}

export type CustomerReview = Awaited<ReturnType<typeof readReviewRows>>[number];

export async function readReviews(input: Readonly<{ status?: ReviewStatus | undefined; page: number }>): Promise<PaginatedResult<CustomerReview>> {
  const [rows, total] = await Promise.all([readReviewRows(input.status, input.page), readReviewCount(input.status)]);
  return paginatedResult(rows, total, input.page, DEFAULT_PAGE_SIZE);
}
