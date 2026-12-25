import type { CartSnapshot } from "@/lib/cart-store";
import { cartDeliveryNote, deliveryFeeText, freeDeliveryProgress } from "@/lib/order-totals";

/**
 * How close the cart is to free delivery. While checkout is closed no delivery
 * charge may be promised, so only the plain note shows.
 */
export function CartDelivery({ cart }: Readonly<{
  cart: Pick<CartSnapshot, "checkoutEnabled" | "subtotal">;
}>) {
  const muted = "text-sm leading-5 text-muted-foreground";
  if (!cart.checkoutEnabled) return <p className={muted}>{cartDeliveryNote}</p>;

  const { isFree, progress, message } = freeDeliveryProgress(cart.subtotal.amountMinor);
  return (
    <div>
      <p aria-live="polite" className="text-sm font-medium leading-5">{message}</p>
      <div aria-hidden="true" className="my-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
      <p className={muted}>
        {isFree ? "We deliver within Telangana." : `Delivery is ${deliveryFeeText}, within Telangana.`}
      </p>
    </div>
  );
}
