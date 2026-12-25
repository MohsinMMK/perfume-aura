"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";

export function GoogleSignInButton({
  clientId,
  callbackURL,
}: Readonly<{
  clientId: string;
  /** A function is read when the customer picks an account. */
  callbackURL: string | (() => string);
}>) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let active = true;
    let close = () => {};
    void import("@/lib/google-identity")
      .then(async ({ closeGoogleIdentity, openGoogleIdentity }) => {
        if (!active) return;
        const handlers = {
          callbackURL: () => typeof callbackURL === "string" ? callbackURL : callbackURL(),
          onRequest: () => setError(null),
          onLinkRequired: (href: string) => router.push(href),
          onFailure: setError,
        };
        close = () => closeGoogleIdentity(handlers);
        const google = await openGoogleIdentity(clientId, handlers);
        if (!active) return;
        google.renderButton(container, {
          type: "standard",
          size: "large",
          theme: "filled_black",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "left",
          width: Math.min(400, Math.max(200, container.clientWidth)),
        });
      })
      .catch(() => {
        if (active) setError("Google sign-in did not load. Use your email instead.");
      });

    return () => {
      active = false;
      close();
      container.replaceChildren();
    };
  }, [callbackURL, clientId, router]);

  return (
    <div className="grid gap-3">
      {/* Google's frame is a light document: a dark scheme would paint white behind it. */}
      <div ref={containerRef} className="min-h-11 [color-scheme:light]" />
      {error ? (
        <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
      ) : null}
    </div>
  );
}
