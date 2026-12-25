"use client";

import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";
import { Button } from "@perfume-aura/ui/components/button";
import { GoogleSignInButton } from "./google-sign-in-button";

const policyLinkClassName = "font-semibold text-foreground underline underline-offset-4";

/**
 * Shown only where Google cannot draw its own card, or when a chosen account
 * could not sign in. Loaded on demand, so the shell carries none of it.
 */
export function GoogleOneTapFallback({
  clientId,
  callbackURL,
  error,
  onDismiss,
}: Readonly<{
  clientId: string;
  callbackURL: () => string;
  error: string | null;
  onDismiss: () => void;
}>) {
  return (
    <aside
      aria-label="Sign in with Google"
      className="dark fixed right-[var(--aura-gutter)] top-24 z-[45] grid w-[calc(100vw-1.25rem)] max-w-[21rem] gap-3 rounded-4xl border border-border bg-card p-4 text-card-foreground shadow-2xl lg:right-[var(--aura-gutter-lg)]"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-semibold">Sign in to Perfume Aura</p>
        <Button type="button" variant="ghost" size="icon-lg" aria-label="Close" className="-mr-2 -mt-2" onClick={onDismiss}>
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.7} />
        </Button>
      </div>
      {error ? (
        <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
      ) : null}
      <GoogleSignInButton clientId={clientId} callbackURL={callbackURL} />
      <p className="text-xs leading-5 text-muted-foreground">
        New here? Continuing creates a Perfume Aura account. By continuing, you agree to the{" "}
        <Link href="/terms" prefetch={false} className={policyLinkClassName}>Terms</Link>{" "}
        and acknowledge the{" "}
        <Link href="/privacy" prefetch={false} className={policyLinkClassName}>Privacy Policy</Link>.
      </p>
    </aside>
  );
}
