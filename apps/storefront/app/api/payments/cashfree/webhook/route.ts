import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/bounded-body";
import { processCashfreeWebhook } from "@/lib/cashfree-webhook";
import {
  type CashfreeWebhookMetadata,
  isCashfreeOrderEvent,
  parseCashfreeWebhookMetadata,
  resolveCashfreeConfiguration,
  verifyCashfreeWebhookSignature,
} from "@/lib/cashfree";

export async function POST(request: Request): Promise<NextResponse> {
  const rawBody = await readBoundedText(request, 256 * 1024);
  if (rawBody === null) return NextResponse.json({ error: "Invalid webhook body" }, { status: 413 });
  const signature = request.headers.get("x-webhook-signature") ?? "";
  const timestamp = request.headers.get("x-webhook-timestamp") ?? "";
  let clientSecret: string;
  try {
    clientSecret = resolveCashfreeConfiguration().clientSecret;
  } catch {
    return NextResponse.json({ error: "Payment provider unavailable" }, { status: 503 });
  }
  if (
    !verifyCashfreeWebhookSignature({
      rawBody,
      signature,
      timestamp,
      secret: clientSecret,
    })
  ) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }
  let metadata: CashfreeWebhookMetadata;
  try {
    // Acknowledged, or Cashfree keeps retrying and then turns the webhook off.
    if (!isCashfreeOrderEvent(JSON.parse(rawBody))) {
      return NextResponse.json({ received: true, duplicate: false });
    }
    metadata = parseCashfreeWebhookMetadata({
      idempotencyKey: request.headers.get("x-idempotency-key"),
      rawBody,
      version: request.headers.get("x-webhook-version") ?? "",
    });
  } catch {
    return NextResponse.json({ error: "Invalid webhook metadata" }, { status: 400 });
  }
  try {
    const result = await processCashfreeWebhook(rawBody, metadata);
    return NextResponse.json({ received: true, duplicate: result.duplicate });
  } catch (error: unknown) {
    console.error("Cashfree webhook processing failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
