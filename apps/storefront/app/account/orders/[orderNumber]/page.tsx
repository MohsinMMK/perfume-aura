import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AccountPage } from "@/components/account-page";
import { accountMuted, accountPanel, accountPanelTitle, accountTextLink } from "@/components/account-styles";
import { CustomerReviewForm } from "@/components/customer-review-form";
import { CustomerReturnForm } from "@/components/customer-return-form";
import { OrderPaymentNotice, type OrderPaymentNoticeProps } from "@/components/order-payment-notice";
import { OrderTimeline, ShipmentTracking } from "@/components/order-tracking";
import { createCustomerAuth } from "@/lib/customer-auth";
import { customerCanAskToCancel, customerRefundLabel, orderAddressLines } from "@/lib/customer-order-tracking";
import { getCustomerOrder } from "@/lib/customer-orders";
import { reconcileCustomerOrderPayment } from "@/lib/customer-payment-reconciliation";
import { formatMoney } from "@/lib/money";
import { customerSignInHref, isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";
import { formatOrderTime } from "@/lib/order-time";

const supportEmail = "support@perfumeaura.com";
const reviewLabels = {
  pending: "Your review is waiting to be approved.",
  approved: "Your review is published.",
  rejected: "Your review was not published.",
} as const;

export const metadata: Metadata = { title: "Order details", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function CustomerOrderPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ payment?: CustomerSearchParamValue }>;
}>) {
  const { orderNumber } = await params;
  const query = await searchParams;
  const session = isCustomerAuthEnabled()
    ? await createCustomerAuth().api.getSession({ headers: await headers() })
    : null;
  const orderPath = `/account/orders/${encodeURIComponent(orderNumber)}`;
  const payment = singleSearchParam(query.payment);
  if (!session?.user) {
    // Back from paying, so the payment is still checked after signing in.
    redirect(customerSignInHref(payment === "return" ? `${orderPath}?payment=return` : orderPath));
  }
  if (payment === "return") {
    let outcome: "pending" | "checked" = "checked";
    try {
      outcome = await reconcileCustomerOrderPayment(session.user.id, orderNumber);
    } catch (error) {
      console.error("[customer payment reconciliation] provider check failed", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
    }
    redirect(`${orderPath}?payment=${outcome}`);
  }
  const order = await getCustomerOrder(session.user.id, orderNumber);
  if (!order) notFound();
  const money = (amountMinor: number) => formatMoney({ currency: "INR", amountMinor });
  const returnWindowOpen = order.status === "delivered" && order.returnWindowOpen;
  const step = order.paymentStep;
  const notice: OrderPaymentNoticeProps["notice"] | null =
    step.kind === "payable" && payment !== "pending"
      ? {
          kind: "payable",
          paymentSessionId: step.providerSessionId,
          mode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox",
          expiresAt: step.expiresAt.toISOString(),
          closesAt: formatOrderTime(step.expiresAt),
          amount: money(order.totalAmountMinor),
        }
      : step.kind === "not_completed" || step.kind === "refund_due"
        ? { kind: step.kind }
        // Cashfree still holds an undecided payment, so paying again is not offered.
        : step.kind !== "settled"
          ? { kind: "confirming" }
          : payment && order.paymentState === "paid"
            ? { kind: "paid" }
            : null;
  const cancellable = customerCanAskToCancel(order.status, order.shipment?.status);
  const cancelHref = `mailto:${supportEmail}?subject=${encodeURIComponent(`Cancel order ${order.orderNumber}`)}`;
  const helpHref = `mailto:${supportEmail}?subject=${encodeURIComponent(`Help with order ${order.orderNumber}`)}`;

  return (
    <AccountPage
      section="/account/orders"
      title={order.statusLabel}
      description={<>Order <span className="break-all">{order.orderNumber}</span> · placed {formatOrderTime(order.placedAt)}</>}
    >
      {notice ? <OrderPaymentNotice orderPath={orderPath} notice={notice} /> : null}
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <h2 className="font-display text-3xl">Items</h2>
          <ul className="mt-3 divide-y divide-black/15 border-y border-black/20">
            {order.items.map((item) => (
              <li key={item.id} className="grid gap-4 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <strong className="break-words">{item.productName}</strong>
                  <span className={`mt-1 block ${accountMuted}`}>{item.sizeMl} ml · Qty {item.quantity}</span>
                  {order.status === "delivered" && item.fulfilledQuantity === item.quantity ? (
                    item.reviewStatus
                      ? <p className={`mt-3 ${accountMuted}`}>{reviewLabels[item.reviewStatus]}</p>
                      : <CustomerReviewForm orderItemId={item.id} productName={item.productName} />
                  ) : null}
                </div>
                <strong>{money(item.lineTotalAmountMinor)}</strong>
              </li>
            ))}
          </ul>
          <h2 className="mt-8 font-display text-3xl">Progress</h2>
          <OrderTimeline timeline={order.timeline} />
        </div>
        <aside className="space-y-4">
          <section className={accountPanel}>
            <h2 className={accountPanelTitle}>Total</h2>
            <dl className="mt-4 grid gap-2 text-sm">
              <div className="flex justify-between gap-4"><dt>Subtotal</dt><dd>{money(order.subtotalAmountMinor)}</dd></div>
              <div className="flex justify-between gap-4"><dt>Delivery</dt><dd>{order.shippingAmountMinor === 0 ? "Free" : money(order.shippingAmountMinor)}</dd></div>
              {order.taxAmountMinor > 0 ? <div className="flex justify-between gap-4"><dt>Tax</dt><dd>{money(order.taxAmountMinor)}</dd></div> : null}
              {order.discountAmountMinor > 0 ? <div className="flex justify-between gap-4"><dt>Discount</dt><dd>−{money(order.discountAmountMinor)}</dd></div> : null}
              <div className="mt-2 flex justify-between gap-4 border-t border-black/15 pt-3 font-semibold"><dt>Total</dt><dd>{money(order.totalAmountMinor)}</dd></div>
              <div className="flex justify-between gap-4"><dt>{order.paymentMethod} payment</dt><dd>{order.paymentLabel}</dd></div>
            </dl>
          </section>
          <section className={accountPanel}>
            <h2 className={accountPanelTitle}>Delivery address</h2>
            <address className="mt-3 break-words text-sm not-italic leading-6">{orderAddressLines(order.shippingAddressSnapshot).map((line) => <span key={line} className="block">{line}</span>)}</address>
          </section>
          {order.shipment ? <section className={accountPanel}><h2 className={accountPanelTitle}>Shipment</h2><ShipmentTracking shipment={order.shipment} /></section> : null}
          {order.refunds.length > 0 ? <section className={accountPanel}><h2 className={accountPanelTitle}>Refunds</h2>{order.refunds.map((refund) => <p key={`${refund.createdAt.toISOString()}-${refund.amountMinor}`} className="mt-3 text-sm">{money(refund.amountMinor)} · {customerRefundLabel(refund.status)}</p>)}</section> : null}
          {order.returns.length > 0 ? <section className={accountPanel}><h2 className={accountPanelTitle}>Return</h2>{order.returns.map((item) => <div key={item.id} className="mt-3 text-sm leading-6"><p className="font-semibold">{item.label}</p>{item.note ? <p className="whitespace-pre-wrap break-words">{item.note}</p> : null}<p className={`break-words ${accountMuted}`}>{item.reason}</p><p className={accountMuted}>Requested {formatOrderTime(item.requestedAt)}</p></div>)}</section> : null}
          {returnWindowOpen && order.returns.length === 0 ? <CustomerReturnForm orderNumber={order.orderNumber} items={order.items.map(({ id, productName, sizeMl, quantity }) => ({ id, productName, sizeMl, quantity }))} /> : null}
          <section className={accountPanel}>
            <h2 className={accountPanelTitle}>Need help?</h2>
            <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>
              {cancellable
                ? "You can cancel until we hand the parcel to the courier. Email us, and we will confirm it."
                : "Email us about this order. The order number is filled in for you."}
            </p>
            <ul className="mt-2 text-sm">
              {cancellable ? <li><a href={cancelHref} className={accountTextLink}>Ask to cancel this order</a></li> : null}
              <li><a href={helpHref} className={accountTextLink}>Email {supportEmail}</a></li>
              <li><Link href="/contact" className={accountTextLink}>Other ways to reach us</Link></li>
            </ul>
          </section>
        </aside>
      </div>
    </AccountPage>
  );
}
