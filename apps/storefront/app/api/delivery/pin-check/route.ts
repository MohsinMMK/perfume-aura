import { NextRequest, NextResponse } from "next/server";
import { db } from "@perfume-aura/db";
import { isTrustedStorefrontMutation } from "@/lib/customer-request-security";
import {
  findServiceablePin,
  isPinCheckAvailable,
  pinCheckResponse,
} from "@/lib/delivery-serviceability";
import { readBoundedJson } from "@/lib/bounded-body";

const noStore = { "Cache-Control": "no-store" } as const;

/**
 * Public delivery-area check (COM-ADR-035). Answers only whether a PIN code is
 * deliverable and its business-day range; an unknown, inactive or
 * out-of-state PIN gets the same "no". Closed (404, no database read) until
 * the catalog is public and checkout is approved.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isPinCheckAvailable()) {
    return NextResponse.json({ error: "Not found." }, { status: 404, headers: noStore });
  }
  if (!isTrustedStorefrontMutation(request.headers)) {
    return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  const body: unknown = await readBoundedJson(request);
  const postalCode = typeof body === "object" && body !== null && "postalCode" in body ? body.postalCode : null;
  if (typeof postalCode !== "string" || !/^[0-9]{6}$/.test(postalCode)) {
    return NextResponse.json({ error: "Enter a 6-digit PIN code." }, { status: 400, headers: noStore });
  }
  try {
    const pin = await findServiceablePin(db, postalCode);
    return NextResponse.json(pinCheckResponse(pin), { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Delivery could not be checked. Try again." }, { status: 503, headers: noStore });
  }
}
