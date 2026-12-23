/** Search text typed by staff, made safe for a bounded `ILIKE`. */
export const SEARCH_MAX_LENGTH = 80;

export function cleanSearch(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX_LENGTH).trim();
}

/** `%term%` with %, _ and \ taken literally, or null for an empty search. */
export function likePattern(value: string | undefined): string | null {
  const term = cleanSearch(value);
  return term ? `%${term.replace(/[\\%_]/g, "\\$&")}%` : null;
}

/**
 * Holds the last order search for a few minutes. A search is often a
 * customer's name, phone or email, which must not sit in an address bar,
 * browser history or access log.
 */
export const ORDER_SEARCH_COOKIE = "ops_order_search";
export const ORDER_SEARCH_SECONDS = 10 * 60;
