"use client";

import { useEffect, useState, type ComponentType } from "react";
import { useCart } from "./cart-provider";

/**
 * Keeps the drawer out of every page's first download. It loads once the page
 * is idle, or at once when the cart is opened sooner. If it cannot load (for
 * example, a deploy replaced the file), opening the cart goes to /cart instead.
 */
export function LazyCartDrawer() {
  const { drawerOpen, setDrawerOpen } = useCart();
  const [Drawer, setDrawer] = useState<ComponentType | null>(null);

  useEffect(() => {
    if (Drawer) return;
    let active = true;
    const load = (onFailure: () => void) => {
      import("./cart-drawer").then(
        ({ CartDrawer }) => {
          if (active) setDrawer(() => CartDrawer);
        },
        () => {
          if (active) onFailure();
        },
      );
    };

    if (drawerOpen) {
      load(() => {
        setDrawerOpen(false);
        // A full load, so a tab older than the last deploy gets current files.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/cart");
      });
      return () => {
        active = false;
      };
    }

    // A failed early load is harmless: opening the cart tries again.
    const loadEarly = () => load(() => {});
    if ("requestIdleCallback" in window) {
      const idle = window.requestIdleCallback(loadEarly, { timeout: 2_000 });
      return () => {
        active = false;
        window.cancelIdleCallback(idle);
      };
    }
    const timer = globalThis.setTimeout(loadEarly, 200);
    return () => {
      active = false;
      globalThis.clearTimeout(timer);
    };
  }, [Drawer, drawerOpen, setDrawerOpen]);

  return Drawer ? <Drawer /> : null;
}
