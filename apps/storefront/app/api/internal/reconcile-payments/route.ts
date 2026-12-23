import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import { startMaintenanceBudget } from "@/lib/maintenance-budget";
import { reconcileClosedPayments, reconcilePendingPayments } from "@/lib/payment-reconciliation";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const isOutOfTime = startMaintenanceBudget();
    const result = await reconcilePendingPayments({ isOutOfTime });
    const late = await reconcileClosedPayments({ isOutOfTime });
    if (result.failed > 0 || result.mismatched > 0 || late.failed > 0) {
      return NextResponse.json(
        { status: "degraded", ...result, late },
        { status: 503 },
      );
    }
    return NextResponse.json({ status: "ok", ...result, late });
  } catch (error) {
    console.error("[payment reconciliation] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Payment reconciliation failed" }, { status: 500 });
  }
}
