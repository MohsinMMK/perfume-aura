"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import {
  addressLines,
  addressTypeLabels,
  type SavedAddress,
} from "@/lib/delivery-address";
import type { DeliveryAreaResponse } from "@/lib/delivery-serviceability";
import { openCashfreeCheckout } from "@/lib/cashfree-checkout-client";
import { formatMoney } from "@/lib/money";
import { orderTotals, type DeliveryChargePolicy } from "@/lib/order-totals";
import {
  deliveryDaysLabel,
  pinCheckMessage,
  readPinCheck,
  type PinCheckResult,
} from "@/lib/pin-check-result";
import {
  AddressFields,
  readAddressForm,
  useAddressEntry,
  type AddressFieldError,
} from "./address-fields";
import { useCart } from "./cart-provider";
import { CheckoutSummary, CheckoutSummaryBar } from "./checkout-summary";

type CheckoutResponse = Readonly<{
  orderNumber?: string;
  accountOrderPath?: string;
  cashfreePaymentSessionId?: string;
  cashfreeMode?: "sandbox" | "production";
  code?: "CART_CHANGED" | "CHECKOUT_RESTART" | "CHECKOUT_IN_PROGRESS" | "PIN_NOT_SERVICEABLE" | "ADDRESS_UNAVAILABLE";
  error?: string;
  field?: string;
}>;

const newAddress = "new";
const focusClass = "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-form-accent)]";
const radioClass = `mt-0.5 size-5 shrink-0 appearance-none rounded-full border border-[var(--aura-form-rule)] checked:border-[6px] checked:border-[var(--aura-form-accent)] ${focusClass}`;
const choiceClass = "relative -mt-px flex min-h-14 gap-3 border border-[var(--aura-form-rule)] p-4 first-of-type:mt-0 first-of-type:rounded-t-xl last-of-type:rounded-b-xl has-checked:z-10 has-checked:border-[var(--aura-form-accent)]";
const headingClass = "text-xl font-semibold tracking-normal";
const payClass = `min-h-12 w-full rounded-xl bg-[var(--aura-form-accent)] text-sm font-semibold text-[var(--aura-ink)] hover:bg-white focus-visible:ring-0 aria-disabled:opacity-50 ${focusClass}`;

const checkoutFailure = "Payment could not be opened. Check your connection and try again.";

/** Why payment cannot start yet, or null once the PIN is deliverable. */
function deliveryBlock(result: PinCheckResult | null, checking: boolean): string | null {
  if (checking) return "Checking delivery to your PIN code.";
  if (!result) return "Enter your PIN code to check delivery.";
  return result.kind === "deliverable" ? null : pinCheckMessage(result);
}

