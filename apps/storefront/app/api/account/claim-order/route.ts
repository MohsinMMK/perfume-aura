import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  commerceOrderEvents,
  commerceOrders,
  db,
  eq,
} from "@perfume-aura/db";
import { createCustomerAuth } from "@/lib/customer-auth";
import { isTrustedStorefrontMutation } from "@/lib/customer-request-security";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { readBoundedJson } from "@/lib/bounded-body";

function digest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isCustomerAuthEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!isTrustedStorefrontMutation(request.headers)) {
    return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  try {
    const session = await createCustomerAuth().api.getSession({ headers: request.headers });
    if (!session?.user || session.user.emailVerified !== true) {
      return NextResponse.json({ error: "A verified customer session is required." }, { status: 401 });
    }
    const body = await readBoundedJson(request) as { orderToken?: unknown } | null;
    const orderToken = typeof body?.orderToken === "string" ? body.orderToken.trim() : "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(orderToken)) {
      return NextResponse.json({ error: "Order link is invalid." }, { status: 400 });
    }
    await db.transaction(async (transaction) => {
      const [order] = await transaction
        .select({ id: commerceOrders.id, guestEmail: commerceOrders.guestEmail, customerUserId: commerceOrders.customerUserId })
        .from(commerceOrders)
        .where(eq(commerceOrders.accessTokenDigest, digest(orderToken)))
        .for("update")
        .limit(1);
      if (!order || order.guestEmail?.toLowerCase() !== session.user.email.toLowerCase()) {
        throw new Error("Order is not eligible for this account");
      }
      if (order.customerUserId && order.customerUserId !== session.user.id) {
        throw new Error("Order is already claimed");
      }
      // The order's own history records the claim. A customer_order_claims row
      // would stop the customer from ever deleting their account.
      await transaction
        .insert(commerceOrderEvents)
        .values({
          orderId: order.id,
          eventType: "order_claimed",
          idempotencyKey: `order-claimed:${order.id}:${session.user.id}`,
          actorId: session.user.id,
        })
        .onConflictDoNothing({ target: commerceOrderEvents.idempotencyKey });
      await transaction
        .update(commerceOrders)
        .set({ customerUserId: session.user.id })
        .where(eq(commerceOrders.id, order.id));
    });
    return NextResponse.json({ claimed: true });
  } catch (error) {
    console.error("[customer order claim] claim failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Order could not be claimed." }, { status: 409 });
  }
}
