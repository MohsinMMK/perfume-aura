import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { resolveRuntimeDatabaseTlsOptions } from "./database-tls";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  // Lazy fail at first use would be softer, but stock paths must not silently
  // run without a DB. Callers in build-time import graphs should guard env.
  console.warn(
    "[@perfume-aura/db] DATABASE_URL is not set; db client will fail on query",
  );
}

/**
 * node-postgres Pool — required for interactive transactions + SELECT FOR UPDATE.
 * Do not use neon-http for stock writes.
 */
export const pool = new Pool({
  connectionString: connectionString ?? "postgresql://invalid",
  max: 10,
  // Without this a request waits forever while the database is unreachable.
  connectionTimeoutMillis: 5_000,
  ...resolveRuntimeDatabaseTlsOptions(
    connectionString ?? "postgresql://invalid",
  ),
});

// An idle connection the database closes is replaced on the next query. With no
// listener, Node treats it as an uncaught error.
pool.on("error", (error) => {
  console.error("[@perfume-aura/db] idle connection lost", { name: error.name });
});

export const db = drizzle(pool, { schema });

export type Database = typeof db;
