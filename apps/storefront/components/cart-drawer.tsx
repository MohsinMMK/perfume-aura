"use client";

import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import { Empty } from "@perfume-aura/ui/components/empty";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@perfume-aura/ui/components/sheet";
import { formatMoney } from "@/lib/money";
import { CartDelivery } from "./cart-delivery";
import { CartLineImage } from "./cart-line-image";
import { CartQuantity } from "./cart-quantity";
import { CartUnavailable } from "./cart-unavailable";
import { CartUnread } from "./cart-unread";
import { FormError } from "./form-field";
import { mainActionClass } from "./link-styles";
import { useCart, useCartQuantityControl } from "./cart-provider";

export function CartDrawer() {
  const { cart, drawerOpen, setDrawerOpen } = useCart();

  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <SheetContent showCloseButton={false} className="dark aura-cart-popover overflow-hidden border border-border bg-card text-card-foreground">
        <SheetClose
          render={<Button variant="ghost" size="icon-lg" className="absolute right-3 top-3 z-10 size-11" aria-label="Close cart" />}
        >
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.7} />
        </SheetClose>
        <SheetHeader className="border-b border-border px-5 py-5 pr-20 sm:px-7 sm:pr-24">
          <SheetTitle className="font-display text-4xl text-foreground">Your cart</SheetTitle>
          <SheetDescription className="sr-only">Review products, quantities, and subtotal.</SheetDescription>
        </SheetHeader>

        <CartDrawerLines />

        {cart?.lines.length ? (
          <SheetFooter className="gap-4 border-t border-border px-5 py-5 sm:px-7">
            <CartDelivery cart={cart} />
            <div className="flex items-baseline justify-between">
              <span>Subtotal</span>
              <strong className="text-xl">{formatMoney(cart.subtotal)}</strong>
            </div>
            <Button
              render={<Link href={cart.checkoutEnabled ? "/checkout" : "/cart"} />}
              nativeButton={false}
              className={mainActionClass}
              onClick={() => setDrawerOpen(false)}
            >
              {cart.checkoutEnabled ? "Continue to checkout" : "Review cart"}
            </Button>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** Mounted only while the drawer is open, so a quantity error clears on close. */
function CartDrawerLines() {
  const { cart, loading, setDrawerOpen } = useCart();
  const { itemsRef, changeQuantity, quantityError } = useCartQuantityControl();

  return (
    <div ref={itemsRef} tabIndex={-1} role="group" aria-label="Cart items" className="flex-1 overflow-y-auto px-5 py-5 outline-none sm:px-7">
      {quantityError ? <div className="mb-4"><FormError>{quantityError}</FormError></div> : null}
      <CartUnavailable lines={cart?.unavailable} loading={loading} onRemove={(variantId) => changeQuantity(variantId, 0)} />
      {!cart ? <CartUnread onLoaded={() => itemsRef.current?.focus()} /> : !cart.lines.length ? (
        <Empty className="border">
          <p className="text-lg font-semibold">{cart.unavailable?.length ? "Nothing in your cart can be bought now" : "Your cart is empty"}</p>
          <Button render={<Link href="/shop" />} nativeButton={false} className={mainActionClass} onClick={() => setDrawerOpen(false)}>Shop perfumes</Button>
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {cart.lines.map((line) => (
            <li key={line.variantId} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4 py-5 first:pt-0 last:pb-0">
              <CartLineImage line={line} sizes="88px" />
              <div className="min-w-0">
                <Link
                  href={`/products/${line.productSlug}`}
                  className="inline-flex min-h-11 max-w-full items-center break-words text-lg font-semibold leading-tight hover:underline"
                  onClick={() => setDrawerOpen(false)}
                >
                  {line.productName}
                </Link>
                <p className="text-sm text-muted-foreground">{line.sizeMl} ml · {formatMoney(line.unitPrice)}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <CartQuantity line={line} loading={loading} onChange={changeQuantity} />
                  <p className="font-semibold">
                    {formatMoney({ currency: "INR", amountMinor: line.unitPrice.amountMinor * line.quantity })}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
