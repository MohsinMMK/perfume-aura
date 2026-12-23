"use client";

import { useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { useCart } from "./cart-provider";

/** Stands in for the lines while the cart loads, or when it could not be read. */
export function CartUnread({ onLoaded }: Readonly<{ onLoaded: () => void }>) {
  const { loading, refreshCart } = useCart();
  const [retried, setRetried] = useState(false);
  return (
    <div className="border border-dashed border-black/30 px-6 py-20 text-center">
      <p role="status" className="text-sm leading-6">
        {loading ? "Loading your cart…" : "We could not load your cart."}
      </p>
      {!loading || retried ? (
        <Button
          type="button"
          className="mt-6 min-h-12 rounded-[var(--aura-radius)] bg-[var(--aura-ink)] px-8 text-[var(--aura-ivory)] hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--aura-ink)] focus-visible:outline-solid focus-visible:ring-0 aria-disabled:opacity-50"
          disabled={loading}
          focusableWhenDisabled
          onClick={() => {
            setRetried(true);
            refreshCart().then(onLoaded, () => undefined);
          }}
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}
