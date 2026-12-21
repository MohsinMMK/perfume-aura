"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useToast } from "@astryxdesign/core/Toast";

const POLL_INTERVAL_MS = 60_000;

/**
 * Keeps the "orders to pack" count current while the tab is open and says when
 * it rises. It polls a count-only endpoint instead of refreshing the page, so
 * a form someone is filling in keeps its stale-page check.
 */
export function useOrdersToPack(renderedCount: number, isEnabled: boolean): number {
  const showToast = useToast();
  const [rendered, setRendered] = useState(renderedCount);
  const [count, setCount] = useState(renderedCount);
  // A page render that carries a newer count replaces the polled one.
  if (rendered !== renderedCount) {
    setRendered(renderedCount);
    setCount(renderedCount);
  }

  const onCount = useEffectEvent((next: number) => {
    if (next > count) {
      const added = next - count;
      showToast({
        body: `${added === 1 ? "A new order is" : `${added} new orders are`} ready to pack`,
        uniqueID: "orders-to-pack",
        isAutoHide: false,
      });
    }
    setCount(next);
  });

  useEffect(() => {
    if (!isEnabled) return;
    let isStopped = false;
    let isPolling = false;

    async function poll() {
      if (isStopped || isPolling || document.visibilityState !== "visible") return;
      isPolling = true;
      try {
        const response = await fetch("/api/commerce/orders-to-pack", { cache: "no-store" });
        // Signed out or no longer allowed: the next page load handles it.
        if (response.status === 401 || response.status === 403) {
          isStopped = true;
          return;
        }
        if (!response.ok) return;
        const body = (await response.json()) as { count?: unknown };
        if (!isStopped && typeof body.count === "number") onCount(body.count);
      } catch {
        // Offline or restarting; the next tick tries again.
      } finally {
        isPolling = false;
      }
    }

    const timer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    const onVisible = () => void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      isStopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isEnabled]);

  return count;
}
