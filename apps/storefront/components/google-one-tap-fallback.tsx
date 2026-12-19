"use client";

import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import { GoogleSignInButton } from "./google-sign-in-button";

const policyLinkClassName =
  "font-semibold text-[var(--aura-ivory)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ivory)]";

/**
 * Shown only when the One Tap prompt cannot display or fails; loaded on demand
 * so the storefront shell does not carry the button or its copy.
 */
export function GoogleOneTapFallback({
  clientId,
  callbackURL,
  error,
  onDismiss,
}: Readonly<{
  clientId: string;
  callbackURL: string;
  error: string | null;
  onDismiss: () => void;
}>) {
  return (
    <aside
      aria-label="Customer sign-in"
      className="fixed right-[var(--aura-gutter)] top-24 z-[45] w-[calc(100vw-2rem)] max-w-[21rem] rounded-[var(--aura-radius)] border border-[color:rgb(245_228_199_/_55%)] bg-[var(--aura-ink)] p-4 text-[var(--aura-ivory)] shadow-2xl lg:right-[var(--aura-gutter-lg)]"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label="Dismiss Google sign-in"
        className="absolute right-2 top-2 min-h-11 min-w-11 rounded-full text-[var(--aura-ivory)] hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)]"
        onClick={onDismiss}
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.7} />
      </Button>
      <p className="pr-12 font-display text-2xl">Keep your order close.</p>
      <p className="mt-1 pr-8 text-sm leading-5 text-[color:rgb(245_228_199_/_72%)]">
        Continue with Google to view orders and return to checkout faster.
      </p>
      {error ? (
        <p className="mt-3 pr-4 text-sm leading-5 text-[var(--aura-ivory)]" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 overflow-hidden rounded-sm">
        <GoogleSignInButton clientId={clientId} callbackURL={callbackURL} />
      </div>
      <p className="mt-3 text-xs leading-5 text-[color:rgb(245_228_199_/_72%)]">
        New here? Continuing creates a Perfume Aura account. By continuing, you agree to the{" "}
        <Link href="/terms" prefetch={false} className={policyLinkClassName}>Terms</Link>{" "}
        and acknowledge the{" "}
        <Link href="/privacy" prefetch={false} className={policyLinkClassName}>Privacy Policy</Link>.
      </p>
    </aside>
  );
}
