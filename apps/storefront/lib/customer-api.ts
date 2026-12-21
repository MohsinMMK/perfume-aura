import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { createCustomerAuth } from "./customer-auth";
import { isCustomerAuthEnabled } from "./customer-auth-policy";
import { isTrustedStorefrontMutation } from "./customer-request-security";

const noStore = { "Cache-Control": "no-store" } as const;

export function customerJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: noStore });
}

/**
 * The checks every signed-in address request passes before it reads or writes
 * anything: accounts open, same-origin, verified session.
 */
export async function verifiedCustomer(
  request: NextRequest,
): Promise<Readonly<{ userId: string }> | NextResponse> {
  if (!isCustomerAuthEnabled()) return customerJson({ error: "Not found" }, 404);
  if (!isTrustedStorefrontMutation(request.headers)) {
    return customerJson({ error: "Request origin is not allowed." }, 403);
  }
  const session = await createCustomerAuth().api.getSession({ headers: request.headers });
  if (!session?.user?.emailVerified) return customerJson({ error: "Sign in again to continue." }, 401);
  return { userId: session.user.id };
}

/** Turns a failed address change into an answer; only the error name is logged. */
export function addressFailure(error: unknown, action: string): NextResponse {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return customerJson({ error: issue?.message ?? "Check the address details.", field: issue?.path[0] }, 400);
  }
  console.error(`[customer addresses] ${action} failed`, {
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return customerJson({ error: "The address could not be changed. Try again." }, 500);
}
