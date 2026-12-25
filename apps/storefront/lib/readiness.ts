import { db, sql } from "@perfume-aura/db";
import { healthResponse } from "./health";

// Apart from ./health so the version check never loads the database client.
export async function readinessResponse(
  probe: () => Promise<unknown> = () => db.execute(sql`select 1`),
): Promise<Response> {
  try {
    await probe();
    return healthResponse(200, { status: "ready" });
  } catch {
    // Never inspect or log the error: its fields can hold connection details.
    console.error("[storefront/health/ready] database probe failed");
    return healthResponse(503, { status: "unavailable" });
  }
}
