/** Invoice list rules without a database, shared by pages, reads and tests. */
export const INVOICE_FILTERS = ["all", "unpaid", "paid", "draft", "cancelled"] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

/** Links saved before the words changed still open the right list. */
const oldNames = new Map<string, InvoiceFilter>([
  ["issued", "unpaid"],
  ["void", "cancelled"],
]);

export function parseInvoiceFilter(raw: unknown): InvoiceFilter {
  if (typeof raw !== "string") return "all";
  return INVOICE_FILTERS.find((filter) => filter === raw) ?? oldNames.get(raw) ?? "all";
}

const MAX_SEARCH_LENGTH = 100;

export function normalizeSearch(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, MAX_SEARCH_LENGTH).trim() : "";
}

/** A `LIKE` pattern that finds the text as typed; `%` and `_` are not wildcards. */
export function containsPattern(search: string): string {
  return `%${search.replace(/[%_\\]/g, "\\$&")}%`;
}

const DAY_MS = 86_400_000;

/**
 * Whole calendar days past the due date; 0 on the day itself or before.
 * Both are `yyyy-mm-dd` business dates, so no clock or host timezone counts.
 */
export function daysLate(dueDate: string, today: string): number {
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS;
  return Math.max(0, Math.round(days));
}
