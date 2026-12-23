import { reportOpsHandledError } from "@/lib/observability-log";

/**
 * Run a DB-backed loader; on failure return a friendly error string
 * so pages never crash when DATABASE_URL is missing or Neon is down.
 */
export async function safeDbQuery<T>(
  fn: () => Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: string }> {
  try {
    const data = await fn();
    return { data, error: null };
  } catch (err) {
    reportOpsHandledError(err, "database.query");
    // The cause goes to the error log; people get something they can act on.
    return {
      data: null,
      error: "This page could not load its data. Try again in a minute.",
    };
  }
}
