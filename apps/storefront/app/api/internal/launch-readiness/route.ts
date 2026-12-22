import { NextResponse } from "next/server";
import { loadLaunchReadiness } from "@/lib/launch-readiness";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";

export const dynamic = "force-dynamic";

/** Read-only launch check for whoever holds the maintenance secret. */
export async function GET(request: Request): Promise<NextResponse> {
  const headers = { "Cache-Control": "no-store" };
  if (!isAuthorizedMaintenanceRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  try {
    return NextResponse.json(await loadLaunchReadiness(), { headers });
  } catch (error) {
    console.error("[launch readiness] check failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Launch check failed" }, { status: 500, headers });
  }
}