export function CheckoutForm({
  email,
  addresses,
  deliveryAreas,
  addressLimitReached,
  deliveryCharge,
}: Readonly<{
  email: string;
  /** Default first. */
  addresses: readonly SavedAddress[];
  deliveryAreas: Readonly<Record<string, DeliveryAreaResponse>>;
  addressLimitReached: boolean;
  deliveryCharge: DeliveryChargePolicy;
}>) {
  const router = useRouter();
  const { cart, loading, refreshCart } = useCart();
  const requestId = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [fieldError, setFieldError] = useState<AddressFieldError | null>(null);
  const [choice, setChoice] = useState<string>(addresses[0]?.id ?? newAddress);
  const entry = useAddressEntry();

  // The browser can restore this page from memory after the payment window.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  if (!cart?.lines.length) {
    return (
      <div className="mx-auto min-h-[50svh] max-w-[35rem] px-4 py-10 text-center">
        <h1 className={headingClass}>Checkout</h1>
        <p role="status" className="mt-3 text-sm leading-6 text-[var(--aura-form-muted)]">
          {loading ? "Loading your cart…" : cart ? "Your cart is empty." : "Your cart could not be loaded. Reload the page to try again."}
        </p>
        {!loading && cart ? (
          <Button render={<Link href="/shop" />} nativeButton={false} className={`mt-6 max-w-72 ${payClass}`}>Shop the collection</Button>
        ) : null}
      </div>
    );
  }

  // A refreshed page can drop the chosen address, so fall back to the default.
  const chosen = choice === newAddress
    ? null
    : addresses.find((address) => address.id === choice) ?? addresses[0] ?? null;
  const area: PinCheckResult | null = chosen
    ? readPinCheck(chosen.postalCode, 200, deliveryAreas[chosen.id])
    : entry.result;
  const blocked = cart.checkoutEnabled
    ? deliveryBlock(area, !chosen && entry.checking)
    : cart.checkoutBlockReason;
  const totals = orderTotals(cart.subtotal.amountMinor, deliveryCharge);
  const estimate = area?.kind === "deliverable"
    ? `Estimated delivery ${deliveryDaysLabel(area.minDays, area.maxDays)}.`
    : area?.kind === "outside"
      ? pinCheckMessage(area)
      : "Enter your PIN code to see the delivery estimate.";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || pending || loading || !cart) return;
    setPending(true);
    setError(null);
    setPaymentOpen(false);
    setFieldError(null);
    requestId.current ??= crypto.randomUUID();
    const fail = (message: string) => {
      setError(message);
      setPending(false);
    };
    const form = event.currentTarget;
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestId.current,
          cartLines: cart.lines.map((line) => ({
            variantId: line.variantId,
            quantity: line.quantity,
            amountMinor: line.unitPrice.amountMinor,
          })),
          delivery: chosen
            ? { kind: "saved", addressId: chosen.id, updatedAt: chosen.updatedAt }
            : {
                kind: "new",
                address: readAddressForm(form),
                saveAddress: new FormData(form).get("saveAddress") === "on",
              },
        }),
      });
      const result = (await response.json()) as CheckoutResponse;
      if (
        response.status === 409 &&
        (result.code === "CART_CHANGED" || result.code === "CHECKOUT_RESTART")
      ) {
        requestId.current = null;
        await refreshCart().catch(() => undefined);
        return fail(result.error ?? "Your checkout changed. Review your cart before continuing.");
      }
      if (result.code === "ADDRESS_UNAVAILABLE") router.refresh();
      setPaymentOpen(result.code === "CHECKOUT_IN_PROGRESS");
      if (!response.ok) {
        if (result.field && result.error) setFieldError({ field: result.field, message: result.error });
        return fail(result.error ?? checkoutFailure);
      }
      if (!result.cashfreePaymentSessionId || !result.cashfreeMode) return fail(checkoutFailure);
      await openCashfreeCheckout({
        paymentSessionId: result.cashfreePaymentSessionId,
        mode: result.cashfreeMode,
      });
    } catch {
      fail(checkoutFailure);
    }
  }

  return (
    <div className="lg:grid lg:min-h-[70svh] lg:grid-cols-[55%_45%]">
      <h1 className="sr-only">Checkout</h1>
      <CheckoutSummaryBar cart={cart} totals={totals} estimate={estimate} />
      <div className="px-4 pb-10 pt-8 lg:flex lg:justify-end lg:border-r lg:border-[var(--aura-form-rule)] lg:px-10 lg:pt-2">
        <form onSubmit={onSubmit} className="w-full min-w-0 max-w-[35rem] text-sm max-lg:mx-auto">
          <section aria-labelledby="checkout-contact">
            <h2 id="checkout-contact" className={headingClass}>Contact</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--aura-form-muted)]">
              Signed in as <strong className="break-all font-medium text-white">{email}</strong>
            </p>
          </section>
          <section aria-labelledby="checkout-delivery" className="mt-8">
            <h2 id="checkout-delivery" className={headingClass}>Delivery</h2>
            {addresses.length > 0 ? (
              <fieldset disabled={pending} className="mt-1">
                <legend className="mb-3 text-[var(--aura-form-muted)]">Deliver to</legend>
                {addresses.map((address) => {
                  const saved = readPinCheck(address.postalCode, 200, deliveryAreas[address.id]);
                  return (
                    <label key={address.id} className={choiceClass}>
                      <input type="radio" name="addressChoice" value={address.id} checked={chosen?.id === address.id} onChange={() => setChoice(address.id)} className={radioClass} />
                      <span className="min-w-0 leading-6">
                        <strong className="block break-words font-semibold">
                          {address.recipientName}
                          <span className="font-normal text-[var(--aura-form-muted)]"> · {addressTypeLabels[address.addressType]}{address.isDefault ? " · Default" : ""}</span>
                        </strong>
                        {addressLines(address).map((line) => <span key={line} className="block break-words">{line}</span>)}
                        <span className="block">{address.phone}{address.alternatePhone ? `, ${address.alternatePhone}` : ""}</span>
                        <span className={`mt-1 block ${saved.kind === "deliverable" ? "text-[var(--aura-form-muted)]" : "text-[var(--aura-form-error)]"}`}>
                          {saved.kind === "deliverable" ? `Arrives ${deliveryDaysLabel(saved.minDays, saved.maxDays)}` : "Outside our delivery area"}
                        </span>
                      </span>
                    </label>
                  );
                })}
                <label className={choiceClass}>
                  <input type="radio" name="addressChoice" value={newAddress} checked={!chosen} onChange={() => setChoice(newAddress)} className={radioClass} />
                  <span className="font-semibold leading-6">Use a new address</span>
                </label>
              </fieldset>
            ) : null}
            {/* Kept in place while hidden, so a half-typed address survives a look at a saved one. */}
            <fieldset hidden={Boolean(chosen)} disabled={Boolean(chosen) || pending} className="mt-6">
              <legend className="sr-only">New delivery address</legend>
              <AddressFields entry={entry} error={fieldError} />
              {addressLimitReached ? (
                <p className="mt-4 text-sm leading-6 text-[var(--aura-form-muted)]">Your address book is full, so this address is used for this order only.</p>
              ) : (
                <label className="mt-4 flex min-h-12 items-center gap-3 text-sm">
                  <input type="checkbox" name="saveAddress" className={`size-5 accent-[var(--aura-form-accent)] ${focusClass}`} />
                  Save this address for next time
                </label>
              )}
            </fieldset>
          </section>
          <section aria-labelledby="checkout-payment" className="mt-8">
            <h2 id="checkout-payment" className={headingClass}>Payment</h2>
            <p className="mt-3 rounded-xl border border-[var(--aura-form-accent)] p-4 leading-6 text-[var(--aura-form-muted)]">
              <strong className="block font-semibold text-white">UPI</strong>
              Cashfree opens next with the UPI apps or QR code available on your device. Cash on delivery is unavailable.
            </p>
            <Button
              type="submit"
              className={`mt-6 ${payClass}`}
              disabled={Boolean(blocked) || pending || loading}
              focusableWhenDisabled
              aria-describedby="checkout-block"
            >
              {pending ? "Opening UPI…" : `Pay ${formatMoney({ currency: "INR", amountMinor: totals.totalAmountMinor })} by UPI`}
            </Button>
            <p id="checkout-block" className="mt-3 min-h-5 text-sm leading-5 text-[var(--aura-form-muted)]">{blocked}</p>
            {error ? <p className="mt-1 text-sm text-[var(--aura-form-error)]" role="alert">{error}</p> : null}
            {paymentOpen ? (
              <Link href="/account/orders" prefetch={false} className={`mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--aura-form-accent)] underline underline-offset-4 ${focusClass}`}>Go to your orders</Link>
            ) : null}
          </section>
        </form>
      </div>
      <CheckoutSummary cart={cart} totals={totals} estimate={estimate} />
    </div>
  );
}
