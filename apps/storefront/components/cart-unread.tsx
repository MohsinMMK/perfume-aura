"use client";

import { useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Empty } from "@perfume-aura/ui/components/empty";
import { useCart } from "./cart-provider";
import { mainActionClass } from "./link-styles";

/** Stands in for the lines while the cart loads, or when it could not be read. */
export function CartUnread({ onLoaded }: Readonly<{ onLoaded: () => void }>) {
  const { loading, refreshCart } = useCart();
  const [retried, setRetried] = useState(false);
  return (
    <Empty className="border">
      <p role="status" className="text-sm leading-6">
        {loading ? "Loading your cart…" : "We could not load your cart."}
      </p>
      {!loading || retried ? (
        <Button
          type="button"
          className={mainActionClass}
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
    </Empty>
  );
}
