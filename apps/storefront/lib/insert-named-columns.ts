import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

/**
 * An INSERT that names only the columns given, the same ones in every row.
 * Drizzle's own insert names every column and writes `default` for the rest,
 * which PostgreSQL refuses where the website may set only some columns.
 */
export function insertNamedColumns<Table extends PgTable>(
  table: Table,
  rows: readonly Table["$inferInsert"][],
): SQL {
  const columns = Object.entries(getTableColumns(table)).filter(([name]) => rows[0] && name in rows[0]);
  const list = (parts: SQL[]) => sql.join(parts, sql`, `);
  const names = list(columns.map(([, column]) => sql`${sql.identifier(column.name)}`));
  const values = list(rows.map((row) => {
    const given = row as Record<string, unknown>;
    return sql`(${list(columns.map(([name, column]) => sql`${sql.param(given[name], column)}`))})`;
  }));
  return sql`INSERT INTO ${table} (${names}) VALUES ${values}`;
}
