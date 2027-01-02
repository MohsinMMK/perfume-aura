"use client";

import Link from "next/link";
import { Button } from "@perfume-aura/ui/components/button";
import { Empty } from "@perfume-aura/ui/components/empty";
import { formatMoney } from "@/lib/money";
import { CartDelivery } from "./cart-delivery";
import { CartLineImage } from "./cart-line-image";
import { CartQuantity } from "./cart-quantity";
import { CartUnavailable } from "./cart-unavailable";
import { CartUnread } from "./cart-unread";
import { DeliveryPinCheck } from "./delivery-pin-check";
import { FormError } from "./form-field";
import { mainActionClass } from "./link-styles";
import { SectionCard } from "./section-card";
import { useCart, useCartQuantityControl } from "./cart-provider";

export function CartPageContent() {
  const { cart, loading } = useCart();
  const { itemsRef, changeQuantity, quantityError } = useCartQuantityControl();
  // A renewed cart is usually empty, so the notice must show with the empty state too.
  const notices = (
    <>
      {quantityError ? <div className="mb-4"><FormError>{quantityError}</FormError></div> : null}
      <CartUnavailable lines={cart?.unavailable} loading={loading} onRemove={(variantId) => changeQuantity(variantId, 0)} />
    </>
  );

  // Every state shares this outer element, so it can hold focus while they swap.
  const holder = { ref: itemsRef, tabIndex: -1, role: "group", "aria-label": "Cart items" } as const;

  if (!cart) {
    return (
      <div {...holder} className="outline-none">
        <CartUnread onLoaded={() => itemsRef.current?.focus()} />
      </div>
    );
  }

  if (!cart.lines.length) {
    return (
      <div {...holder} className="outline-none">
        {notices}
        <Empty className="border">
          <h2 className="text-lg font-semibold">{cart.unavailable?.length ? "Nothing in your cart can be bought now" : "Your cart is empty"}</h2>
          <Button render={<Link href="/shop" />} nativeButton={false} className={mainActionClass}>Shop perfumes</Button>
        </Empty>
      </div>
    );
  }

  return (
    <div {...holder} className="grid gap-8 outline-none lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
      <div>
        {notices}
        <ul className="divide-y divide-border border-y border-border">
          {cart.lines.map((line) => (
            <li key={line.variantId} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 py-5 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <CartLineImage line={line} sizes="128px" />
              <div className="flex min-w-0 flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <Link href={`/products/${line.productSlug}`} className="inline-flex min-h-11 max-w-full items-center break-words text-lg font-semibold leading-tight hover:underline">{line.productName}</Link>
                  <p className="text-sm text-muted-foreground">{line.sizeMl} ml · {formatMoney(line.unitPrice)}</p>
                </div>
                <CartQuantity line={line} loading={loading} onChange={changeQuantity} />
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="lg:sticky lg:top-28 lg:self-start">
        <SectionCard title="Summary">
          <div className="grid gap-4">
            <CartDelivery cart={cart} />
            <div className="flex items-baseline justify-between border-t border-border pt-4">
              <span>Subtotal</span>
              <strong className="text-lg">{formatMoney(cart.subtotal)}</strong>
            </div>
            {cart.checkoutEnabled ? <DeliveryPinCheck /> : null}
            <Button
              render={cart.checkoutEnabled ? <Link href="/checkout" /> : undefined}
              nativeButton={!cart.checkoutEnabled}
              className={`w-full ${mainActionClass}`}
              disabled={!cart.checkoutEnabled}
              data-floating-action-avoid
            >
              {cart.checkoutEnabled ? "Continue to checkout" : "Checkout not yet available"}
            </Button>
          </div>
        </SectionCard>
      </aside>
    </div>
  );
}
