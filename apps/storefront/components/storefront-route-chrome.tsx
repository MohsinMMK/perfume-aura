"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useCart } from "./cart-provider";

const focusedAccountRoutes = new Set([
  "/account/sign-in",
  "/account/register",
  "/account/recover",
]);

/**
 * `checkout` is the bare checkout header or footer. It is null while the
 * release flags are closed. The database can close checkout on its own, which
 * the static shell cannot know, so the shopper's cart reports that part. Either
 * way the /checkout 404 keeps the site's own navigation.
 */
type RouteChromeProps = Readonly<{ checkout: ReactNode; children: ReactNode }>;

function useBareCheckout(checkout: ReactNode): boolean {
  const { cart } = useCart();
  return usePathname() === "/checkout" && Boolean(checkout) && cart?.checkoutEnabled !== false;
}

export function StorefrontHeaderChrome({ checkout, children }: RouteChromeProps) {
  return useBareCheckout(checkout) ? checkout : children;
}

export function StorefrontRouteChrome({ checkout, children }: RouteChromeProps) {
  const pathname = usePathname();

  if (useBareCheckout(checkout)) return checkout;
  return focusedAccountRoutes.has(pathname) ? null : children;
}
