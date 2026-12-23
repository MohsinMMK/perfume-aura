import { NextResponse, type NextRequest } from "next/server";
import { db } from "@perfume-aura/db";
import { customerJson, verifiedCustomer } from "@/lib/customer-api";
import {
  deliveryAreaResponse,
  findServiceablePin,
  isPinCheckAvailable,
} from "@/lib/delivery-serviceability";
import { readBoundedJson } from "@/lib/bounded-body";

/**
 * The PIN lookup behind the signed-in address forms. It answers like the
 * public PIN check and adds the district; closed (404) with the same gate.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isPinCheckAvailable()) return customerJson({ error: "Not found." }, 404);
  const customer = await verifiedCustomer(request);
  if (customer instanceof NextResponse) return customer;
  const body: unknown = await readBoundedJson(request);
  const postalCode = typeof body === "object" && body !== null && "postalCode" in body ? body.postalCode : null;
  if (typeof postalCode !== "string" || !/^[0-9]{6}$/.test(postalCode)) {
    return customerJson({ error: "Enter a 6-digit PIN code." }, 400);
  }
  try {
    return customerJson(deliveryAreaResponse(await findServiceablePin(db, postalCode)));
  } catch {
    return customerJson({ error: "Delivery could not be checked. Try again." }, 503);
  }
}
