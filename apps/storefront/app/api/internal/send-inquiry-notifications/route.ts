import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMaintenanceRequest } from "@/lib/maintenance-authorization";
import { drainInquiryNotificationOutbox } from "@/lib/inquiry-notification-outbox";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedMaintenanceRequest(request.headers)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await drainInquiryNotificationOutbox();
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[inquiry notification outbox] maintenance job failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Inquiry notification delivery failed" }, { status: 500 });
  }
}
