import { after } from "next/server";
import { auth } from "@/lib/auth";
import { refreshParcelsOnTheWay } from "@/lib/commerce-booking";
import { readOrdersToPackCount } from "@/lib/commerce-order-list";
import { ordersToPackResponse } from "@/lib/orders-to-pack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const response = await ordersToPackResponse({
    // An open tab polls this, so reading the session must not extend it.
    readSession: () => auth.api.getSession({
      headers: request.headers,
      query: { disableRefresh: true },
    }),
    readCount: readOrdersToPackCount,
  });
  // Ops has no scheduler; an open tab is its clock. The sweep limits itself.
  if (response.ok) {
    after(() => refreshParcelsOnTheWay().catch((error: unknown) => {
      console.error("[Parcel tracking] sweep failed", { name: error instanceof Error ? error.name : "UnknownError" });
    }));
  }
  return response;
}
