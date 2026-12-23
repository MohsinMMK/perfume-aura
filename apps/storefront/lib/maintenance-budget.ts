/**
 * How long one maintenance job may keep starting new work. When Cashfree is
 * slow, the rest waits for the next run instead of the job being cut off.
 */
const maintenanceBudgetMs = 45_000;

/** Returns a check that turns true once the time for this run is used up. */
export function startMaintenanceBudget(budgetMs = maintenanceBudgetMs): () => boolean {
  const startedAt = performance.now();
  return () => performance.now() - startedAt >= budgetMs;
}
