import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import { reconcilePendingPayments } from "@/lib/payment-reconciliation";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await reconcilePendingPayments();
    if (result.failed > 0 || result.mismatched > 0) {
      return NextResponse.json(
        { status: "degraded", ...result },
        { status: 503 },
      );
    }
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[payment reconciliation] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Payment reconciliation failed" }, { status: 500 });
  }
}
