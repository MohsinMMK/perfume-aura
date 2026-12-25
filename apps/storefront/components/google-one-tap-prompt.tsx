"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  googleOneTapCallbackURL,
  shouldOfferGoogleOneTap,
} from "@/lib/google-one-tap-policy";

const GoogleOneTapFallback = dynamic(() =>
  import("./google-one-tap-fallback").then(
    (module) => module.GoogleOneTapFallback,
  ),
);

const fallbackClosedKey = "pa_customer_google_fallback_closed_at";
const fallbackRestMs = 7 * 24 * 60 * 60 * 1000;

/** Our own card rests for a week after it is closed. Google times its own card. */
function fallbackIsResting(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(fallbackClosedKey)) < fallbackRestMs;
  } catch {
    // Storage can be unavailable in privacy modes.
    return false;
  }
}
function restFallback(): void {
  try {
    localStorage.setItem(fallbackClosedKey, String(Date.now()));
  } catch {
    // Nothing to remember it with.
  }
}

const currentPage = () => googleOneTapCallbackURL(window.location.pathname, window.location.search);

/** Offers a signed-out visitor Google's own account card. */
export function GoogleOneTapPrompt({ clientId }: Readonly<{ clientId: string }>) {
  const offered = shouldOfferGoogleOneTap(usePathname());
  const router = useRouter();
  const [fallback, setFallback] = useState<Readonly<{ error: string | null }> | null>(null);

  // Runs again only when the visitor enters or leaves the pages that offer it,
  // so moving between public pages keeps the card open.
  useEffect(() => {
    if (!offered) return;
    const controller = new AbortController();
    let close = () => {};
    const showFallback = (error: string | null) => {
      if (!controller.signal.aborted) setFallback({ error });
    };
    void (async () => {
      const response = await fetch("/api/customer-auth/get-session", {
        credentials: "same-origin",
        signal: controller.signal,
        headers: { accept: "application/json" },
      });
      if (!response.ok) return;
      const session = await response.json() as { user?: unknown } | null;
      if (session?.user || controller.signal.aborted) return;
      const { closeGoogleIdentity, openGoogleIdentity, showGoogleCard } = await import("@/lib/google-identity");
      if (controller.signal.aborted) return;
      const handlers = {
        callbackURL: currentPage,
        onLinkRequired: (href: string) => router.push(href),
        onFailure: showFallback,
      };
      const google = await openGoogleIdentity(clientId, handlers);
      const stop = controller.signal.aborted ? () => {} : showGoogleCard(google, () => {
        if (!fallbackIsResting()) showFallback(null);
      });
      close = () => {
        stop();
        closeGoogleIdentity(handlers);
      };
      if (controller.signal.aborted) close();
    })().catch(() => undefined);

    return () => {
      controller.abort();
      close();
      setFallback(null);
    };
  }, [clientId, offered, router]);

  if (!offered) return null;
  return (
    <>
      <div id="google-card" className="[color-scheme:light] fixed right-[var(--aura-gutter)] top-24 z-[45] lg:right-[var(--aura-gutter-lg)]" />
      {fallback ? (
        <GoogleOneTapFallback
          clientId={clientId}
          callbackURL={currentPage}
          error={fallback.error}
          onDismiss={() => {
            restFallback();
            setFallback(null);
          }}
        />
      ) : null}
    </>
  );
}
