"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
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

const promptAttemptedKey = "pa_customer_google_prompt_attempted";

export function GoogleOneTapPrompt({
  clientId,
}: Readonly<{
  clientId: string;
}>) {
  const pathname = usePathname();
  const router = useRouter();
  const offerGoogleSignIn = shouldOfferGoogleOneTap(pathname);
  const attempted = useRef(false);
  const [showFallback, setShowFallback] = useState(false);
  const [fallbackCallbackURL, setFallbackCallbackURL] = useState(pathname);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);

  useEffect(() => {
    if (!offerGoogleSignIn) return;

    const controller = new AbortController();
    void fetch("/api/customer-auth/get-session", {
      credentials: "same-origin",
      signal: controller.signal,
      headers: { accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Customer session lookup failed");
        const value: unknown = await response.json();
        const sessionValue = value as { user?: unknown } | null;
        setSignedIn(Boolean(sessionValue?.user));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSignedIn(null);
      });

    return () => controller.abort();
  }, [offerGoogleSignIn]);

  useEffect(() => {
    if (
      signedIn !== false ||
      !offerGoogleSignIn ||
      attempted.current
    ) {
      return;
    }

    try {
      if (window.sessionStorage.getItem(promptAttemptedKey)) return;
      window.sessionStorage.setItem(promptAttemptedKey, "true");
    } catch {
      // Storage can be unavailable in privacy modes; the in-memory guard still
      // prevents repeat prompts for this mounted storefront session.
    }
    attempted.current = true;
    let active = true;
    const callbackURL = googleOneTapCallbackURL(
      window.location.pathname,
      window.location.search,
    );
    void import("@/lib/customer-auth-client")
      .then(({ createCustomerGoogleAuthClient, customerGoogleAuthFetchOptions }) => {
        if (!active) return;
        setFallbackCallbackURL(callbackURL);
        return createCustomerGoogleAuthClient(clientId).oneTap({
          callbackURL,
          autoSelect: false,
          cancelOnTapOutside: true,
          fetchOptions: customerGoogleAuthFetchOptions({
            isActive: () => active,
            callbackURL,
            onLinkRequired: (href) => router.push(href),
            onFailure: (message) => {
              setPromptError(message);
              setShowFallback(true);
            },
          }),
          onPromptNotification: () => {
            if (active) setShowFallback(true);
          },
        });
      })
      .catch(() => {
        if (active) {
          setFallbackCallbackURL(callbackURL);
          setShowFallback(true);
        }
      });

    return () => {
      active = false;
    };
  }, [clientId, offerGoogleSignIn, pathname, router, signedIn]);

  if (!offerGoogleSignIn || !showFallback || signedIn !== false) return null;

  return (
    <GoogleOneTapFallback
      clientId={clientId}
      callbackURL={fallbackCallbackURL}
      error={promptError}
      onDismiss={() => setShowFallback(false)}
    />
  );
}
