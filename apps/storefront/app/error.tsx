"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@perfume-aura/ui/components/button";

/** Keeps the header, cart and footer when one page fails. */
export default function PageError({ error, reset }: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <section className="grid min-h-[100svh] place-items-center bg-[var(--aura-ink)] px-[var(--aura-gutter)] py-24 text-center text-[var(--aura-ivory)]">
      <div role="alert">
        <h1 className="font-display text-6xl sm:text-8xl">Something went wrong.</h1>
        <p className="mx-auto mt-5 max-w-lg text-sm leading-6 text-[var(--aura-text-muted-on-ink)]">Try this page again. If you were paying, check your orders before you pay again.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={reset} className="aura-cream-action min-h-14 rounded-[var(--aura-radius)] px-8 font-display text-xl transition-colors">Try again</Button>
          <Button render={<Link href="/account/orders" />} nativeButton={false} variant="outline" className="min-h-14 rounded-[var(--aura-radius)] border-[color:var(--aura-rule)] bg-transparent px-8 font-display text-xl text-[var(--aura-ivory)] hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)]">Your orders</Button>
        </div>
      </div>
    </section>
  );
}
