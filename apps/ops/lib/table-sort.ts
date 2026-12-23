/**
 * The order of a list, kept in the address as `sort=total` or, from the
 * highest down, `sort=-total`. Only the columns named here can be asked for.
 */
const SORT_KEYS = {
  perfumes: ["name", "oil", "ready"],
  bottles: ["name", "size", "stock", "sold"],
  oil: ["name", "left", "used"],
  customers: ["name", "city", "last", "invoices", "owed"],
  websiteBuyers: ["name", "last", "orders"],
  invoices: ["number", "customer", "date", "total", "paid", "left"],
  unpaid: ["customer", "due", "total", "left"],
  payments: ["date", "customer", "amount"],
  orders: ["date", "customer", "total"],
} as const;

export type SortList = keyof typeof SORT_KEYS;
export type SortKey<L extends SortList> = (typeof SORT_KEYS)[L][number];
export type Sort<L extends SortList> = SortKey<L> | `-${SortKey<L>}`;

/** The asked order when the list has it, otherwise the list's own order. */
export function parseSort<L extends SortList>(list: L, raw: unknown): Sort<L> | undefined {
  if (typeof raw !== "string") return undefined;
  const keys: readonly string[] = SORT_KEYS[list];
  return keys.includes(raw.replace(/^-/, "")) ? (raw as Sort<L>) : undefined;
}

export type SortDirection = "ascending" | "descending";

/** How a list is ordered by this column now, if it is. */
export function sortDirection(sort: string | undefined, key: string): SortDirection | undefined {
  if (sort === key) return "ascending";
  return sort === `-${key}` ? "descending" : undefined;
}

/** What pressing a column asks for: its first order, then the other way round. */
export function nextSort(
  sort: string | undefined,
  key: string,
  first: SortDirection = "ascending",
): string {
  const now = sortDirection(sort, key);
  const isUp = now ? now === "descending" : first === "ascending";
  return isUp ? key : `-${key}`;
}
