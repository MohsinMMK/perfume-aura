import Link from "next/link";
import type { CartSnapshot } from "@/lib/cart-store";
import { formatMoney } from "@/lib/money";
import { freeDeliveryProgress, type OrderTotals } from "@/lib/order-totals";
import { CartLineImage } from "./cart-line-image";

const rupees = (amountMinor: number) => formatMoney({ currency: "INR", amountMinor });
const focusClass = "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-form-accent)]";

type SummaryProps = Readonly<{ cart: CartSnapshot; totals: OrderTotals; estimate: string }>;

/** What is being bought and what it costs. The server recomputes every amount. */
function SummaryDetails({ cart, totals, estimate }: SummaryProps) {
  return (
    <div className="text-sm">
      <ul className="grid gap-4">
        {cart.lines.map((line) => (
          <li key={line.variantId} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-4">
            <span className="relative">
              <span className="block overflow-hidden rounded-2xl border-2 border-white">
                <CartLineImage line={line} sizes="64px" />
              </span>
              <span aria-hidden="true" className="absolute -right-2 -top-2 grid h-6 min-w-6 place-items-center rounded-lg border-2 border-white bg-[#6b655e] px-1 text-xs font-semibold leading-none text-white">{line.quantity}</span>
            </span>
            <span className="min-w-0">
              <strong className="block break-words font-medium">{line.productName}</strong>
              <span className="text-xs text-[var(--aura-form-muted)]">{line.sizeMl} ml<span className="sr-only">, quantity {line.quantity}</span></span>
            </span>
            <span className="whitespace-nowrap font-medium">{rupees(line.unitPrice.amountMinor * line.quantity)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-6 grid gap-2">
        <div className="flex justify-between gap-4"><dt>Subtotal</dt><dd>{rupees(totals.subtotalAmountMinor)}</dd></div>
        <div className="flex justify-between gap-4"><dt>Delivery</dt><dd>{totals.shippingAmountMinor === 0 ? "Free" : rupees(totals.shippingAmountMinor)}</dd></div>
        <div className="mt-3 flex items-baseline justify-between gap-4 text-xl font-semibold"><dt>Total</dt><dd>{rupees(totals.totalAmountMinor)}</dd></div>
      </dl>
      {totals.shippingAmountMinor > 0 ? (
        <p className="mt-4 leading-6">{freeDeliveryProgress(totals.subtotalAmountMinor).message}</p>
      ) : null}
      <p className="mt-4 leading-6 text-[var(--aura-form-muted)]">{estimate}</p>
      <Link href="/cart" className={`mt-1 inline-flex min-h-11 min-w-11 items-center text-[var(--aura-form-accent)] underline underline-offset-4 ${focusClass}`}>Edit cart</Link>
    </div>
  );
}

/** Phones: a bar under the wordmark that keeps the total in view and opens the lines. */
export function CheckoutSummaryBar(props: SummaryProps) {
  return (
    <details className="group bg-[var(--aura-elevated)] lg:hidden">
      <summary className={`flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-4 -outline-offset-2 [&::-webkit-details-marker]:hidden ${focusClass}`}>
        <span className="flex items-center gap-2 text-sm text-[var(--aura-form-accent)]">
          Order summary
          <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 fill-none stroke-current stroke-[1.5] group-open:rotate-180"><path d="m2 4 4 4 4-4" /></svg>
        </span>
        <strong className="text-lg font-semibold">{rupees(props.totals.totalAmountMinor)}</strong>
      </summary>
      <div className="px-4 pb-4 pt-3"><SummaryDetails {...props} /></div>
    </details>
  );
}

export function CheckoutSummary(props: SummaryProps) {
  return (
    // Rises beside the wordmark: the header leaves this column empty.
    <aside aria-label="Order summary" className="hidden px-10 pb-16 pt-10 lg:-mt-36 lg:block">
      <div className="sticky top-10 max-w-[27.5rem]"><SummaryDetails {...props} /></div>
    </aside>
  );
}
