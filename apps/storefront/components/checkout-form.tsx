"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Label } from "@perfume-aura/ui/components/label";
import { NativeCheckbox, NativeRadio } from "@perfume-aura/ui/components/native-choice";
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
import { FormError } from "./form-field";
import { linkActionClass, mainActionClass } from "./link-styles";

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
const choiceClass = "relative -mt-px flex min-h-14 items-start gap-3 border border-input p-4 text-sm font-normal first-of-type:mt-0 first-of-type:rounded-t-3xl last-of-type:rounded-b-3xl has-checked:z-10 has-checked:border-primary";
const headingClass = "text-xl font-semibold tracking-normal";
const payClass = `w-full ${mainActionClass}`;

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
        <p role="status" className="mt-3 text-sm leading-6 text-muted-foreground">
          {loading ? "Loading your cart…" : cart?.unavailable?.length ? "Nothing in your cart can be bought now." : cart ? "Your cart is empty." : "Your cart could not be loaded. Reload the page to try again."}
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
  const blocked = !cart.checkoutEnabled
    ? cart.checkoutBlockReason
    : cart.unavailable?.length
      ? "Something in your cart can no longer be bought. Edit your cart to remove it."
      : deliveryBlock(area, !chosen && entry.checking);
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
      <div className="px-4 pb-10 pt-8 lg:flex lg:justify-end lg:border-r lg:border-border lg:px-10 lg:pt-2">
        <form onSubmit={onSubmit} className="w-full min-w-0 max-w-[35rem] text-sm max-lg:mx-auto">
          <section aria-labelledby="checkout-contact">
            <h2 id="checkout-contact" className={headingClass}>Contact</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Signed in as <strong className="break-all font-medium text-foreground">{email}</strong>
            </p>
          </section>
          <section aria-labelledby="checkout-delivery" className="mt-8">
            <h2 id="checkout-delivery" className={headingClass}>Delivery</h2>
            {addresses.length > 0 ? (
              <fieldset disabled={pending} className="mt-1">
                <legend className="mb-3 text-muted-foreground">Deliver to</legend>
                {addresses.map((address) => {
                  const saved = readPinCheck(address.postalCode, 200, deliveryAreas[address.id]);
                  return (
                    <Label key={address.id} className={choiceClass}>
                      <NativeRadio name="addressChoice" value={address.id} checked={chosen?.id === address.id} onChange={() => setChoice(address.id)} className="mt-0.5" />
                      <span className="min-w-0 leading-6">
                        <strong className="block break-words font-semibold">
                          {address.recipientName}
                          <span className="font-normal text-muted-foreground"> · {addressTypeLabels[address.addressType]}{address.isDefault ? " · Default" : ""}</span>
                        </strong>
                        {addressLines(address).map((line) => <span key={line} className="block break-words">{line}</span>)}
                        <span className="block">{address.phone}{address.alternatePhone ? `, ${address.alternatePhone}` : ""}</span>
                        <span className={`mt-1 block ${saved.kind === "deliverable" ? "text-muted-foreground" : "text-destructive"}`}>
                          {saved.kind === "deliverable" ? `Arrives ${deliveryDaysLabel(saved.minDays, saved.maxDays)}` : "Outside our delivery area"}
                        </span>
                      </span>
                    </Label>
                  );
                })}
                <Label className={choiceClass}>
                  <NativeRadio name="addressChoice" value={newAddress} checked={!chosen} onChange={() => setChoice(newAddress)} className="mt-0.5" />
                  <span className="font-semibold leading-6">Use a new address</span>
                </Label>
              </fieldset>
            ) : null}
            {/* Kept in place while hidden, so a half-typed address survives a look at a saved one. */}
            <fieldset hidden={Boolean(chosen)} disabled={Boolean(chosen) || pending} className="mt-6">
              <legend className="sr-only">New delivery address</legend>
              <AddressFields entry={entry} error={fieldError} />
              {addressLimitReached ? (
                <p className="mt-4 text-sm leading-6 text-muted-foreground">Your address book is full, so this address is used for this order only.</p>
              ) : (
                <Label className="mt-2 min-h-12 gap-3 font-normal">
                  <NativeCheckbox name="saveAddress" />
                  Save this address for next time
                </Label>
              )}
            </fieldset>
          </section>
          <section aria-labelledby="checkout-payment" className="mt-8">
            <h2 id="checkout-payment" className={headingClass}>Payment</h2>
            <p className="mt-3 rounded-3xl border border-primary p-4 leading-6 text-muted-foreground">
              <strong className="block font-semibold text-foreground">UPI</strong>
              Cashfree opens next. Pay with your UPI app or a QR code. Cash on delivery is not available.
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
            <p id="checkout-block" className="mt-3 min-h-5 text-sm leading-5 text-muted-foreground">{blocked}</p>
            {/* A field error is shown and read out at its own field. */}
            <FormError>{fieldError && !chosen ? null : error}</FormError>
            {paymentOpen ? (
              <Button render={<Link href="/account/orders" prefetch={false} />} nativeButton={false} variant="link" className={`mt-1 ${linkActionClass}`}>Go to your orders</Button>
            ) : null}
          </section>
        </form>
      </div>
      <CheckoutSummary cart={cart} totals={totals} estimate={estimate} />
    </div>
  );
}
