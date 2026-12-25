import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Button } from "@perfume-aura/ui/components/button";
import { notFound, redirect } from "next/navigation";
import { AccountPage } from "@/components/account-page";
import { CustomerReviewForm } from "@/components/customer-review-form";
import { CustomerReturnForm } from "@/components/customer-return-form";
import { linkActionClass } from "@/components/link-styles";
import { OrderPaymentNotice, type OrderPaymentNoticeProps } from "@/components/order-payment-notice";
import { OrderItems, OrderTimeline, OrderTotals, ShipmentTracking } from "@/components/order-tracking";
import { SectionCard } from "@/components/section-card";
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

  const canReturn = returnWindowOpen && order.returns.length === 0;
  const returnNote = order.returns.length > 0 || canReturn
    ? null
    : order.status === "delivered"
      ? "Returns close 7 days after delivery."
      : cancellable || order.status === "shipped"
        ? "You can ask for a return within 7 days of delivery."
        : null;
  const contactLink = (href: string, label: string) => (
    <Button render={<a href={href} />} nativeButton={false} variant="link" className={linkActionClass}>{label}</Button>
  );

  return (
    <AccountPage
      section="/account/orders"
      title={order.statusLabel}
      description={<>Order <span className="break-all">{order.orderNumber}</span> · {formatOrderTime(order.placedAt)}</>}
    >
      {notice ? <OrderPaymentNotice orderPath={orderPath} notice={notice} /> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="grid min-w-0 gap-4">
          <SectionCard title="Tracking">
            {order.shipment
              ? <ShipmentTracking shipment={order.shipment} />
              : cancellable
                ? <p className="mb-5 text-sm leading-6 text-muted-foreground">Your tracking number appears here once the courier has the parcel.</p>
                : null}
            <OrderTimeline timeline={order.timeline} />
          </SectionCard>
          <SectionCard title="Items">
            <OrderItems
              items={order.items}
              after={(item) => order.status !== "delivered" || item.fulfilledQuantity !== item.quantity
                ? null
                : item.reviewStatus
                  ? <p className="mt-2 text-muted-foreground">{reviewLabels[item.reviewStatus]}</p>
                  : <CustomerReviewForm orderItemId={item.id} productName={item.productName} />}
            />
            <OrderTotals
              rows={[
                ["Subtotal", money(order.subtotalAmountMinor)],
                ["Delivery", order.shippingAmountMinor === 0 ? "Free" : money(order.shippingAmountMinor)],
                order.taxAmountMinor > 0 && ["Tax", money(order.taxAmountMinor)],
                order.discountAmountMinor > 0 && ["Discount", `−${money(order.discountAmountMinor)}`],
              ]}
              total={money(order.totalAmountMinor)}
              payment={[`${order.paymentMethod} payment`, order.paymentLabel]}
            />
          </SectionCard>
        </div>
        <div className="grid min-w-0 gap-4">
          <SectionCard title="Delivery address">
            <address className="break-words text-sm not-italic leading-6">{orderAddressLines(order.shippingAddressSnapshot).map((line) => <span key={line} className="block">{line}</span>)}</address>
          </SectionCard>
          {order.refunds.length > 0 ? (
            <SectionCard title="Refunds">
              <ul className="grid gap-2 text-sm leading-6">
                {order.refunds.map((refund) => <li key={`${refund.createdAt.toISOString()}-${refund.amountMinor}`}>{money(refund.amountMinor)} · {customerRefundLabel(refund.status)}</li>)}
              </ul>
            </SectionCard>
          ) : null}
          {order.returns.length > 0 ? (
            <SectionCard title="Return">
              <ul className="grid gap-4 text-sm leading-6">
                {order.returns.map((item) => (
                  <li key={item.id}>
                    <p className="font-semibold">{item.label}</p>
                    {item.note ? <p className="whitespace-pre-wrap break-words">{item.note}</p> : null}
                    <p className="break-words text-muted-foreground">{item.reason}</p>
                    <p className="text-muted-foreground">Requested {formatOrderTime(item.requestedAt)}</p>
                  </li>
                ))}
              </ul>
            </SectionCard>
          ) : null}
          {canReturn ? <CustomerReturnForm orderNumber={order.orderNumber} items={order.items.map(({ id, productName, sizeMl, quantity }) => ({ id, productName, sizeMl, quantity }))} /> : null}
          <SectionCard title="Help">
            {cancellable ? <p className="text-sm leading-6 text-muted-foreground">You can cancel until the courier has the parcel.</p> : null}
            {returnNote ? <p className="text-sm leading-6 text-muted-foreground">{returnNote}</p> : null}
            <ul className="grid justify-items-start">
              {cancellable ? <li>{contactLink(cancelHref, "Ask to cancel this order")}</li> : null}
              <li>{contactLink(helpHref, "Email us about this order")}</li>
              <li><Button render={<Link href="/contact" />} nativeButton={false} variant="link" className={linkActionClass}>Other ways to contact us</Button></li>
            </ul>
          </SectionCard>
        </div>
      </div>
    </AccountPage>
  );
}
