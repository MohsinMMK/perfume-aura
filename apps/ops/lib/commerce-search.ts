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
