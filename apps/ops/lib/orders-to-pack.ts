/**
 * The count behind the "orders to pack" alert, which an open Ops tab polls.
 * It carries a number only: no order, customer or payment detail.
 */
import { hasOpsCapability } from "./ops-access";
import { decideOpsAuthorization } from "./session";

type Dependencies<T> = Readonly<{
  readSession: () => Promise<T | null>;
  readCount: () => Promise<number>;
}>;

function respond(body: Readonly<Record<string, unknown>>, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** 401 without a session, 403 without `commerce.view`; both before the count is read. */
export async function ordersToPackResponse<
  T extends { user: { role?: unknown; twoFactorEnabled?: unknown } },
>({ readSession, readCount }: Dependencies<T>): Promise<Response> {
  try {
    const session = await readSession();
    if (!session) return respond({ error: "unauthenticated" }, 401);
    if (
      decideOpsAuthorization(session).kind !== "allow" ||
      !hasOpsCapability(session.user.role, "commerce.view")
    ) {
      return respond({ error: "forbidden" }, 403);
    }
    return respond({ count: await readCount() }, 200);
  } catch (error) {
    console.error("[Orders to pack] count failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return respond({ error: "unavailable" }, 503);
  }
}
