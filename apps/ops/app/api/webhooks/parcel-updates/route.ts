import { receiveParcelUpdate } from "@/lib/commerce-booking";
import { isShippingWebhookToken, shiprocketConfig } from "@/lib/shiprocket";

export const dynamic = "force-dynamic";

const MAXIMUM_BODY_BYTES = 256 * 1024;

function reply(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Courier updates from Shiprocket. Its rules forbid the provider's name in the
 * address and expect 200. Absent (404) until Shiprocket is configured.
 */
export async function POST(request: Request) {
  const config = shiprocketConfig();
  if (!config) return reply(404);
  if (!isShippingWebhookToken(request.headers.get("x-api-key"), config)) return reply(401);
  if (Number(request.headers.get("content-length") ?? 0) > MAXIMUM_BODY_BYTES) return reply(413);
  const text = await request.text();
  if (Buffer.byteLength(text) > MAXIMUM_BODY_BYTES) return reply(413);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return reply(400);
  }
  try {
    await receiveParcelUpdate(payload);
  } catch (error) {
    // Not saved, so do not claim it was. Staff can also use Refresh tracking.
    console.error("Parcel update was not saved", error instanceof Error ? error.name : "unknown");
    return reply(503);
  }
  return reply(200);
}
