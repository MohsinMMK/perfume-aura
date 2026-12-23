import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import { startMaintenanceBudget } from "@/lib/maintenance-budget";
import { drainOrderEmailOutbox } from "@/lib/order-email-outbox";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await drainOrderEmailOutbox({ isOutOfTime: startMaintenanceBudget() });
    if (result.failed > 0) return NextResponse.json({ status: "degraded", ...result }, { status: 503 });
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[order email outbox] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Order email delivery failed" }, { status: 500 });
  }
}
