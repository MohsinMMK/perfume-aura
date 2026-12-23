import { sql, type SQL, type SQLWrapper } from "@perfume-aura/db";

/**
 * The first `ORDER BY` terms for the chosen column. Empty values go last either
 * way; callers add their usual order after it, so pages never overlap.
 */
export function sortOrder<K extends string>(
  sort: NoInfer<K | `-${K}`> | undefined,
  columns: Readonly<Record<K, SQLWrapper>>,
): SQL[] {
  if (!sort) return [];
  const isDown = sort.startsWith("-");
  const column = columns[sort.replace(/^-/, "") as K];
  return [isDown ? sql`${column} desc nulls last` : sql`${column} asc nulls last`];
}
