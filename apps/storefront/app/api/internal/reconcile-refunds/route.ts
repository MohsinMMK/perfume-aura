import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import { startMaintenanceBudget } from "@/lib/maintenance-budget";
import { reconcilePendingRefunds, sendUnsentRefunds } from "@/lib/refund-reconciliation";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const isOutOfTime = startMaintenanceBudget();
    const unsent = await sendUnsentRefunds({ isOutOfTime });
    const result = { ...await reconcilePendingRefunds({ isOutOfTime }), unsent };
    if (result.failed > 0 || result.mismatched > 0 || unsent.unknown > 0 || unsent.deferred > 0) {
      return NextResponse.json(
        { status: "degraded", ...result },
        { status: 503 },
      );
    }
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[refund reconciliation] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Refund reconciliation failed" }, { status: 500 });
  }
}
