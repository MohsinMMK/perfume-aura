import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { contentSecurityPolicy } from "@/lib/security-headers";

/**
 * Next.js 16 proxy (formerly middleware). Gives every page its own script
 * nonce, which works because no Ops page is prerendered.
 * Cookie presence gate only — not a security boundary.
 * Always call requireOpsSession() or requireCapability() in pages / Server
 * Actions for real checks.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const sessionCookie = getSessionCookie(request);

  const isProtected =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/products") ||
    pathname.startsWith("/stock") ||
    pathname.startsWith("/customers") ||
    pathname.startsWith("/invoices") ||
    pathname.startsWith("/payments") ||
    pathname.startsWith("/finance") ||
    pathname.startsWith("/reports") ||
    pathname.startsWith("/sales") ||
    pathname.startsWith("/series") ||
    pathname.startsWith("/commerce") ||
    pathname.startsWith("/settings");

  if (isProtected && !sessionCookie) {
    const login = new URL("/login", request.url);
    login.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    );
    return NextResponse.redirect(login);
  }

  // Next.js reads the nonce from the request header and puts it on its scripts.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(process.env.NODE_ENV === "development", nonce);
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  // Every page; not the API, build files or files with an extension.
  matcher: ["/((?!api/|_next/|.*\\.[a-z0-9]+$).*)"],
};
