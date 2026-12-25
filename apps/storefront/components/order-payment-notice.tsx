"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Card, CardContent } from "@perfume-aura/ui/components/card";
import { openCashfreeCheckout } from "@/lib/cashfree-checkout-client";
import { FormError } from "./form-field";
import { mainActionClass } from "./link-styles";

const refreshEveryMs = 5_000;
const refreshLimit = 24;

export type OrderPaymentNoticeProps = Readonly<{
  orderPath: string;
  notice:
    | Readonly<{ kind: "paid" | "confirming" | "not_completed" | "refund_due" }>
    | Readonly<{
        kind: "payable";
        paymentSessionId: string;
        mode: "sandbox" | "production";
        expiresAt: string;
        closesAt: string;
        amount: string;
      }>;
}>;

/** What happened to the payment, and the one thing the customer can do next. */
export function OrderPaymentNotice({ orderPath, notice }: OrderPaymentNoticeProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = notice.kind === "confirming" || notice.kind === "payable";

  // Cashfree confirms in the background, so an open page picks the result up by itself.
  useEffect(() => {
    if (!waiting) return;
    let count = 0;
    const timer = setInterval(() => {
      if (document.hidden) return;
      count += 1;
      if (count >= refreshLimit) clearInterval(timer);
      router.refresh();
    }, refreshEveryMs);
    return () => clearInterval(timer);
  }, [router, waiting]);

  // The browser can restore this page from memory after the payment window.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  async function resume() {
    if (notice.kind !== "payable" || pending) return;
    if (Date.now() >= Date.parse(notice.expiresAt)) {
      setError("The time to pay for this order has ended.");
      router.refresh();
      return;
    }
    setPending(true);
    setError(null);
    try {
      await openCashfreeCheckout({ paymentSessionId: notice.paymentSessionId, mode: notice.mode });
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "The payment page could not be opened. Try again.");
      setPending(false);
    }
  }

  const checkAgain = (
    <Button render={<Link href={`${orderPath}?payment=return`} prefetch={false} />} nativeButton={false} variant="outline" className={mainActionClass}>
      Check payment again
    </Button>
  );

  return (
    <Card role="region" aria-label="Payment" className="shadow-none ring-primary/60">
      <CardContent className="grid gap-4">
      <div role="status">
        {notice.kind === "paid" ? (
          <>
            <h2 className="text-lg font-semibold">Payment received</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Thank you. Your order is confirmed and we are preparing it.</p>
          </>
        ) : notice.kind === "not_completed" ? (
          <>
            <h2 className="text-lg font-semibold">Payment not completed</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">We received no payment, so this order is closed and nothing will be sent. If money left your account, email us with this order number.</p>
          </>
        ) : notice.kind === "refund_due" ? (
          <>
            <h2 className="text-lg font-semibold">We have your payment and will refund it</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">This order is closed and nothing will be sent. We refund the full amount to the account you paid from.</p>
          </>
        ) : notice.kind !== "payable" ? (
          <>
            <h2 className="text-lg font-semibold">Waiting for your payment to be confirmed</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">This can take a few minutes. Please do not pay again. If you did not pay, this order closes within an hour.</p>
          </>
        ) : (
          <>
            <h2 className="text-lg font-semibold">We have not received your payment yet</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Paid in your UPI app already? This page updates by itself. If not, you can pay until {notice.closesAt}.</p>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-3 empty:hidden">
        {notice.kind === "payable" ? (
          <Button type="button" className={mainActionClass} disabled={pending} focusableWhenDisabled onClick={() => void resume()}>
            {pending ? "Opening UPI…" : `Pay ${notice.amount} by UPI`}
          </Button>
        ) : null}
        {waiting ? checkAgain : null}
        {notice.kind === "not_completed" ? (
          <Button render={<Link href="/cart" />} nativeButton={false} className={mainActionClass}>Open your cart</Button>
        ) : null}
      </div>
      <FormError>{error}</FormError>
      </CardContent>
    </Card>
  );
}
