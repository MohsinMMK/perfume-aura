"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const focusedAccountRoutes = new Set([
  "/account/sign-in",
  "/account/register",
  "/account/recover",
]);

/**
 * `checkout` is the bare checkout header or footer. It is null while checkout
 * is closed, so the /checkout 404 keeps the site's own navigation.
 */
type RouteChromeProps = Readonly<{ checkout: ReactNode; children: ReactNode }>;

export function StorefrontHeaderChrome({ checkout, children }: RouteChromeProps) {
  return usePathname() === "/checkout" && checkout ? checkout : children;
}

export function StorefrontRouteChrome({ checkout, children }: RouteChromeProps) {
  const pathname = usePathname();

  if (pathname === "/checkout" && checkout) return checkout;
  return focusedAccountRoutes.has(pathname) ? null : children;
}
