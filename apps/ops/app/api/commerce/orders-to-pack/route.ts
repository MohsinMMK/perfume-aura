import { auth } from "@/lib/auth";
import { readOrdersToPackCount } from "@/lib/commerce-order-list";
import { ordersToPackResponse } from "@/lib/orders-to-pack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return ordersToPackResponse({
    // An open tab polls this, so reading the session must not extend it.
    readSession: () => auth.api.getSession({
      headers: request.headers,
      query: { disableRefresh: true },
    }),
    readCount: readOrdersToPackCount,
  });
}
